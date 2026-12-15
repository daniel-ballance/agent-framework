// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { App } from "./App";
import { call, type View } from "./lib/console";
import { runTurn } from "./lib/conversation";
import {
  forkConversation,
  listConversations,
  readConversation,
  renameConversation,
  startConversation,
} from "./lib/history";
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
  vi.mocked(listConversations).mockResolvedValue([
    {
      id: "chat-1",
      title: "Python stack review",
      updated: "2026-12-13T10:00:00Z",
      source: null,
    },
  ]);
  vi.mocked(readConversation).mockImplementation(async (id) => {
    if (id === "chat-1") {
      return {
        title: "Python stack review",
        version: "1:|",
        content_version: "1:",
        contentVersion: "1:",
        messages: [],
        lines: [{ id: "m1", role: "You", text: "Explain the Python stack" }],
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
      };
    }
    if (id === "console") {
      return {
        title: "Legacy console topic",
        version: "0:|",
        content_version: "0:",
        contentVersion: "0:",
        messages: [],
        lines: [{ id: "old1", role: "You", text: "Legacy question" }],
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
      };
    }
    return {
      title: "Ongoing",
      version: "1:|console@0:",
      content_version: "1:",
      contentVersion: "1:",
      messages: [],
      lines: [{ id: "o1", role: "You", text: "Current ongoing prompt" }],
      changes: {},
      turns: [],
      branches: [],
      source: null,
      source_label: null,
      sourceLabel: null,
      origin_location: null,
      originLocation: null,
      earlier: [
        {
          id: "console",
          title: "Legacy console topic",
          updated: "2026-12-12T09:00:00Z",
          version: "0:",
        },
      ],
      exists: true,
    };
  });
});
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
});

test("drawer persists open/width across reload, preserves draft across navigation, and handles shortcut + Escape", async () => {
  const page1 = makeView({ revision: 1 });
  const directory = makeView({ revision: 2, group: null, locked: false });
  vi.mocked(call).mockImplementation(async (name, args) => {
    if (name === "open_page" && args?.title === null) return directory;
    return page1;
  });
  const first = render(<App />);
  const aside = await screen.findByRole("complementary", { name: "Agent" });
  expect(aside.className).toContain("show");

  // Widen drawer and type a draft in Ongoing.
  fireEvent.click(screen.getByRole("button", { name: "Widen agent" }));
  expect(aside.className).toContain("wide");

  const composer = screen.getByLabelText("Message");
  fireEvent.change(composer, { target: { value: "Unsent draft" } });

  // Navigate to Conversations directory: drawer stays open, wide, on Ongoing, with draft intact.
  fireEvent.click(screen.getByRole("link", { name: "Conversations" }));
  await screen.findByRole("heading", { name: "Conversations" });
  expect(screen.getByRole("complementary", { name: "Agent" }).className).toContain("wide");
  expect((screen.getByLabelText("Message") as HTMLTextAreaElement).value).toBe("Unsent draft");

  // Reload (unmount + remount): open + wide persist from localStorage.
  first.unmount();
  vi.mocked(call).mockResolvedValue(page1);
  render(<App />);
  const reloadedAside = await screen.findByRole("complementary", { name: "Agent" });
  expect(reloadedAside.className).toContain("wide");

  // Focus a page control, press Escape inside drawer, verify focus returns.
  const refreshBtn = screen.getByRole("button", { name: "Refresh" });
  refreshBtn.focus();
  // Press Ctrl+/ to close, then Ctrl+/ to open and focus composer, then Escape to return focus.
  fireEvent.keyDown(window, { key: "/", ctrlKey: true });
  expect(screen.queryByRole("complementary", { name: "Agent" })).toBeNull();
  refreshBtn.focus();
  fireEvent.keyDown(window, { key: "/", ctrlKey: true });
  const reopenedComposer = await screen.findByLabelText("Message");
  expect(document.activeElement).toBe(reopenedComposer);
  fireEvent.keyDown(reopenedComposer, { key: "Escape" });
  expect(screen.queryByRole("complementary", { name: "Agent" })).toBeNull();
  expect(document.activeElement).toBe(refreshBtn);
});

test("opening from directory expands, navigating docks, Fork stays on page, New topic and Show earlier work", async () => {
  const directory = makeView({ revision: 1, group: null, locked: false });
  const page1 = makeView({ revision: 2 });
  const pageAfterNewTopic = makeView({ revision: 3, ongoingId: "ongoing-2" });
  let current = directory;
  vi.mocked(call).mockImplementation(async (name, args) => {
    if (name === "open_page" && args?.title === "Stack Overview") {
      current = page1;
      return page1;
    }
    if (name === "new_topic") {
      current = pageAfterNewTopic;
      return pageAfterNewTopic;
    }
    return current;
  });
  vi.mocked(forkConversation).mockResolvedValue({
    id: "chat-fork",
    title: "Current ongoing prompt",
    updated: "2026-12-13T11:00:00Z",
    source: "ongoing",
  });
  vi.mocked(startConversation).mockResolvedValue({
    id: "chat-new",
    title: "New conversation",
    updated: "2026-12-13T11:05:00Z",
    source: null,
  });

  render(<App />);
  await screen.findByRole("heading", { name: "Conversations" });

  // Open a conversation from directory: opens expanded without leaving directory.
  const convBtn = await screen.findByRole("button", { name: /^Python stack review/ });
  fireEvent.click(convBtn);
  const aside = await screen.findByRole("complementary", { name: "Agent" });
  expect(aside.className).toContain("expanded");
  expect(await screen.findByText("Explain the Python stack")).toBeTruthy();

  // Navigate to a page: conversation stays open and docks beside the page.
  fireEvent.click(screen.getByRole("button", { name: "Protocols & Streaming" }));
  fireEvent.click(screen.getByRole("link", { name: "Stack Overview" }));
  await screen.findByRole("heading", { name: "Stack Overview" });
  const dockedAside = screen.getByRole("complementary", { name: "Agent" });
  expect(dockedAside.className).not.toContain("expanded");
  expect(screen.getByText("Explain the Python stack")).toBeTruthy();

  // One-click return to Ongoing.
  fireEvent.click(within(dockedAside).getByRole("button", { name: "Ongoing" }));
  expect(await screen.findByText("Current ongoing prompt")).toBeTruthy();

  // Branch off opens inline purpose form prefilled from latest user message; Enter confirms in place.
  fireEvent.click(within(dockedAside).getByRole("button", { name: "Branch off" }));
  const purposeInput = within(dockedAside).getByLabelText("Purpose") as HTMLInputElement;
  expect(purposeInput.value).toBe("Current ongoing prompt");
  fireEvent.submit(purposeInput.form!);
  await waitFor(() =>
    expect(within(dockedAside).getByRole("button", { name: "Ongoing" })).toBeTruthy(),
  );
  expect(screen.getByRole("heading", { name: "Stack Overview" })).toBeTruthy();

  // Return to Ongoing, load legacy earlier topic, and start a New topic.
  fireEvent.click(within(dockedAside).getByRole("button", { name: "Ongoing" }));
  expect(await screen.findByRole("button", { name: "Show earlier topic" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Show earlier topic" }));
  expect(await screen.findByText("Legacy question")).toBeTruthy();
  expect(screen.getByRole("separator")).toBeTruthy();

  fireEvent.click(screen.getByRole("button", { name: "New topic" }));
  await waitFor(() => expect(screen.getAllByRole("separator")).toHaveLength(2));
  expect(screen.getByText("Current ongoing prompt")).toBeTruthy();

  // Verify multi-line Shift+Enter does not submit while IME-composing Enter does not submit.
  const composer = screen.getByLabelText("Message");
  fireEvent.change(composer, { target: { value: "Line 1" } });
  fireEvent.keyDown(composer, { key: "Enter", shiftKey: true });
  expect(runTurn).not.toHaveBeenCalled();
  fireEvent.keyDown(composer, { key: "Enter", isComposing: true });
  expect(runTurn).not.toHaveBeenCalled();
});

test("unfinished new conversation stays reachable as a per-tab draft without calling startConversation", async () => {
  const directory = makeView({ revision: 1, group: null, locked: false });
  vi.mocked(call).mockResolvedValue(directory);

  render(<App />);
  await screen.findByRole("heading", { name: "Conversations" });

  // Start a new conversation: no server record is created yet.
  fireEvent.click(screen.getByRole("button", { name: "New conversation" }));
  expect(startConversation).not.toHaveBeenCalled();

  const composer = await screen.findByLabelText("Message");
  fireEvent.change(composer, { target: { value: "Draft note to keep" } });

  // Switch back to Ongoing, then dock the drawer to see the directory.
  fireEvent.click(screen.getByRole("button", { name: "Ongoing" }));
  expect(document.activeElement).toBe(screen.getByLabelText("Message"));
  fireEvent.click(screen.getByRole("button", { name: "Dock agent" }));

  // The unsent draft appears at the top of the directory and reopens with its text intact.
  const draftRow = await screen.findByRole("button", { name: /Draft note to keep/ });
  fireEvent.click(draftRow);
  expect((screen.getByLabelText("Message") as HTMLTextAreaElement).value).toBe(
    "Draft note to keep",
  );
});

test("thread switching focuses composer, preserves return focus, and Escape closes drawer consistently", async () => {
  const page1 = makeView({ revision: 1 });
  vi.mocked(call).mockResolvedValue(page1);
  // Start with drawer closed.
  localStorage.setItem(
    "fieldwork.agent.drawer",
    JSON.stringify({ open: false, wide: false, expanded: false }),
  );
  sessionStorage.setItem("fieldwork.agent.thread", "chat-1");

  render(<App />);
  const refreshBtn = await screen.findByRole("button", { name: "Refresh" });
  refreshBtn.focus();

  // Open drawer via shortcut -> focuses composer.
  fireEvent.keyDown(window, { key: "/", ctrlKey: true });
  const composer = await screen.findByLabelText("Message");
  expect(document.activeElement).toBe(composer);

  // Switch from saved conversation to Ongoing -> composer regains focus, return target stays refreshBtn.
  fireEvent.click(screen.getByRole("button", { name: "Ongoing" }));
  await screen.findByText("Current ongoing prompt");
  expect(document.activeElement).toBe(screen.getByLabelText("Message"));

  // Escape closes drawer and returns focus to refreshBtn (even if focus fell to body).
  (document.activeElement as HTMLElement).blur();
  fireEvent.keyDown(window, { key: "Escape" });
  expect(screen.queryByRole("complementary", { name: "Agent" })).toBeNull();
  expect(document.activeElement).toBe(refreshBtn);
});

test("New topic reveals divider, focuses composer, and fork passes expectedVersion while ignoring stale async switches", async () => {
  const page1 = makeView({ revision: 1 });
  const page2 = makeView({ revision: 2, ongoingId: "ongoing-2" });
  let current = page1;
  vi.mocked(call).mockImplementation(async (name) => {
    if (name === "new_topic") {
      current = page2;
      return page2;
    }
    return current;
  });

  let resolveFork!: (entry: {
    id: string;
    title: string;
    updated: string;
    source: string | null;
  }) => void;
  vi.mocked(forkConversation).mockImplementation(
    () =>
      new Promise((resolve) => {
        resolveFork = resolve;
      }),
  );

  render(<App />);
  const log = await screen.findByRole("log", { name: "Conversation" });
  Object.defineProperty(log, "scrollHeight", { value: 1200, configurable: true });
  Object.defineProperty(log, "clientHeight", { value: 400, configurable: true });
  log.scrollTop = 0;
  fireEvent.scroll(log);

  // Start New topic while scrolled to top: scrolls to bottom and focuses composer.
  fireEvent.click(screen.getByRole("button", { name: "New topic" }));
  await screen.findByText(/New topic started/);
  expect(log.scrollTop).toBe(1200);
  expect(document.activeElement).toBe(screen.getByLabelText("Message"));

  // Reset to page1 to verify fork passes contentVersion and ignores stale switch.
  cleanup();
  current = page1;
  vi.mocked(call).mockImplementation(async (name, args) => {
    if (name === "open_page" && args?.title === null)
      return makeView({ revision: 3, group: null, locked: false });
    return current;
  });
  render(<App />);
  await screen.findByText("Current ongoing prompt");
  fireEvent.click(screen.getByRole("button", { name: "Branch off" }));
  const purposeField = screen.getByLabelText("Purpose") as HTMLInputElement;
  fireEvent.change(purposeField, { target: { value: "Explore FastMCP tools" } });
  fireEvent.submit(purposeField.form!);
  expect(forkConversation).toHaveBeenCalledWith("ongoing", "1:", "Explore FastMCP tools");

  // Switch to another conversation before fork resolves: stale fork result must not hijack selection.
  fireEvent.click(screen.getByRole("link", { name: "Conversations" }));
  fireEvent.click(await screen.findByRole("button", { name: /^Python stack review/ }));
  expect(await screen.findByText("Explain the Python stack")).toBeTruthy();

  resolveFork({
    id: "chat-forked",
    title: "Forked title",
    updated: "2026-12-13T12:00:00Z",
    source: "ongoing",
  });
  await waitFor(() => expect(screen.getByText("Explain the Python stack")).toBeTruthy());
  expect(screen.queryByText("Forked title")).toBeNull();
});

test("mobile auto-dismiss does not overwrite saved drawer preference in localStorage", async () => {
  Object.defineProperty(window, "innerWidth", { value: 390, configurable: true });
  localStorage.setItem(
    "fieldwork.agent.drawer",
    JSON.stringify({ open: true, wide: false, expanded: false }),
  );
  const page1 = makeView({ revision: 1 });
  const page2 = makeView({ revision: 2, page: 1 });
  vi.mocked(call).mockImplementation(async (name, args) => {
    if (name === "open_page" && args?.page === 1) return page2;
    return page1;
  });

  render(<App />);
  await screen.findByRole("complementary", { name: "Agent" });

  // Navigating on a phone hides the drawer temporarily without writing open: false.
  fireEvent.click(screen.getByRole("link", { name: "Catalog" }));
  await waitFor(() => expect(screen.queryByRole("complementary", { name: "Agent" })).toBeNull());
  const saved = JSON.parse(localStorage.getItem("fieldwork.agent.drawer") ?? "{}");
  expect(saved.open).toBe(true);
});

test("opening a saved conversation carries its directory title immediately during load", async () => {
  const directory = makeView({ revision: 1, group: null, locked: false });
  vi.mocked(call).mockResolvedValue(directory);
  // Delay readConversation for chat-1 so we can inspect the loading transition.
  let resolveChat!: (v: Awaited<ReturnType<typeof readConversation>>) => void;
  vi.mocked(readConversation).mockImplementation(async (id) => {
    if (id === "chat-1") {
      return new Promise((resolve) => {
        resolveChat = resolve;
      });
    }
    return {
      title: "Ongoing",
      version: "1:|",
      content_version: "1:",
      contentVersion: "1:",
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
    };
  });

  render(<App />);
  const convBtn = await screen.findByRole("button", { name: /^Python stack review/ });
  fireEvent.click(convBtn);

  const aside = await screen.findByRole("complementary", { name: "Agent" });
  expect(within(aside).getByText("Python stack review")).toBeTruthy();
  expect(within(aside).queryByText("New conversation")).toBeNull();

  resolveChat({
    title: "Python stack review",
    version: "1:|",
    content_version: "1:",
    contentVersion: "1:",
    messages: [],
    lines: [{ id: "m1", role: "You", text: "Explain the Python stack" }],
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
  expect(await screen.findByText("Explain the Python stack")).toBeTruthy();
});

test("earlier topic refreshes when its server version changes and stays chronological across remote New topic", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    let currentView = makeView({ revision: 1 });
    vi.mocked(call).mockImplementation(async () => currentView);
    let earlierVersion = "0:";
    let earlierText = "Web preview v0";
    let loseRefresh = false;
    vi.mocked(readConversation).mockImplementation(async (id) => {
      if (id === "console") {
        if (loseRefresh) {
          loseRefresh = false;
          throw new Error("Lost one earlier-topic reply");
        }
        return {
          title: "Legacy console topic",
          version: `${earlierVersion}|`,
          content_version: earlierVersion,
          contentVersion: earlierVersion,
          messages: [],
          lines: [{ id: "old1", role: "Agent", text: earlierText }],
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
        };
      }
      if (id === "ongoing") {
        return {
          title: "Ongoing",
          version: `1:|console@${earlierVersion}`,
          content_version: "1:",
          contentVersion: "1:",
          messages: [],
          lines: [{ id: "o1", role: "You", text: "Topic middle prompt" }],
          changes: {},
          turns: [],
          branches: [],
          source: null,
          source_label: null,
          sourceLabel: null,
          origin_location: null,
          originLocation: null,
          earlier: [
            {
              id: "console",
              title: "Legacy console topic",
              updated: "2026-12-12T09:00:00Z",
              version: earlierVersion,
            },
          ],
          exists: true,
        };
      }
      return {
        title: "Ongoing",
        version: `empty:ongoing@1:,console@${earlierVersion}`,
        content_version: null,
        contentVersion: null,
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
        earlier: [
          {
            id: "ongoing",
            title: "Topic middle prompt",
            updated: "2026-12-13T10:00:00Z",
            version: "1:",
          },
          {
            id: "console",
            title: "Legacy console topic",
            updated: "2026-12-12T09:00:00Z",
            version: earlierVersion,
          },
        ],
        exists: true,
      };
    });

    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: "Show earlier topic" }));
    expect(await screen.findByText("Web preview v0")).toBeTruthy();

    // Another tab updates the earlier topic's preview version -> next poll refreshes it.
    earlierVersion = "0:change-2";
    earlierText = "Protocols preview v2";
    loseRefresh = true;
    await vi.advanceTimersByTimeAsync(4100);
    await waitFor(() => expect(loseRefresh).toBe(false));
    expect(screen.getByText("Web preview v0")).toBeTruthy();
    await vi.advanceTimersByTimeAsync(4100);
    expect(await screen.findByText("Protocols preview v2")).toBeTruthy();

    // Another tab starts a new topic while console is already revealed -> middle topic stays chronological.
    currentView = makeView({ revision: 2, ongoingId: "ongoing-remote" });
    await vi.advanceTimersByTimeAsync(3100);
    expect(await screen.findByText("Topic middle prompt")).toBeTruthy();
    const text = screen.getByRole("log", { name: "Conversation" }).textContent ?? "";
    expect(text.indexOf("Protocols preview v2")).toBeLessThan(text.indexOf("Topic middle prompt"));
  } finally {
    vi.useRealTimers();
  }
});

test("closing and reopening the drawer preserves reading position when scrolled up", async () => {
  vi.mocked(call).mockResolvedValue(makeView({ revision: 1 }));
  render(<App />);
  const log = await screen.findByRole("log", { name: "Conversation" });
  Object.defineProperty(log, "scrollHeight", { value: 1200, configurable: true });
  Object.defineProperty(log, "clientHeight", { value: 400, configurable: true });
  log.scrollTop = 120;
  fireEvent.scroll(log);

  // Close and reopen drawer.
  fireEvent.click(screen.getByRole("button", { name: "Close agent" }));
  expect(screen.queryByRole("complementary", { name: "Agent" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Agent" }));

  const reopenedLog = await screen.findByRole("log", { name: "Conversation" });
  expect(reopenedLog.scrollTop).toBe(120);
});

test("context line, location markers, activity actors, branch marker reopening, and inline rename work", async () => {
  const filteredView = makeView({
    revision: 4,
    pageContext: {
      layout: "abc",
      layer: "Web",
      selected: "React 19",
      filters: {},
    },
    recent: [
      {
        seq: 2,
        actor: "person",
        at: "2026-12-13T10:01:00Z",
        text: "Filtered to Web (3 technologies)",
      },
      { seq: 3, actor: "agent", at: "2026-12-13T10:02:00Z", text: "Selected React 19" },
    ],
  });
  vi.mocked(call).mockResolvedValue(filteredView);
  vi.mocked(renameConversation).mockResolvedValue({
    id: "chat-branch-1",
    title: "React 19 deep dive",
    updated: "2026-12-13T12:00:00Z",
    source: "ongoing",
    source_label: "Ongoing",
    origin_location: "MCP Form Demos",
  });
  vi.mocked(readConversation).mockImplementation(async (id) => {
    if (id === "chat-branch-1") {
      return {
        title: "Explore React 19",
        version: "2:|",
        content_version: "2:",
        contentVersion: "2:",
        messages: [],
        lines: [
          { id: "b1", role: "You", text: "First prompt" },
          { id: "b2", role: "Agent", text: "Reply 1" },
          { id: "b3", role: "You", text: "Now on demos" },
        ],
        changes: {},
        turns: [
          { index: 0, location: "Stack Overview › Overview" },
          { index: 1, location: "MCP Form Demos" },
        ],
        branches: [],
        source: "ongoing",
        source_label: "Ongoing",
        sourceLabel: "Ongoing",
        origin_location: "MCP Form Demos",
        originLocation: "MCP Form Demos",
        earlier: [],
        exists: true,
      };
    }
    return {
      title: "Ongoing",
      version: "2:|",
      content_version: "2:",
      contentVersion: "2:",
      messages: [],
      lines: [
        { id: "u1", role: "You", text: "First prompt" },
        { id: "a1", role: "Agent", text: "Reply 1" },
        { id: "u2", role: "You", text: "Now on demos" },
      ],
      changes: {},
      turns: [
        { index: 0, location: "Stack Overview › Overview" },
        { index: 1, location: "MCP Form Demos" },
      ],
      branches: [{ id: "chat-branch-1", title: "Explore React 19", after_turn: 2 }],
      source: null,
      source_label: null,
      sourceLabel: null,
      origin_location: null,
      originLocation: null,
      earlier: [],
      exists: true,
    };
  });

  render(<App />);
  const aside = await screen.findByRole("complementary", { name: "Agent" });

  // Point 1: Live context line above composer.
  expect(
    within(aside).getByText("Stack Overview › Overview · Web · React 19 selected"),
  ).toBeTruthy();

  // Point 2: Durable location marker before the user message where location changed.
  expect(await within(aside).findByText("On MCP Form Demos")).toBeTruthy();

  // Point 3: Recent activity shows actor ("You" and "Agent").
  expect(within(aside).getByText("Filtered to Web (3 technologies)")).toBeTruthy();
  expect(within(aside).getByText("Selected React 19")).toBeTruthy();
  const activity = aside.querySelector(".activity")!;
  expect(within(activity as HTMLElement).getByText("You")).toBeTruthy();
  expect(within(activity as HTMLElement).getByText("Agent")).toBeTruthy();

  // Point 4: Clicking "Branched off: ..." marker in Ongoing reopens the branch, which shows origin + way back.
  fireEvent.click(within(aside).getByRole("button", { name: /Branched off: Explore React 19/ }));
  expect(await within(aside).findByText(/Branched from/)).toBeTruthy();
  expect(aside.querySelector(".thread-origin")?.textContent).toContain("MCP Form Demos");

  // Point 5: Inline rename in drawer footer calls renameConversation and updates the title.
  fireEvent.click(within(aside).getByRole("button", { name: "Rename Explore React 19" }));
  const renameInput = within(aside).getByLabelText("Conversation title") as HTMLInputElement;
  fireEvent.change(renameInput, { target: { value: "React 19 deep dive" } });
  fireEvent.submit(renameInput.form!);
  expect(renameConversation).toHaveBeenCalledWith("chat-branch-1", "React 19 deep dive");
  expect(await within(aside).findByText("React 19 deep dive")).toBeTruthy();
});

test("practice navigation follows a renamed server home", async () => {
  localStorage.setItem("fieldwork.mode", "Use it");
  const view = makeView({ examples: [{ title: "MCP Form Demos", label: "Try the form" }] });
  vi.mocked(call).mockResolvedValue(view);
  render(<App />);
  expect(await screen.findByText("What would you like to try?")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Practice tasks" }));
  const home = screen.getByRole("link", { name: "Choose a task" });
  expect(home.getAttribute("href")).toBe("?group=Stack+Overview&page=1");
  expect(home.getAttribute("aria-current")).toBe("page");
});
