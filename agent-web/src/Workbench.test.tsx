// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { App } from "./App";
import { call, type View } from "./lib/console";
import { runTurn } from "./lib/conversation";
import { listConversations, readConversation } from "./lib/history";

vi.mock("./lib/console", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./lib/console")>();
  return { ...actual, call: vi.fn() };
});
vi.mock("./lib/history", () => ({
  listConversations: vi.fn(),
  readConversation: vi.fn(),
  startConversation: vi.fn(),
  forkConversation: vi.fn(),
  renameConversation: vi.fn(),
}));
vi.mock("./lib/conversation", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./lib/conversation")>();
  return { ...actual, runTurn: vi.fn() };
});

function makeView(overrides: Partial<View> = {}): View {
  return {
    revision: 1,
    automationsVersion: 0,
    groups: ["Stack Overview", "MCP Form Demos"],
    home: "Stack Overview",
    builtIns: {
      "Stack Overview": ["Overview", "Catalog"],
      "MCP Form Demos": ["Live Schema-Driven Form"],
    },
    sections: [
      { title: "Protocols & Streaming", icon: "cable", groups: ["Stack Overview"] },
      { title: "Demos & Tooling", icon: "wrench", groups: ["MCP Form Demos"] },
    ],
    destinations: {},
    sources: { Records: ["MCP Form Demos"], Bets: ["All bets"], Flow: ["One turn"] },
    layers: ["Protocols", "Python", "Web"],
    locked: true,
    level: { number: 3, name: "Agent driven" },
    agentEnabled: true,
    starters: [],
    agentLabel: "GPT-6.1 Terra · Low",
    ongoingId: "ongoing",
    group: {
      title: "Stack Overview",
      version: 1,
      pages: [
        { title: "Overview", blocks: [{ component: "Summary", notify: "stage", text: "" }] },
        { title: "Catalog", blocks: [{ component: "StackTable", notify: "stage", text: "" }] },
      ],
    },
    page: 0,
    recent: [],
    surface: null,
    ...overrides,
  };
}

function makeSurface(
  surfaceId: string,
  blocks: NonNullable<View["group"]>["pages"][number]["blocks"],
) {
  const stack = {
    rows: [{ name: "React 19", layer: "Web", role: "Custom catalog & editor", stage: "Runtime" }],
    runtime: 1,
    selected: null,
    layer: "All",
    counts: { Protocols: 3, Python: 4, Web: 3 },
  };
  const components = blocks.map((b, i) => ({
    id: `b${i}`,
    component: b.component,
    notify: b.notify,
    text: b.text,
    data: { "@path": "/stack" },
  }));
  return {
    version: "1.0" as const,
    createSurface: {
      surfaceId,
      catalogId: "urn:agent-core:console:v1",
      components: [
        { id: "root", component: "Column", children: components.map((c) => c.id) },
        ...components,
      ],
      dataModel: { stack },
    },
  };
}

beforeEach(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
    cb(0);
    return 0;
  });
  Object.defineProperty(window, "innerWidth", { value: 1280, configurable: true });
  localStorage.clear();
  localStorage.setItem("fieldwork.builder", "on");
  sessionStorage.clear();
  history.replaceState(null, "", "/");
  vi.mocked(listConversations).mockResolvedValue([]);
  vi.mocked(readConversation).mockResolvedValue({
    title: "Ongoing",
    version: "0:|",
    content_version: "0:",
    contentVersion: "0:",
    messages: [],
    lines: [],
    changes: {},
    turns: [],
    branches: [],
    source: null,
    source_label: null,
    sourceLabel: null,
    origin_location: null,
    originLocation: null,
    earlier: [],
    exists: true,
  });
});

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
});

test("New workbench creates empty workbench in place, edits inline with Undo, and hands Describe prompt to Agent", async () => {
  localStorage.setItem(
    "fieldwork.agent.drawer",
    JSON.stringify({ open: false, wide: false, expanded: false }),
  );
  let state: View = makeView({ revision: 1 });
  vi.mocked(call).mockImplementation(async (name, args) => {
    if (name === "save_group" && args?.group) {
      const nextGroup = args.group as NonNullable<View["group"]>;
      const nextPage = typeof args.page === "number" ? args.page : 0;
      const groups = [
        ...state.groups.filter((g) => g !== args.replace && g !== nextGroup.title),
        nextGroup.title,
      ];
      state = {
        ...state,
        revision: state.revision + 1,
        locked: false,
        group: nextGroup,
        groups,
        destinations: {
          ...state.destinations,
          [nextGroup.title]: nextGroup.pages.map((p) => p.title),
        },
        page: nextPage,
        surface: makeSurface(`page-${state.revision + 1}`, nextGroup.pages[nextPage]!.blocks),
      };
      return state;
    }
    return state;
  });
  vi.mocked(runTurn).mockResolvedValue(undefined);

  render(<App />);
  await screen.findByRole("heading", { name: "Stack Overview" });

  // Point 1: "New workbench" creates immediately without modal, lands in edit mode with title focused.
  const create = screen.getByRole("button", { name: "New workbench" });
  expect(create.closest("footer")).toBeTruthy();
  fireEvent.click(create);
  const titleInput = (await screen.findByLabelText("Workbench name")) as HTMLInputElement;
  expect(titleInput.value).toBe("Untitled workbench");
  expect(document.activeElement).toBe(titleInput);
  expect(screen.queryByRole("dialog")).toBeNull();

  // Rename inline and press Enter.
  fireEvent.change(titleInput, { target: { value: "Python tour" } });
  fireEvent.keyDown(titleInput, { key: "Enter" });
  await waitFor(() => expect(state.group?.title).toBe("Python tour"));

  // Point 3: Empty workbench shows "Describe what you want" which opens drawer and sends in active thread.
  const describeInput = screen.getByLabelText("Describe what you want") as HTMLInputElement;
  fireEvent.change(describeInput, { target: { value: "Show Python stack" } });
  fireEvent.submit(describeInput.form!);
  expect(await screen.findByRole("complementary", { name: "Agent" })).toBeTruthy();
  await waitFor(() => expect(runTurn).toHaveBeenCalled());

  // Point 2: Add blocks from gallery, open Settings + Advanced disclosure, reorder, remove with Undo, manage pages.
  fireEvent.click(screen.getByRole("button", { name: /Summary/ }));
  await waitFor(() => expect(state.group?.pages[0]?.blocks).toHaveLength(1));

  fireEvent.click(screen.getByRole("button", { name: "Add block" }));
  fireEvent.click(screen.getByRole("button", { name: /Technology catalog/ }));
  await waitFor(() => expect(state.group?.pages[0]?.blocks).toHaveLength(2));

  // Open Settings on Technology catalog and verify Agent notification is under "Advanced" disclosure.
  const settings = await screen.findByRole("button", { name: "Settings for Technology catalog" });
  expect(settings.closest("footer")).toBe(settings.closest(".block-slot")?.lastElementChild);
  fireEvent.click(settings);
  expect(document.activeElement).toBe(screen.getByLabelText("Starting filter"));
  const notifySelect = screen.getByLabelText("Agent notification");
  expect(notifySelect.closest("details")?.querySelector("summary")?.textContent).toBe("Advanced");
  fireEvent.change(notifySelect, { target: { value: "wake" } });
  expect(await screen.findByText("Wake")).toBeTruthy();
  expect(state.group?.pages[0]?.blocks[1]?.notify).toBe("wake");

  // Move Technology catalog up and remove Summary with Undo.
  const moveUp = await screen.findByRole("button", { name: "Move Technology catalog up" });
  await waitFor(() => expect(moveUp.hasAttribute("disabled")).toBe(false));
  fireEvent.click(moveUp);
  await waitFor(() => expect(state.group?.pages[0]?.blocks[0]?.component).toBe("StackTable"));

  const removeSummary = await screen.findByRole("button", { name: "Remove Summary" });
  await waitFor(() => expect(removeSummary.hasAttribute("disabled")).toBe(false));
  fireEvent.click(removeSummary);
  expect(await screen.findByText("Removed Summary")).toBeTruthy();
  expect(state.group?.pages[0]?.blocks).toHaveLength(1);
  const undoBlock = screen.getByRole("button", { name: "Undo" });
  await waitFor(() => expect(undoBlock.hasAttribute("disabled")).toBe(false));
  fireEvent.click(undoBlock);
  await waitFor(() => expect(state.group?.pages[0]?.blocks).toHaveLength(2));

  // Inline page add, rename, move, remove with Undo.
  const addPageBtn = screen.getByRole("button", { name: "Add page" });
  await waitFor(() => expect(addPageBtn.hasAttribute("disabled")).toBe(false));
  fireEvent.click(addPageBtn);
  const pageName = (await screen.findByDisplayValue("Page 2")) as HTMLInputElement;
  fireEvent.change(pageName, { target: { value: "Notes" } });
  fireEvent.keyDown(pageName, { key: "Enter" });
  await waitFor(() => expect(state.group?.pages[1]?.title).toBe("Notes"));

  const moveLeft = await screen.findByRole("button", { name: "Move page Notes left" });
  await waitFor(() => expect(moveLeft.hasAttribute("disabled")).toBe(false));
  fireEvent.click(moveLeft);
  await waitFor(() => expect(state.group?.pages[0]?.title).toBe("Notes"));

  const removePage = await screen.findByRole("button", { name: "Remove page Notes" });
  await waitFor(() => expect(removePage.hasAttribute("disabled")).toBe(false));
  fireEvent.click(removePage);
  expect(await screen.findByText(/Removed page/)).toBeTruthy();
  const undoPage = screen.getByRole("button", { name: "Undo" });
  await waitFor(() => expect(undoPage.hasAttribute("disabled")).toBe(false));
  fireEvent.click(undoPage);
  await waitFor(() => expect(state.group?.pages).toHaveLength(2));

  // A click made while a rename is still saving is applied after it, not dropped.
  const name = screen.getByLabelText("Workbench name") as HTMLInputElement;
  fireEvent.change(name, { target: { value: "Renamed desk" } });
  fireEvent.blur(name);
  fireEvent.click(screen.getByRole("button", { name: "Add page" }));
  await waitFor(() => expect(state.group?.title).toBe("Renamed desk"));
  await waitFor(() => expect(state.group?.pages).toHaveLength(3));

  // Escape discards a rename instead of saving it.
  const page = (await screen.findByDisplayValue("Page 3")) as HTMLInputElement;
  page.focus();
  fireEvent.change(page, { target: { value: "Discard me" } });
  fireEvent.keyDown(page, { key: "Escape" });
  await waitFor(() => expect(page.value).toBe("Page 3"));
  expect(state.group?.pages.map((p) => p.title)).not.toContain("Discard me");

  // Undo expires once a later edit is saved, so it cannot wipe that edit.
  fireEvent.click(screen.getByRole("button", { name: "Remove page Page 3" }));
  expect(await screen.findByText(/Removed page/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Add page" }));
  await waitFor(() => expect(state.group?.pages).toHaveLength(3));
  await waitFor(() => expect(screen.queryByRole("button", { name: "Undo" })).toBeNull());

  // Leave edit mode with Done.
  const doneBtn = screen.getByRole("button", { name: "Done" });
  expect(doneBtn.closest("footer.workbench-actions")).toBeTruthy();
  await waitFor(() => expect(doneBtn.hasAttribute("disabled")).toBe(false));
  fireEvent.click(doneBtn);
  await waitFor(() => expect(screen.queryByLabelText("Workbench name")).toBeNull());
});

test("Duplicate to edit works in one click with Undo, and archived workbenches delete permanently with confirmation", async () => {
  Object.assign(HTMLDialogElement.prototype, {
    showModal(this: HTMLDialogElement) {
      this.open = true;
    },
    close(this: HTMLDialogElement) {
      this.open = false;
      this.dispatchEvent(new Event("close"));
    },
  });
  let state: View = makeView({ revision: 1, archived: ["Old bench"] });
  const initialGroup = state.group!;
  vi.mocked(call).mockImplementation(async (name, args) => {
    if (name === "save_group" && args?.group) {
      const nextGroup = args.group as NonNullable<View["group"]>;
      state = {
        ...state,
        revision: state.revision + 1,
        locked: false,
        group: nextGroup,
        groups: [...state.groups, nextGroup.title],
        destinations: {
          ...state.destinations,
          [nextGroup.title]: nextGroup.pages.map((p) => p.title),
        },
        page: typeof args.page === "number" ? args.page : 0,
      };
      return state;
    }
    if (name === "archive_group" && typeof args?.title === "string") {
      state = {
        ...state,
        revision: state.revision + 1,
        locked: true,
        group: initialGroup,
        page: 0,
        archived: [...(state.archived ?? []), args.title],
      };
      return state;
    }
    if (name === "delete_group" && typeof args?.title === "string") {
      state = {
        ...state,
        revision: state.revision + 1,
        archived: (state.archived ?? []).filter((n) => n !== args.title),
      };
      return state;
    }
    return state;
  });

  render(<App />);
  await screen.findByRole("heading", { name: "Stack Overview" });

  // Point 4: One-click "Duplicate to edit" on built-in page creates uniquely named copy in edit mode + Undo.
  fireEvent.click(screen.getByRole("button", { name: "Duplicate to edit" }));
  const titleInput = (await screen.findByLabelText("Workbench name")) as HTMLInputElement;
  expect(titleInput.value).toBe("Stack Overview copy");
  expect(screen.getByText(/Duplicated/)).toBeTruthy();

  // Undo removes the copy and returns to the built-in page.
  fireEvent.click(screen.getByRole("button", { name: "Undo" }));
  await waitFor(() => expect(state.locked).toBe(true));
  expect(state.archived).not.toContain("Stack Overview copy");

  // Point 6: Permanent delete of archived workbench with confirmation dialog.
  fireEvent.click(screen.getByRole("button", { name: "Workbenches" }));
  fireEvent.click(screen.getByText("Archived (1)"));
  fireEvent.click(screen.getByRole("button", { name: "Delete Old bench permanently" }));
  const dialog = await screen.findByRole("dialog", { name: "Delete workbench permanently?" });
  fireEvent.click(within(dialog).getByRole("button", { name: "Delete permanently" }));
  await waitFor(() => expect(state.archived).toEqual([]));
});

test("the workspace header names the level, and the chat and the empty page offer only what that level allows", async () => {
  const empty: Partial<View> = {
    locked: false,
    group: { title: "Scratch", version: 1, pages: [{ title: "Notes", blocks: [] }] },
  };
  vi.mocked(call).mockResolvedValue(
    makeView({
      ...empty,
      level: { number: 1, name: "Human driven, agent assisted" },
      starters: [{ label: "What have I been doing?", prompt: "What have I been doing?" }],
    }),
  );
  const assisted = render(<App />);
  const header = await screen.findByRole("banner");
  expect(within(header).getByRole("button", { name: "Refresh" })).toBeTruthy();
  expect(within(header).getByRole("button", { name: "Agent" })).toBeTruthy();
  expect(within(header).getByText("Level 1").parentElement?.textContent).toBe(
    "Level 1Human driven, agent assisted",
  );
  expect(await screen.findByRole("button", { name: "What have I been doing?" })).toBeTruthy();
  expect(screen.getByText(/It cannot change anything/)).toBeTruthy();
  // Building a page takes compose tools, which a level 1 agent does not have.
  expect(screen.queryByRole("button", { name: "Add a summary to this page" })).toBeNull();
  const describe = screen.getByLabelText<HTMLInputElement>("Describe what you want");
  expect(describe.disabled).toBe(true);
  expect(describe.placeholder).toMatch(/does not build pages here/);
  assisted.unmount();

  vi.mocked(call).mockResolvedValue(makeView(empty));
  render(<App />);
  expect(await screen.findByText("Level 3")).toBeTruthy();
  expect(await screen.findByRole("button", { name: "Add a summary to this page" })).toBeTruthy();
  expect(screen.getByLabelText<HTMLInputElement>("Describe what you want").disabled).toBe(false);
});
