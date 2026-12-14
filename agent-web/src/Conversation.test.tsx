// @vitest-environment jsdom
import { execFileSync } from "node:child_process";
import { HttpAgent } from "@ag-ui/client";
import { Builder } from "./LabContext";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { Conversation, Reply } from "./Conversation";
import { viewSchema } from "./lib/console";
import { runTurn, type ChatLine } from "./lib/conversation";
import { readWire } from "./lib/wire";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

test("only a matched inline MCP result becomes an interactive card across both contexts", async () => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  const [payload, initial] = execFileSync(
    "uv",
    [
      "run",
      "--directory",
      "..",
      "--locked",
      "python",
      "-c",
      [
        "from agent_core.surface import preview, snapshot",
        "from agent_core.workspace import Block, Workspace",
        "print(preview(Block(component='StackTable', layer='Web'),None).model_dump_json())",
        "print(snapshot(Workspace(), True).model_dump_json())",
      ].join("\n"),
    ],
    { encoding: "utf8" },
  )
    .trim()
    .split("\n");
  if (!initial || !payload) throw new Error("No preview fixture");
  const view = viewSchema.parse(JSON.parse(initial));
  const agent = new HttpAgent({
    url: "/ag-ui",
    fetch: async (_, init) => {
      const { threadId, runId } = JSON.parse(String(init.body));
      const events = [
        { type: "RUN_STARTED", threadId, runId },
        ...["read_console", "render_inline", "render_inline"].flatMap((toolCallName, i) => {
          const toolCallId = "tool" + i;
          return [
            { type: "TOOL_CALL_START", toolCallId, toolCallName },
            { type: "TOOL_CALL_ARGS", toolCallId, delta: "{}" },
            { type: "TOOL_CALL_END", toolCallId },
            {
              type: "TOOL_CALL_RESULT",
              toolCallId,
              messageId: "result" + i,
              content: i === 2 ? "invalid" : payload,
            },
          ];
        }),
        { type: "RUN_FINISHED", threadId, runId },
      ];
      return new Response(events.map((e) => "data: " + JSON.stringify(e) + "\n\n").join(""), {
        headers: { "Content-Type": "text/event-stream" },
      });
    },
  });
  let lines: ChatLine[] = [];
  await runTurn(agent, "Show Web", 0, {
    setLines: (next) => {
      lines = next;
    },
    accept: vi.fn(),
  });
  expect(lines.map((line) => line.role)).toEqual(["You", "Preview", "Agent"]);
  // The agent's tool calls reach the wire log; its read is counted as a poll.
  expect(readWire().entries.map((entry) => entry.caller + " " + entry.tool)).toEqual([
    "agent render_inline",
    "agent render_inline",
  ]);
  expect(readWire().polls).toBe(1);
  const act = vi.fn(async () => true);
  const promoteNew = vi.fn(async () => true);
  const duplicateAndAdd = vi.fn(async () => true);
  const props = {
    threadId: "ongoing",
    isOngoing: true,
    view,
    lines,
    act,
    send: vi.fn(),
    promoteNew,
    duplicateAndAdd,
    reveal: vi.fn(),
    changes: {},
    running: false,
    failed: [],
    retry: vi.fn(),
    dismiss: vi.fn(),
    updatePreview: vi.fn(),
  };
  const block = JSON.parse(payload).block;
  const { rerender } = render(<Conversation {...props} />, {
    wrapper: ({ children }) => <Builder value={true}>{children}</Builder>,
  });
  expect(await screen.findByText("React 19")).toBeTruthy();
  expect(screen.queryByText("FastMCP")).toBeNull();
  expect(screen.getByText(/couldn’t be displayed/)).toBeTruthy();

  // On a built-in page: primary action is "Duplicate & add" (immediate, no modal).
  fireEvent.click(screen.getByRole("button", { name: /Duplicate & add/ }));
  expect(duplicateAndAdd).toHaveBeenCalledWith(block);
  expect(act).not.toHaveBeenCalled();
  await waitFor(() =>
    expect(screen.getByRole("button", { name: /Duplicate & add/ }).hasAttribute("disabled")).toBe(
      false,
    ),
  );

  // On Conversations directory: primary is "New workbench", menu offers other destinations.
  const solo = {
    ...view,
    locked: false,
    group: null,
    surface: null,
    destinations: { "Stack Tour": ["Overview", "Catalog"] },
  };
  rerender(<Conversation {...props} view={solo} />);
  fireEvent.click(screen.getByRole("button", { name: /New workbench/ }));
  expect(promoteNew).toHaveBeenCalledWith(block);
  await waitFor(() =>
    expect(
      screen.getByRole("button", { name: /Other destinations/ }).hasAttribute("disabled"),
    ).toBe(false),
  );
  fireEvent.click(screen.getByRole("button", { name: /Other destinations/ }));
  fireEvent.click(screen.getByRole("menuitem", { name: "Stack Tour › Catalog" }));
  expect(act).toHaveBeenCalledWith("add_component", { title: "Stack Tour", page: 1, block });
  await waitFor(() =>
    expect(screen.getByRole("button", { name: /New workbench/ }).hasAttribute("disabled")).toBe(
      false,
    ),
  );

  // On an editable page: primary action is "Add to <current page>", menu offers "New workbench".
  rerender(<Conversation {...props} view={{ ...view, locked: false }} />);
  fireEvent.click(screen.getByRole("button", { name: /Add to Thesis/ }));
  expect(act).toHaveBeenLastCalledWith("add_component", { block });
  await waitFor(() =>
    expect(
      screen.getByRole("button", { name: /Other destinations/ }).hasAttribute("disabled"),
    ).toBe(false),
  );
  fireEvent.click(screen.getByRole("button", { name: /Other destinations/ }));
  fireEvent.click(screen.getByRole("menuitem", { name: "New workbench" }));
  expect(promoteNew).toHaveBeenCalledTimes(2);
  expect(props.send).not.toHaveBeenCalled();

  // An agent reply is Markdown. What the person typed is shown as typed.
  const typed = "**as typed**";
  const reply = "Two are **queued**:\n\n- `S-1`\n- *S-2*\n\n<b>not markup</b>";
  rerender(
    <Conversation
      {...props}
      lines={[
        { id: "u", role: "You", text: typed },
        { id: "a", role: "Agent", text: reply },
      ]}
    />,
  );
  expect(screen.getByText(typed, { exact: false }).className).toBe("bubble You");
  const prose = document.querySelector(".bubble.Agent .prose");
  expect(prose?.querySelector("strong")?.textContent).toBe("queued");
  expect([...(prose?.querySelectorAll("li") ?? [])].map((item) => item.innerHTML)).toEqual([
    "<code>S-1</code>",
    "<em>S-2</em>",
  ]);
  expect(prose?.querySelector("b")).toBeNull();
  expect(screen.getByText("<b>not markup</b>")).toBeTruthy();
});

test("the decision stays visible and only explicitly optional evidence folds", () => {
  const lead = "One change failed. Review payroll before retrying.";
  const evidence = "The record still shows the earlier permission. ".repeat(10);
  const { container, rerender } = render(<Reply text={lead + "\n\n## Details\n\n" + evidence} />);
  const details = container.querySelector("details");
  expect(details?.open).toBe(false);
  expect(screen.getByText(lead).closest("details")).toBeNull();
  expect(details?.textContent).toContain("earlier permission");
  rerender(<Reply text={lead + "\n\n" + evidence} />);
  expect(container.querySelector("details")).toBeNull();
});
