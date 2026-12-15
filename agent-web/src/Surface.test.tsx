// @vitest-environment jsdom
import { execFileSync } from "node:child_process";
import { render, screen, fireEvent, cleanup, waitFor } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import axe from "axe-core";
import { PrimitiveSettings } from "./catalog/PrimitiveSettings";
import { AgentLevel, OpenThread } from "./catalog/shared";
import { LabContext, useIncidentSelection } from "./LabContext";
import { ChatContext } from "./ChatTools";
import { IncidentCard } from "./IncidentCard";
import { transcript } from "./lib/conversation";
import { Surface } from "./Surface";
import { viewSchema, type Action } from "./lib/console";

afterEach(cleanup);

// agent_core.domain.automations.EXAMPLES, in order.
const EXAMPLE_TITLES = ["Queued scenarios", "Demos left to try"] as const;

// Real server output, so the Python projection and the React catalog are tested
// against each other and not against a hand-written fixture.
function serverViews(...workspaces: string[]) {
  return snapshots(...workspaces.map((ws) => `${ws}, False`));
}

/** One view per argument list for `agent_core.surface.snapshot`. */
function snapshots(...calls: string[]) {
  const wire = execFileSync(
    "uv",
    [
      "run",
      "--directory",
      "..",
      "--locked",
      "python",
      "-c",
      [
        "from agent_core.automation_log import Run, Runs, Status",
        "from agent_core.domain.automations import EXAMPLES",
        "from agent_core.levels import Level",
        "from agent_core.surface import snapshot",
        "from agent_core.workspace import Workspace",
        ...calls.map((call) => `print(snapshot(${call}).model_dump_json())`),
      ].join("\n"),
    ],
    { encoding: "utf8" },
  );
  return wire
    .trim()
    .split("\n")
    .map((line) => viewSchema.parse(JSON.parse(line)));
}

test("the React catalog renders Python's surface and routes a staged filter", async () => {
  const [first, filtered] = serverViews(
    "Workspace(page=1)",
    "Workspace(page=1, layer='Web', revision=1)",
  );
  const surface = first?.surface;
  if (!surface) throw new Error("Missing stack overview");
  const act = vi.fn(async () => true);
  const { rerender, container } = render(<Surface message={surface} act={act} />);
  expect(await screen.findByText("FastMCP")).toBeTruthy();
  expect(screen.getByRole("heading", { level: 2, name: "What it is built from" })).toBeTruthy();
  const button = screen.getByRole("button", { name: /^Web\s*4$/ });
  button.focus();
  fireEvent.click(button);
  expect(act).toHaveBeenCalledWith("filter_stack", { layer: "Web" }, "stage");
  if (!filtered?.surface) throw new Error("Missing filtered stack");
  rerender(<Surface message={filtered.surface} act={act} />);
  expect(await screen.findByText("4 results")).toBeTruthy();
  expect(screen.queryByText("FastMCP")).toBeNull();
  expect(document.activeElement).toBe(button);
  expect(screen.getByRole("table", { name: "Web stack technologies" })).toBeTruthy();
  const report = await axe.run(container, { rules: { "color-contrast": { enabled: false } } });
  expect(report.violations.map((v) => v.id)).toEqual([]);

  const table = screen.getByRole("table");
  const slot = table.closest(".block-slot");
  if (!slot) throw new Error("Missing technology catalog block");
  const scroll = vi.fn();
  Object.assign(slot, { scrollIntoView: scroll });
  const placement = {
    surfaceId: filtered.surface.createSurface.surfaceId,
    index: 3,
    message: "Technology catalog added to The Stack",
  };
  rerender(<Surface message={filtered.surface} act={act} placement={placement} />);
  expect(screen.getByText(placement.message).parentElement).toBe(slot);
  expect(document.activeElement).toBe(slot);
  expect(scroll).toHaveBeenCalledOnce();
  rerender(<Surface message={filtered.surface} act={act} />);
  expect(screen.queryByText(placement.message)).toBeNull();
  expect(document.activeElement).toBe(slot);
});

test("bets and flows render from the server and a ledger tile opens its page", async () => {
  const [ledger, single] = serverViews("Workspace()", "Workspace(active='MCP Drives the UI')");
  if (!ledger?.surface || !single?.surface) throw new Error("Missing bet pages");
  const act = vi.fn(async () => true);
  const { container, unmount } = render(<Surface message={ledger.surface} act={act} />);
  expect(await screen.findByRole("heading", { name: "One action, two callers" })).toBeTruthy();
  expect(screen.getByText("agent-web/src/catalog/Stack.tsx")).toBeTruthy();
  expect(screen.getAllByRole("link", { name: /^Read the argument for / })).toHaveLength(11);
  fireEvent.click(screen.getByRole("link", { name: "Read the argument for One tool surface" }));
  expect(act).toHaveBeenCalledWith("open_page", { title: "MCP Drives the UI", page: 0 });
  const report = await axe.run(container, { rules: { "color-contrast": { enabled: false } } });
  expect(report.violations.map((v) => v.id)).toEqual([]);
  unmount();

  render(<Surface message={single.surface} act={act} />);
  expect(await screen.findByRole("heading", { level: 2, name: "One tool surface" })).toBeTruthy();
  for (const part of ["The objection", "What it buys", "What it costs", "Read it in the code"])
    expect(screen.getByRole("heading", { level: 3, name: part })).toBeTruthy();
  expect(screen.getByText("tests/test_parity.py")).toBeTruthy();
  // A code excerpt in a note keeps its file path as the caption.
  expect(document.querySelector(".note-code figcaption")?.textContent).toMatch(/^src\//);
});

test("the ladder shows all four levels and marks the one this console runs at", async () => {
  const view = viewSchema.parse(
    JSON.parse(
      execFileSync(
        "uv",
        [
          "run",
          "--directory",
          "..",
          "--locked",
          "python",
          "-c",
          `import asyncio,json,tempfile
from pathlib import Path
from fastmcp import Client
from agent_core.tools import create_server
from agent_core.workspace import Store
from agent_core.levels import Level
async def render(path):
    async with Client(create_server(Store(path),True,level=Level.SUPERVISED)) as client:
        page=await client.call_tool('open_page',{'revision':0,'title':'Four Levels'})
        print(json.dumps(page.structured_content))
with tempfile.TemporaryDirectory() as d:
    asyncio.run(render(Path(d)/'db'))`,
        ],
        { encoding: "utf8" },
      ),
    ),
  );
  if (!view?.surface) throw new Error("Missing the ladder page");
  expect(view.level).toEqual({ number: 2, name: "Agent driven, human supervised" });
  // The server only suggests what this level can honour.
  const offered = view.starters.map((starter) => starter.label);
  expect(offered).toContain("Filter to Python");
  expect(offered).not.toContain("Show the SQLite bet");

  const { container } = render(
    <AgentLevel value={view.level.number}>
      <Surface message={view.surface} act={vi.fn(async () => true)} />
    </AgentLevel>,
  );
  const stairs = await screen.findByRole("list", { name: "Levels of agent involvement" });
  expect(stairs.children).toHaveLength(4);
  expect(stairs.querySelector('[aria-current="step"]')?.textContent).toContain("Level 2");
  expect(screen.getAllByText("This console")).toHaveLength(2);
  for (const name of [
    "Human driven",
    "Human driven, agent assisted",
    "Agent driven, human supervised",
    "Agent driven",
  ])
    expect(screen.getByRole("heading", { level: 2, name })).toBeTruthy();
  expect(
    screen.getAllByRole("heading", { level: 3, name: "What it forces you to build" }),
  ).toHaveLength(4);
  // Each level lists the tools it hands the agent; level 0 hands it none.
  expect(screen.getByText("Nothing. There is no agent at this level.")).toBeTruthy();
  expect(screen.getAllByText("render_inline").length).toBeGreaterThan(0);
  const report = await axe.run(container, { rules: { "color-contrast": { enabled: false } } });
  expect(report.violations.map((v) => v.id)).toEqual([]);
});

test("automations show their state and call the tools the agent has", async () => {
  // The first example was written by the agent and waits for a person. The
  // second is on and has reported once.
  const [asked, on] = EXAMPLE_TITLES;
  const [view] = snapshots(
    [
      "Workspace(active='Automations', page=1, automations={",
      "a.title: a.model_copy(update={'awaiting_approval': i == 0, 'enabled': i == 1})",
      "for i, a in enumerate(EXAMPLES)}), Level.AGENT, None,",
      `Runs(version=3, status={'${on}': Status(last=Run(id='r1', title='${on}',`,
      "cause='condition', status='succeeded', started='2026-12-01T10:00:00Z',",
      "keys=['Row form'], thread='chat-report'))})",
    ].join(" "),
  );
  if (!view?.surface) throw new Error("Missing the automations page");
  expect(view.automationsVersion).toBe(3);
  const act = vi.fn<Action>(async () => true);
  const openThread = vi.fn();
  const { container } = render(
    <AgentLevel value={view.level.number}>
      <OpenThread value={openThread}>
        <Surface message={view.surface} act={act} />
      </OpenThread>
    </AgentLevel>,
  );
  expect(await screen.findByRole("heading", { level: 3, name: asked })).toBeTruthy();
  expect(screen.getByText("Waiting for you")).toBeTruthy();

  fireEvent.click(screen.getByRole("button", { name: "Allow and switch on" }));
  expect(act).toHaveBeenCalledWith("save_automation", {
    automation: expect.objectContaining({ title: asked, enabled: true, awaiting_approval: false }),
    replace: asked,
  });
  // The whole definition goes back, so nothing but the switch changes.
  expect(act.mock.calls[0]?.[1].automation).toHaveProperty("schedule.every_seconds", 300);

  fireEvent.click(screen.getByRole("button", { name: "Switch off" }));
  expect(act).toHaveBeenLastCalledWith(
    "save_automation",
    expect.objectContaining({ automation: expect.objectContaining({ title: on, enabled: false }) }),
  );
  // A card's controls are disabled while its last call is in flight.
  const runNow = screen.getAllByRole<HTMLButtonElement>("button", { name: "Run now" })[1]!;
  await waitFor(() => expect(runNow.disabled).toBe(false));
  fireEvent.click(runNow);
  expect(act).toHaveBeenLastCalledWith("run_automation_now", { title: on });

  expect(screen.getByText(/^Reported · .* · Row form$/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Read the report" }));
  expect(openThread).toHaveBeenCalledWith("chat-report", "Automation · " + on);
  const report = await axe.run(container, { rules: { "color-contrast": { enabled: false } } });
  expect(report.violations.map((v) => v.id)).toEqual([]);
});

test("incident selection, evidence and review keep the original target and save only filters", async () => {
  const [view] = snapshots("Workspace(active='Incident lab'), Level.AGENT");
  if (!view?.surface || !view.desk) throw new Error("No incident lab");
  const act = vi.fn(async () => true);
  const ask = vi.fn();
  const send = vi.fn(async () => {});
  const proposal = {
    operation: "d75baba5-8a37-484c-853d-b8f76c1e4aaf",
    field: "owner" as const,
    version: 1,
    record: "INC001",
    title: "Payroll export failed",
    before: "Unassigned",
    after: "Jo",
  };
  const result = {
    role: "tool",
    toolCallId: "review",
    id: "tool",
    content: JSON.stringify({ kind: "proposal", proposal }),
  };
  expect(transcript([result], new Map())).toEqual([]);
  const [card] = transcript(
    [
      {
        role: "assistant",
        id: "call",
        toolCalls: [{ id: "review", function: { name: "propose_incident" } }],
      },
      result,
    ],
    new Map(),
  );
  if (card?.role !== "Agent" || !card.card) throw new Error("Missing proposal");
  const review = card.card;
  function Example() {
    const state = useIncidentSelection(view);
    return (
      <LabContext
        value={{ ...state, view: view!, ask, act, reveal: vi.fn(), refresh: async () => {} }}
      >
        <Surface message={view!.surface!} act={act} />
        <ChatContext view={view!} send={send} busy={false} />
        <IncidentCard original={review} />
      </LabContext>
    );
  }
  const { container } = render(<Example />);
  fireEvent.click(await screen.findByRole("button", { name: /Payroll export failed.*INC001/ }));
  expect(screen.getByText(/Asking about INC001/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Ask about this incident" }));
  expect(ask).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole("button", { name: "Draft a handover" }));
  expect(send).toHaveBeenCalledWith("Draft a handover");
  fireEvent.click(screen.getByRole("button", { name: /Invoices missing.*INC003/ }));
  expect(screen.getByText(/Asking about INC003/)).toBeTruthy();
  expect(act).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Assign" }));
  expect(act).toHaveBeenCalledWith("decide_incident", { proposal, confirm: true });
  fireEvent.change(screen.getByRole("combobox", { name: "Priority" }), { target: { value: "P1" } });
  fireEvent.change(screen.getByRole("combobox", { name: "Owner" }), {
    target: { value: "Unassigned" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Save this view" }));
  expect(act).toHaveBeenLastCalledWith("save_group", {
    group: {
      version: 1,
      title: "Unassigned urgent incidents",
      pages: [
        {
          title: "Queue",
          blocks: [
            {
              component: "Incidents",
              query: {
                owner: "Unassigned",
                priority: "P1",
                status: null,
                search: "",
                sort: "priority",
              },
            },
          ],
        },
      ],
    },
  });
  const audit = await axe.run(container, { rules: { "color-contrast": { enabled: false } } });
  expect(audit.violations.map((v) => v.id)).toEqual([]);
});

test("an experiments page explains the server limit before offering a draft", async () => {
  const [view] = snapshots("Workspace(active='Incident lab', page=2), Level.ASSISTED");
  if (!view?.surface) throw new Error("Missing experiments");
  expect(view.agentLabel).toBe("Local guide");
  const { container } = render(
    <AgentLevel value={view.level.number}>
      <Surface message={view.surface} act={vi.fn(async () => true)} />
    </AgentLevel>,
  );
  expect(await screen.findByText("Review from form")).toBeTruthy();
  expect(screen.queryByText("Ask “Give this to Jo”")).toBeNull();
  fireEvent.click(screen.getByText("Permissions"));
  expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual([
    "0 · Off",
    "1 · Read only",
  ]);
  const result = await axe.run(container, { rules: { "color-contrast": { enabled: false } } });
  expect(result.violations.map((v) => v.id)).toEqual([]);
});

test("Basic Catalog fields stay local across polls and reset through a button", async () => {
  const wire = execFileSync(
    "uv",
    [
      "run",
      "--directory",
      "..",
      "--locked",
      "python",
      "-c",
      `
from pathlib import Path
from agent_core.definitions import Group
from agent_core.surface import preview
tree = Group.model_validate_json(Path("examples/primitives.json").read_text()).pages[0].blocks[0]
print(preview(tree,None).model_dump_json())
`,
    ],
    { encoding: "utf8" },
  );
  const message = JSON.parse(wire).surface;
  const act = vi.fn(async () => true);
  const { rerender } = render(<Surface message={message} act={act} />);
  const input = await screen.findByRole<HTMLInputElement>("textbox", { name: "Project name" });
  fireEvent.input(input, { target: { value: "Fieldwork" } });
  const reset = await screen.findByRole("button", { name: "Reset inputs" });
  rerender(<Surface message={JSON.parse(wire).surface} act={act} />);
  expect(screen.getByRole("textbox", { name: "Project name" })).toBe(input);
  expect(input.value).toBe("Fieldwork");
  fireEvent.click(reset);
  await waitFor(() => expect(input.value).toBe(""));
  fireEvent.click(screen.getByRole("button", { name: "What gets saved?" }));
  expect(await screen.findByRole("dialog", { name: "What gets saved?" })).toBeTruthy();
  expect(act).not.toHaveBeenCalled();
});

test("the layout editor builds a nested row and saves only its definition", () => {
  const save = vi.fn();
  render(
    <PrimitiveSettings item={{ component: "Card", text: "" }} index={0} busy={false} save={save} />,
  );
  fireEvent.change(screen.getByRole("combobox", { name: "Add item" }), {
    target: { value: "Row" },
  });
  fireEvent.change(screen.getAllByRole("combobox", { name: "Add item" })[0]!, {
    target: { value: "TextField" },
  });
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "Owner" } });
  expect(save).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Save block" }));
  expect(save).toHaveBeenCalledWith({
    component: "Card",
    text: "",
    children: [
      { component: "Row", text: "", children: [{ component: "TextField", text: "Owner" }] },
    ],
  });
});
