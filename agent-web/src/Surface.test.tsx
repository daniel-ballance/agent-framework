// @vitest-environment jsdom
import { execFileSync } from "node:child_process";
import { render, screen, fireEvent, cleanup, waitFor } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import axe from "axe-core";
import { AgentLevel, OpenThread } from "./catalog/shared";
import { Surface } from "./Surface";
import { viewSchema } from "./lib/console";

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
  const [view] = snapshots("Workspace(active='Four Levels'), Level.SUPERVISED");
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
  const act = vi.fn(async () => true);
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
  const [, saved] = act.mock.calls[0] as unknown as [string, { automation: object }];
  expect(saved.automation).toHaveProperty("schedule.every_seconds", 300);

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
