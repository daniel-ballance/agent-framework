// @vitest-environment jsdom
import { createRef } from "react";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import axe from "axe-core";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { AgentDrawer } from "./AgentDrawer";
import { Builder } from "./LabContext";
import type { View } from "./lib/console";
import { listConversations } from "./lib/history";
import type { ThreadState } from "./useThread";

vi.mock("./lib/history", () => ({ listConversations: vi.fn() }));

beforeEach(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.mocked(listConversations).mockResolvedValue([
    { id: "chat-2", title: "Saved review", updated: "2026-12-13T10:00:00Z", source: null },
  ]);
});

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});

function makeView(overrides: Partial<View> = {}): View {
  return {
    revision: 1,
    automationsVersion: 0,
    groups: ["Stack Overview"],
    home: "Stack Overview",
    builtIns: { "Stack Overview": ["Overview"] },
    sections: [{ title: "Start Here", icon: "compass", groups: ["Stack Overview"] }],
    destinations: {},
    sources: {},
    layers: ["Python", "Web"],
    locked: true,
    level: { number: 3, name: "Agent driven" },
    agentEnabled: true,
    starters: [],
    agentLabel: "Local demo",
    ongoingId: "ongoing",
    group: {
      title: "Stack Overview",
      version: 1,
      pages: [{ title: "Overview", blocks: [] }],
    },
    page: 0,
    recent: [
      { seq: 1, actor: "person", at: "2026-12-13T10:00:00Z", text: "Filtered stack" },
      { seq: 2, actor: "agent", at: "2026-12-13T10:01:00Z", text: "Selected React 19" },
    ],
    surface: null,
    ...overrides,
  };
}

function makeThread(
  overrides: Partial<ThreadState & { displayTitle?: string }> = {},
): ThreadState & { displayTitle?: string } {
  return {
    threadId: "ongoing",
    title: "Ongoing",
    displayTitle: "Ongoing",
    isOngoing: true,
    isDraft: false,
    lines: [{ id: "u1", role: "You", text: "Explain the stack" }],
    changes: {},
    turns: [],
    branches: [],
    source: null,
    sourceLabel: null,
    originLocation: null,
    revealedTopics: [],
    unrevealedCount: 0,
    loadingEarlier: false,
    showEarlier: vi.fn(async () => {}),
    preserveTopic: vi.fn(),
    setTitle: vi.fn(),
    resetSignal: 0,
    loading: false,
    running: false,
    progress: "",
    failed: [],
    allFailures: [],
    contentVersion: "1:",
    send: vi.fn(async () => {}),
    answerQuestion: vi.fn(async () => {}),
    retry: vi.fn(async () => {}),
    dismiss: vi.fn(),
    updatePreview: vi.fn(),
    ...overrides,
  };
}

function renderDrawer(
  options: {
    builder?: boolean;
    view?: Partial<View>;
    thread?: Partial<ThreadState & { displayTitle?: string }>;
  } = {},
) {
  const onResize = vi.fn();
  const onClose = vi.fn();
  const onBranchOff = vi.fn(async () => true);
  const onRename = vi.fn(async () => true);
  const onNewTopic = vi.fn();
  const onBackToOngoing = vi.fn();
  const onNewConversation = vi.fn();
  const onOpenBranch = vi.fn();
  const rendered = render(
    <Builder value={options.builder ?? true}>
      <AgentDrawer
        view={makeView(options.view)}
        thread={makeThread(options.thread)}
        draft={{ text: "Hello", setText: vi.fn() }}
        wake={{ enabled: false, setEnabled: vi.fn() }}
        drawer={{
          paneClass: "agent-pane show",
          isWideOrExpanded: false,
          resizeLabel: "Widen agent",
          asideRef: createRef<HTMLElement>(),
          composerRef: createRef<HTMLTextAreaElement>(),
          returnFocusRef: createRef<HTMLElement>(),
          scrollMemory: new Map(),
          onResize,
          onClose,
          onFocusInside: vi.fn(),
        }}
        actions={{
          act: vi.fn(async () => true),
          reveal: vi.fn(),
          promoteNew: vi.fn(async () => true),
          duplicateAndAdd: vi.fn(async () => true),
          onNewTopic,
          onBranchOff,
          onRename,
          onOpenBranch,
          onReturnToOrigin: vi.fn(),
          onBackToOngoing,
          onNewConversation,
        }}
      />
    </Builder>,
  );
  return { ...rendered, onResize, onClose, onBranchOff, onRename, onOpenBranch };
}

test("AgentDrawer keeps its heading clear and routine actions in the footer", async () => {
  const { container, onResize, onClose } = renderDrawer({ builder: true });
  const aside = screen.getByRole("complementary", { name: "Agent" });
  const heading = within(aside).getByRole("heading", { level: 2, name: "Agent" });
  expect(heading.querySelectorAll("button, a, input, select")).toHaveLength(0);

  const footer = aside.querySelector("footer.drawer-footer") as HTMLElement;
  expect(footer).toBeTruthy();
  expect(within(footer).getByRole("button", { name: "New topic" })).toBeTruthy();
  expect(within(footer).getByRole("button", { name: "Branch off" })).toBeTruthy();
  fireEvent.click(within(footer).getByRole("button", { name: "Widen agent" }));
  expect(onResize).toHaveBeenCalledOnce();
  fireEvent.click(within(footer).getByRole("button", { name: "Close agent" }));
  expect(onClose).toHaveBeenCalledOnce();

  fireEvent.click(within(footer).getByRole("button", { name: "Branch off" }));
  expect(within(footer).getByRole("button", { name: "Send" })).toBeTruthy();
  expect(aside.querySelector("button.primary, button.danger")).toBeNull();
  const audit = await axe.run(container, { rules: { "color-contrast": { enabled: false } } });
  expect(audit.violations.map((v) => v.id)).toEqual([]);
});

test("Named conversation shows one title without duplication and keeps Rename in footer", async () => {
  const { container } = renderDrawer({
    builder: true,
    thread: {
      threadId: "chat-1",
      title: "Python stack review",
      displayTitle: "Python stack review",
      isOngoing: false,
      source: "ongoing",
      sourceLabel: "Ongoing",
      originLocation: "Stack Overview",
    },
  });
  const aside = screen.getByRole("complementary", { name: "Agent" });
  expect(within(aside).getAllByText("Python stack review")).toHaveLength(1);
  expect(
    within(aside).getByRole("heading", { level: 2, name: "Python stack review" }),
  ).toBeTruthy();
  const footer = aside.querySelector("footer.drawer-footer") as HTMLElement;
  const renameBtn = within(footer).getByRole("button", { name: "Rename Python stack review" });
  expect(renameBtn.textContent).toBe("Rename");
  fireEvent.click(renameBtn);
  expect(aside.querySelector("button.primary")).toBeNull();

  const audit = await axe.run(container, { rules: { "color-contrast": { enabled: false } } });
  expect(audit.violations.map((v) => v.id)).toEqual([]);
});

test("Use-it mode renders ChatTools in drawer footer without nested footers or header clutter", async () => {
  const { container, onOpenBranch } = renderDrawer({ builder: false });
  const aside = screen.getByRole("complementary", { name: "Agent" });
  expect(within(aside).getByRole("heading", { level: 2, name: "Assistant" })).toBeTruthy();
  expect(aside.querySelectorAll("footer footer")).toHaveLength(0);
  const footer = aside.querySelector("footer.drawer-footer") as HTMLElement;
  expect(within(footer).getByRole("button", { name: "New chat" })).toBeTruthy();
  expect(within(footer).getByRole("button", { name: "Make a copy" })).toBeTruthy();
  fireEvent.click(within(footer).getByRole("button", { name: "History" }));
  fireEvent.click(await within(footer).findByRole("button", { name: "Saved review" }));
  expect(onOpenBranch).toHaveBeenCalledWith("chat-2", "Saved review");

  const audit = await axe.run(container, { rules: { "color-contrast": { enabled: false } } });
  expect(audit.violations.map((v) => v.id)).toEqual([]);
});

test("the drawer follows the keyboard and keeps Send in place through blur", () => {
  const viewport = Object.assign(new EventTarget(), {
    height: window.innerHeight,
    scale: 1,
    offsetTop: 0,
  });
  vi.stubGlobal("visualViewport", viewport);
  const { container, unmount } = renderDrawer();
  vi.spyOn(container, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 52, 390, 700));
  const pane = screen.getByRole("complementary", { name: "Agent" });
  const field = screen.getByRole("textbox", { name: "Message" });
  field.focus();
  viewport.height = 380;
  viewport.dispatchEvent(new Event("resize"));
  expect(pane.style.getPropertyValue("--visible-height")).toBe("328px");
  expect(pane.style.getPropertyValue("--visible-top")).toBe("0px");
  viewport.offsetTop = 120;
  viewport.dispatchEvent(new Event("scroll"));
  field.blur();
  expect(pane.hasAttribute("data-reduced-viewport")).toBe(true);
  expect(pane.style.getPropertyValue("--visible-height")).toBe("380px");
  expect(pane.style.getPropertyValue("--visible-top")).toBe("68px");
  viewport.height = window.innerHeight;
  viewport.dispatchEvent(new Event("resize"));
  expect(pane.hasAttribute("data-reduced-viewport")).toBe(false);
  unmount();
  viewport.height = 380;
  viewport.dispatchEvent(new Event("resize"));
  expect(pane.hasAttribute("data-reduced-viewport")).toBe(false);
});
