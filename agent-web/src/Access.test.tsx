// @vitest-environment jsdom
import { A2uiSurface } from "@a2ui/react";
import { Catalog, MessageProcessor } from "@a2ui/web_core/v1_0";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import axe from "axe-core";
import { afterEach, expect, test, vi } from "vitest";
import { ApplicationContext } from "./ApplicationContext";
import { access } from "./catalog/Access";
import { procurement } from "./catalog/Procurement";
import { accessSchema, type AccessView } from "./lib/access";
import { viewSchema, type Action, type View } from "./lib/console";

afterEach(cleanup);

function makeSurface(component: string, data: unknown) {
  const catalog = new Catalog("urn:test:access:v1", "1.0", [access, procurement], []);
  const processor = new MessageProcessor([catalog]);
  processor.processMessages({
    version: "1.0",
    createSurface: {
      surfaceId: "access-test",
      catalogId: "urn:test:access:v1",
      components: [
        { id: "root", component, data: { "@path": "/data" }, notify: "stage", text: "" },
      ],
      dataModel: { data: data ?? {} },
    },
  });
  const surface = processor.model.surfacesMap.get("access-test");
  if (!surface) throw new Error("Failed to build Access surface");
  return { processor, surface };
}

function makeAccessData(overrides: Partial<AccessView> = {}): AccessView {
  return {
    role: "operator",
    now: "Wednesday 10:00",
    version: 3,
    can_request: true,
    can_approve: false,
    operator_enabled: true,
    people: [
      {
        id: "maya",
        name: "Maya Chen",
        job: "Senior Product Designer",
        departure: "Friday 17:00",
        version: 2,
        grants: [
          {
            id: "g-payroll",
            system: "Payroll Admin",
            via: "Finance Admins",
            permission: "Approve payouts",
            unusual: "Left over from a 2024 audit; designers do not run payroll.",
            impact: "No impact on Maya’s handover; safe to remove immediately.",
            active: true,
          },
          {
            id: "g-figma",
            system: "Design Studio",
            via: "Direct",
            permission: "Editor",
            unusual: null,
            impact: "Needed until Friday afternoon to finish handoff files.",
            active: true,
          },
          {
            id: "g-wiki",
            system: "Team Handbook",
            via: "Product Team",
            permission: "Read & write",
            unusual: null,
            impact: "Removing ends editing access to shared product notes.",
            active: false,
          },
        ],
      },
      {
        id: "liam",
        name: "Liam Patel",
        job: "Payroll Lead",
        departure: null,
        version: 1,
        grants: [
          {
            id: "g-liam-payroll",
            system: "Payroll Admin",
            via: "Finance Admins",
            permission: "Approve payouts",
            unusual: null,
            impact: "Stops Friday payroll runs.",
            active: true,
          },
        ],
      },
    ],
    requests: [],
    history: [
      {
        at: "Wednesday 09:40",
        actor: "operator",
        source: "agent",
        request: "req-0",
        person: "maya",
        text: "Reviewed Maya Chen’s grants and flagged Payroll Admin.",
        changes: ["Team Handbook (Read & write): Active → Removed"],
      },
    ],
    ...overrides,
  };
}

function makeView(data: unknown, overrides: Partial<View> = {}): View {
  const parsed = accessSchema.safeParse(data);
  const targets = parsed.success
    ? Object.fromEntries(parsed.data.people.map((person) => [person.id, person.name]))
    : {};
  return viewSchema.parse({
    revision: 4,
    automationsVersion: 0,
    level: { number: 2, name: "Agent driven, human supervised" },
    agentEnabled: true,
    starters: [],
    groups: ["Access review"],
    home: "Stack Overview",
    builtIns: {},
    sections: [],
    sources: {},
    layers: [],
    group: null,
    page: 0,
    locked: true,
    surface: null,
    ongoingId: "ongoing",
    recent: [],
    application:
      data === null
        ? null
        : {
            key: "access",
            title: "Access review",
            role: parsed.success ? parsed.data.role : "operator",
            data: {}, // Only the A2UI binding supplies the records.
            targets,
            selected: "maya",
            questions: [],
            reach: "Read and request",
            privateChat: false,
          },
    ...overrides,
  });
}

function renderAccess(
  options: {
    data?: unknown;
    selected?: string | null;
    agentEnabled?: boolean;
    act?: Action;
    select?: (id: string | null) => void;
    ask?: () => void;
    withContext?: boolean;
  } = {},
) {
  const data = "data" in options ? options.data : makeAccessData();
  const selected = "selected" in options ? (options.selected ?? null) : "maya";
  const agentEnabled = options.agentEnabled ?? true;
  const act = options.act ?? vi.fn(async () => true);
  const select = options.select ?? vi.fn();
  const ask = options.ask ?? vi.fn();
  const withContext = options.withContext ?? true;
  const { surface, processor } = makeSurface("Access", data);
  const view = makeView(data, { agentEnabled });
  const ui = withContext ? (
    <ApplicationContext value={{ view, act, selected, select, ask }}>
      <A2uiSurface surface={surface} />
    </ApplicationContext>
  ) : (
    <A2uiSurface surface={surface} />
  );
  const rendered = render(ui);
  return {
    ...rendered,
    act,
    select,
    ask,
    rerenderWith(next: {
      data?: unknown;
      selected?: string | null;
      agentEnabled?: boolean;
      act?: Action;
      select?: (id: string | null) => void;
      ask?: () => void;
    }) {
      const nextData = "data" in next ? next.data : data;
      processor.processMessages({
        version: "1.0",
        updateDataModel: { surfaceId: surface.id, path: "/data", value: nextData ?? {} },
      });
      const nextView = makeView(nextData, {
        agentEnabled: next.agentEnabled ?? agentEnabled,
      });
      rendered.rerender(
        <ApplicationContext
          value={{
            view: nextView,
            act: next.act ?? act,
            selected: "selected" in next ? (next.selected ?? null) : selected,
            select: next.select ?? select,
            ask: next.ask ?? ask,
          }}
        >
          <A2uiSurface surface={surface} />
        </ApplicationContext>,
      );
    },
    dispose: () => processor.dispose(),
  };
}

test("accessSchema accepts extra server fields and defaults operator_enabled", () => {
  const raw = {
    ...makeAccessData(),
    operator_enabled: undefined,
    extra_server_flag: "kept-out-without-failing",
  };
  delete (raw as Record<string, unknown>).operator_enabled;
  const parsed = accessSchema.parse(raw);
  expect(parsed.operator_enabled).toBe(true);
  expect(parsed.people[0]?.name).toBe("Maya Chen");

  const revoked = accessSchema.parse({ ...makeAccessData(), operator_enabled: false });
  expect(revoked.operator_enabled).toBe(false);
});

test("renders friendly fallback when ApplicationContext or application data is absent", () => {
  const withoutCtx = renderAccess({ withContext: false });
  expect(screen.getByTestId("access-fallback")).toBeTruthy();
  withoutCtx.dispose();
  cleanup();

  const withoutApp = renderAccess({ data: null });
  expect(screen.getByTestId("access-fallback")).toBeTruthy();
  withoutApp.dispose();
  cleanup();

  const withoutData = renderAccess({ data: undefined });
  expect(screen.getByTestId("access-fallback")).toBeTruthy();
  withoutData.dispose();
});

test("defaults selection to first visible person and synchronizes when redacted", async () => {
  const select = vi.fn();
  const handle = renderAccess({ selected: null, select });
  expect(screen.getByRole("heading", { level: 2, name: "Maya Chen" })).toBeTruthy();
  expect(select).toHaveBeenCalledTimes(1);
  expect(select).toHaveBeenCalledWith("maya");

  // Clicking another person calls select with their id.
  fireEvent.click(screen.getByTestId("access-person-liam"));
  expect(select).toHaveBeenLastCalledWith("liam");

  // Switching to employee redacts other people; stale selection synchronizes to visible own person.
  const employeeData = makeAccessData({
    role: "employee",
    can_request: false,
    can_approve: false,
    people: [makeAccessData().people[0]!],
  });
  handle.rerenderWith({ data: employeeData, selected: "liam", select });
  expect(select).toHaveBeenLastCalledWith("maya");
  expect(screen.queryByTestId("access-person-liam")).toBeNull();
  expect(screen.queryByTestId("access-grant-checkbox-g-payroll")).toBeNull();
  expect(screen.queryByTestId("access-simulation-details")).toBeNull();

  const employeeAudit = await axe.run(handle.container, {
    rules: { "color-contrast": { enabled: false } },
  });
  expect(employeeAudit.violations.map((v) => v.id)).toEqual([]);
  handle.dispose();
});

test("operator inspects relationships, validates empty submit, reviews multi-grant request, submits and cancels", async () => {
  const act = vi.fn(async () => true);
  const ask = vi.fn();
  const handle = renderAccess({ act, ask });

  // Relationships distinguish direct vs named group grants and surface unusual reason & impact.
  expect(screen.getByTestId("access-relationships").textContent).toContain("Direct grants");
  expect(screen.getByTestId("access-relationships").textContent).toContain("Group: Finance Admins");
  expect(screen.getByText(/Left over from a 2024 audit/)).toBeTruthy();
  expect(screen.getByText(/Needed until Friday afternoon/)).toBeTruthy();

  // Ask assistant button triggers ask() when agent is enabled.
  fireEvent.click(screen.getByTestId("access-ask-assistant"));
  expect(ask).toHaveBeenCalledOnce();

  // Submitting with nothing selected shows inline validation and makes no tool call.
  fireEvent.click(screen.getByTestId("access-review-request"));
  expect(screen.getByRole("alert").textContent).toContain("Select at least one active grant");
  expect(act).not.toHaveBeenCalled();

  // Quick-select unusual + add second grant + choose "now" timing -> review panel shows both grants & impacts.
  fireEvent.click(screen.getByTestId("access-select-unusual"));
  fireEvent.click(screen.getByTestId("access-grant-checkbox-g-figma"));
  fireEvent.click(screen.getByTestId("access-timing-now"));
  fireEvent.click(screen.getByTestId("access-review-request"));

  const reviewPanel = screen.getByTestId("access-review-panel");
  expect(reviewPanel.textContent).toContain("Payroll Admin");
  expect(reviewPanel.textContent).toContain("Design Studio");
  expect(reviewPanel.textContent).toContain("Now (on approval)");
  expect(reviewPanel.textContent).toContain("No impact on Maya’s handover");

  // Editing selection from review preserves checked boxes before re-opening review.
  fireEvent.click(screen.getByTestId("access-edit-selection"));
  expect(screen.getByTestId<HTMLInputElement>("access-grant-checkbox-g-payroll").checked).toBe(
    true,
  );
  expect(screen.getByTestId<HTMLInputElement>("access-grant-checkbox-g-figma").checked).toBe(true);
  fireEvent.click(screen.getByTestId("access-review-request"));

  const operatorAudit = await axe.run(handle.container, {
    rules: { "color-contrast": { enabled: false } },
  });
  expect(operatorAudit.violations.map((v) => v.id)).toEqual([]);

  fireEvent.click(screen.getByTestId("access-submit-request"));
  await waitFor(() =>
    expect(act).toHaveBeenCalledWith("request_access_change", {
      person: "maya",
      version: 2,
      grants: ["g-payroll", "g-figma"],
      timing: "now",
    }),
  );

  // Live snapshot returns pending request; operator may cancel it and switch roles.
  handle.rerenderWith({
    data: makeAccessData({
      requests: [
        {
          id: "req-1",
          person: "maya",
          grants: ["g-payroll"],
          version: 2,
          timing: "now",
          status: "pending",
          by: "operator",
          source: "person",
          failed: [],
        },
      ],
    }),
    act,
  });

  fireEvent.click(screen.getByTestId("access-cancel-req-1"));
  await waitFor(() =>
    expect(act).toHaveBeenCalledWith("manage_access", { action: "cancel", request: "req-1" }),
  );

  fireEvent.click(screen.getByTestId("access-role-manager"));
  await waitFor(() => expect(act).toHaveBeenCalledWith("switch_access_role", { role: "manager" }));
  handle.dispose();
});

const request = {
  person: "maya",
  version: 2,
  timing: "now" as const,
  by: "operator" as const,
  source: "person" as const,
  failed: [],
};

test("manager approves, rejects, steps clock, uses simulation details for partial failure, retry, undo, revoke, restore and reset", async () => {
  const act = vi.fn(async () => true);
  const managerBase = makeAccessData({
    role: "manager",
    can_request: false,
    can_approve: true,
    operator_enabled: true,
    requests: [
      { ...request, id: "req-now", grants: ["g-payroll", "g-figma"], status: "pending" },
      {
        ...request,
        id: "req-fri",
        grants: ["g-figma"],
        timing: "friday",
        status: "scheduled",
        source: "agent",
      },
      { ...request, id: "req-done", grants: ["g-wiki"], version: 1, status: "applied" },
    ],
  });

  const handle = renderAccess({ data: managerBase, act });

  // Simulation controls start collapsed inside <details> to keep layperson flow uncluttered.
  const details = screen.getByTestId<HTMLDetailsElement>("access-simulation-details");
  expect(details.open).toBe(false);

  // Normal approve & reject (including scheduled) & undo.
  fireEvent.click(screen.getByTestId("access-approve-req-now"));
  await waitFor(() =>
    expect(act).toHaveBeenCalledWith("manage_access", { action: "approve", request: "req-now" }),
  );
  fireEvent.click(screen.getByTestId("access-reject-req-now"));
  await waitFor(() =>
    expect(act).toHaveBeenCalledWith("manage_access", { action: "reject", request: "req-now" }),
  );
  fireEvent.click(screen.getByTestId("access-reject-req-fri"));
  await waitFor(() =>
    expect(act).toHaveBeenCalledWith("manage_access", { action: "reject", request: "req-fri" }),
  );
  fireEvent.click(screen.getByTestId("access-undo-req-done"));
  await waitFor(() =>
    expect(act).toHaveBeenCalledWith("manage_access", { action: "undo", request: "req-done" }),
  );

  // Open simulation controls, opt into simulated failure, and verify approve + advance carry simulate_failure: true.
  fireEvent.click(screen.getByTestId("access-simulation-summary"));
  fireEvent.click(screen.getByTestId("access-simulate-failure"));

  fireEvent.click(screen.getByTestId("access-approve-req-now"));
  await waitFor(() =>
    expect(act).toHaveBeenCalledWith("manage_access", {
      action: "approve",
      request: "req-now",
      simulate_failure: true,
    }),
  );

  fireEvent.click(screen.getByTestId("access-advance-clock"));
  await waitFor(() =>
    expect(act).toHaveBeenCalledWith("manage_access", {
      action: "advance",
      simulate_failure: true,
    }),
  );

  // Render partial outcome at Friday: clock button disables, retry runs only failed grants, undo is also offered.
  handle.rerenderWith({
    data: {
      ...managerBase,
      now: "Friday 17:00",
      requests: [
        {
          id: "req-partial",
          person: "maya",
          grants: ["g-payroll", "g-figma"],
          version: 2,
          timing: "now",
          status: "partial",
          by: "operator",
          source: "person",
          failed: ["g-payroll"],
          done: ["g-figma"],
          after: 2,
        },
      ],
      history: [
        ...managerBase.history,
        {
          at: "Wednesday 10:05",
          actor: "manager",
          source: "person",
          request: "req-partial",
          person: "maya",
          text: "Partially applied removal; Payroll Admin failed.",
          changes: ["Design Studio (Editor): Active → Removed"],
        },
      ],
    },
    act,
  });

  expect(screen.getByTestId<HTMLButtonElement>("access-advance-clock").disabled).toBe(true);
  const partialCard = screen.getByTestId("access-request-req-partial");
  expect(partialCard.textContent).toContain("Failed — still active");
  fireEvent.click(screen.getByTestId("access-undo-req-partial"));
  await waitFor(() =>
    expect(act).toHaveBeenCalledWith("manage_access", { action: "undo", request: "req-partial" }),
  );
  fireEvent.click(screen.getByTestId("access-retry-req-partial"));
  await waitFor(() =>
    expect(act).toHaveBeenCalledWith("manage_access", { action: "retry", request: "req-partial" }),
  );

  // History renders attributed events with before/after changes newest-first.
  const historyItems = screen.getAllByTestId("access-history-item");
  expect(historyItems).toHaveLength(2);
  expect(historyItems[0]?.textContent).toContain("Manager");
  expect(historyItems[0]?.textContent).toContain("Design Studio (Editor): Active → Removed");
  expect(historyItems[1]?.textContent).toContain("Assistant");

  // Revoke operator authority, then restore it, then reset scenario.
  fireEvent.click(screen.getByTestId("access-revoke-operator"));
  await waitFor(() => expect(act).toHaveBeenCalledWith("manage_access", { action: "revoke" }));

  handle.rerenderWith({
    data: { ...managerBase, operator_enabled: false },
    act,
  });
  expect(screen.getByText("Operator authority suspended")).toBeTruthy();

  const managerAudit = await axe.run(handle.container, {
    rules: { "color-contrast": { enabled: false } },
  });
  expect(managerAudit.violations.map((v) => v.id)).toEqual([]);

  fireEvent.click(screen.getByTestId("access-restore-operator"));
  await waitFor(() => expect(act).toHaveBeenCalledWith("manage_access", { action: "restore" }));

  fireEvent.click(screen.getByTestId("access-reset-scenario"));
  await waitFor(() => expect(act).toHaveBeenCalledWith("manage_access", { action: "reset" }));
  handle.dispose();
});

test("revoked operator sees suspended authority notice and app works with agent off", async () => {
  const act = vi.fn(async () => true);
  const handle = renderAccess({
    agentEnabled: false,
    act,
    data: makeAccessData({
      role: "operator",
      can_request: false,
      can_approve: false,
      operator_enabled: false,
    }),
  });

  expect(screen.queryByTestId("access-ask-assistant")).toBeNull();
  expect(screen.queryByTestId("access-review-request")).toBeNull();
  expect(screen.getByText("Operator request authority is suspended")).toBeTruthy();

  // Role switching still works with the assistant off.
  fireEvent.click(screen.getByTestId("access-role-manager"));
  await waitFor(() => expect(act).toHaveBeenCalledWith("switch_access_role", { role: "manager" }));

  const audit = await axe.run(handle.container, {
    rules: { "color-contrast": { enabled: false } },
  });
  expect(audit.violations.map((v) => v.id)).toEqual([]);
  handle.dispose();
});

test("review tracks the selected person's version and survives only unrelated edits", () => {
  const original = makeAccessData();
  const handle = renderAccess({ data: original, selected: "maya" });
  fireEvent.click(screen.getByTestId("access-select-unusual"));
  fireEvent.click(screen.getByTestId("access-review-request"));
  expect(screen.getByTestId("access-submit-request")).toBeTruthy();
  const changed = structuredClone(original);
  changed.people[1]!.version++;
  handle.rerenderWith({ data: changed });
  expect(screen.getByTestId("access-submit-request")).toBeTruthy();
  changed.people[0]!.version++;
  handle.rerenderWith({ data: changed });
  expect(screen.queryByTestId("access-submit-request")).toBeNull();
  expect(screen.getByTestId<HTMLInputElement>("access-grant-checkbox-g-payroll").checked).toBe(
    false,
  );
  handle.dispose();
});

test("a Records application can use table keys as assistant targets", async () => {
  const { Report } = await import("./catalog/Records");
  const view = makeView(null);
  view.application = {
    key: "procurement",
    title: "Procurement",
    role: "buyer",
    data: {},
    dataset: "Renewals",
    targets: { "W-52": "Warehouse lease", "B-36": "Building lease" },
    selected: "W-52",
    questions: ["When is it due?"],
    reach: "I can look up renewal dates.",
    privateChat: false,
  };
  const select = vi.fn();
  const act = vi.fn(async () => true);
  render(
    <ApplicationContext value={{ view, act, selected: "W-52", select, ask: vi.fn() }}>
      <Report
        data={{
          title: "Renewals",
          dataset: "Renewals",
          revision: 1,
          columns: ["Contract", "Deadline"],
          rows: [
            ["W-52", "Friday"],
            ["B-36", "Monday"],
          ],
        }}
        act={act}
        notify="stage"
      />
    </ApplicationContext>,
  );
  expect(screen.getByRole("button", { name: "W-52" }).getAttribute("aria-pressed")).toBe("true");
  fireEvent.click(screen.getByRole("button", { name: "B-36" }));
  expect(select).toHaveBeenCalledWith("B-36");
  expect(act).not.toHaveBeenCalled();
});

function checkPracticePanels(root: HTMLElement) {
  expect(
    root.querySelector(
      ":is(header,h1,h2,h3,h4,legend,summary) :is(button,select,input,textarea,a[href]), button svg",
    ),
  ).toBeNull();
  for (const button of root.querySelectorAll("button:not([aria-pressed])"))
    expect(button.closest("footer.panel-actions")).toBeTruthy();
  const panels = new Set();
  for (const button of root.querySelectorAll("button.primary")) {
    const panel = button.closest("dialog, article, section, aside, main, form");
    expect(button.closest("footer.panel-actions")).toBeTruthy();
    expect(panels.has(panel)).toBe(false);
    panels.add(panel);
  }
}

test("access panels keep titles clear, pills for state and one primary action per footer", () => {
  const states =
    /^(Active|Removed|Unusual|Currently active|Pending approval|Scheduled for Friday|Partially applied|Applied|Rejected|Cancelled|Undone|Removal failed|Failed — still active|Simulated failure on)$/;
  const pills = (root: HTMLElement) =>
    [...root.querySelectorAll(".access-pill")].map((pill) => pill.textContent ?? "");

  const operator = renderAccess();
  checkPracticePanels(operator.container);
  expect(operator.container.querySelector("button.primary")).toBeNull();
  // Reviewing is a step. Sending the request is the one committed action.
  fireEvent.click(screen.getByTestId("access-select-unusual"));
  fireEvent.click(screen.getByTestId("access-review-request"));
  checkPracticePanels(operator.container);
  expect(
    [...operator.container.querySelectorAll("button.primary")].map((b) => b.textContent),
  ).toEqual(["Send request for approval"]);
  expect(screen.getByTestId("access-ask-assistant").closest("footer")).toBeTruthy();
  for (const text of pills(operator.container)) expect(text).toMatch(states);
  operator.dispose();
  cleanup();

  const manager = renderAccess({
    data: makeAccessData({
      role: "manager",
      can_request: false,
      can_approve: true,
      requests: [
        { ...request, id: "req-a", grants: ["g-payroll"], status: "pending" },
        { ...request, id: "req-b", grants: ["g-figma"], status: "pending" },
        {
          ...request,
          id: "req-c",
          grants: ["g-payroll", "g-figma"],
          status: "partial",
          failed: ["g-figma"],
        },
        { ...request, id: "req-d", grants: ["g-wiki"], timing: "friday", status: "scheduled" },
      ],
    }),
  });
  fireEvent.click(screen.getByTestId("access-simulation-summary"));
  fireEvent.click(screen.getByTestId("access-simulate-failure"));
  checkPracticePanels(manager.container);
  // Every decision sits in the footer of its own request, with one primary each.
  for (const id of ["approve-req-a", "approve-req-b", "retry-req-c"]) {
    const button = screen.getByTestId("access-" + id);
    expect(button.className).toBe("primary");
    expect(button.closest("footer")?.parentElement?.localName).toBe("article");
  }
  expect(screen.getByTestId("access-advance-clock").closest("footer")).toBeTruthy();
  expect(pills(manager.container)).toContain("Simulated failure on");
  for (const text of pills(manager.container)) expect(text).toMatch(states);
  manager.dispose();
});

test("procurement panels each have one title, footers for actions and one primary to send", async () => {
  const finding = (id: string, supplier: string, due: boolean) => ({
    contract: {
      id,
      supplier,
      annual: 48000,
      owner: "Priya",
      renewal: "2027-06-01",
      notice: 45,
      version: 1,
      number: null,
    },
    deadline: "2027-04-17",
    due,
    exception: null,
    evidence: "Notice is due within 30 days.",
  });
  const aster = finding("C-101", "Aster Hosting", true);
  const birch = finding("C-102", "Birch Telecom", true);
  const view = makeView(null);
  view.application = {
    key: "procurement",
    title: "Procurement",
    role: "buyer",
    data: {
      page: { query: "", offset: 0, more: true, loaded: true, items: [aster, birch] },
      book: {
        job: null,
        drafts: { "C-102": { item: birch, text: "Renew Birch Telecom.", result: "draft" } },
        previous: [],
        message: "1 draft ready.",
        fault: "normal",
        buyer: true,
      },
    },
    targets: {},
    selected: "C-101",
    questions: [],
    reach: "I can look up contracts.",
    privateChat: false,
  };
  const act = vi.fn(async () => true);
  const { surface, processor } = makeSurface("Procurement", view.application.data);
  view.application.data = {}; // The renderer must use its A2UI binding.
  const { container } = render(
    <ApplicationContext value={{ view, act, selected: "C-101", select: vi.fn(), ask: vi.fn() }}>
      <A2uiSurface surface={surface} />
    </ApplicationContext>,
  );
  checkPracticePanels(container);
  expect([...container.querySelectorAll("button.primary")].map((b) => b.textContent)).toEqual([
    "Send for approval (1)",
  ]);
  for (const panel of container.querySelectorAll(".practice-box"))
    expect(panel.querySelectorAll(":scope > h2, :scope > details > summary")).toHaveLength(1);
  expect(screen.getByRole("button", { name: "Investigate" }).closest("footer")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Prepare request" }));
  await waitFor(() =>
    expect(act).toHaveBeenCalledWith("prepare_renewals", { versions: { "C-101": 1 } }),
  );
  const audit = await axe.run(container, { rules: { "color-contrast": { enabled: false } } });
  expect(audit.violations.map((v) => v.id)).toEqual([]);
  processor.dispose();
});
