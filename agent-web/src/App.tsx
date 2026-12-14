import { Experience, ModeSwitch, useMode } from "./Modes";
import { FinishTask, StudyScreen } from "./Study";
import { ApplicationContext } from "./ApplicationContext";
import { Builder, LabContext } from "./LabContext";
import { useCallback, useEffect, useRef, useState } from "react";
import { Menu, RefreshCw, X } from "lucide-react";
import { AgentDrawer } from "./AgentDrawer";
import type { ScrollAnchor } from "./Conversation";
import { Conversations } from "./Conversations";
import { PRODUCT } from "./lib/product";
import { isOngoing, urlThread } from "./lib/routes";
import { Navigation } from "./Navigation";
import type { Placement } from "./Surface";
import { useConsole } from "./useConsole";
import { useWorkbenchEditor } from "./useWorkbenchEditor";
import { DeleteWorkbenchDialog, WorkbenchView } from "./WorkbenchControls";
import { blockLabel } from "./catalog/gallery";
import { AgentLevel, OpenThread, RecordFocus } from "./catalog/shared";
import type { Action, View } from "./lib/console";
import { WireLog } from "./WireLog";

type DrawerPrefs = {
  open: boolean;
  wide: boolean;
  expanded: boolean;
};

const drawerStorageKey = "fieldwork.agent.drawer";

function loadDrawerPrefs(simple: boolean): DrawerPrefs {
  const hasLinkedThread = urlThread(location.search) !== null;
  const fallback: DrawerPrefs = {
    open: hasLinkedThread || (!simple && window.innerWidth > 1040),
    wide: false,
    expanded: false,
  };
  try {
    const raw = localStorage.getItem(drawerStorageKey);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<DrawerPrefs>;
    return {
      open: hasLinkedThread || (typeof parsed.open === "boolean" ? parsed.open : fallback.open),
      wide: typeof parsed.wide === "boolean" ? parsed.wide : false,
      expanded: typeof parsed.expanded === "boolean" ? parsed.expanded : false,
    };
  } catch {
    return fallback;
  }
}

function saveDrawerPrefs(prefs: DrawerPrefs) {
  try {
    localStorage.setItem(drawerStorageKey, JSON.stringify(prefs));
  } catch {
    /* Ignore storage errors in private mode. */
  }
}

export function App() {
  const { mode, choose } = useMode();
  const builder = mode === "Build it";
  const {
    lab,
    appSelection,
    focus,
    change,
    view,
    act,
    error,
    setError,
    thread,
    text,
    setText,
    selectedThread,
    selectThread,
    draftEntry,
    startNewConversation,
    branchActiveThread,
    renameThread,
    startNewTopic,
    wake,
    setWake,
    refresh,
  } = useConsole(builder);
  const [drawerPrefs, setDrawerPrefsState] = useState<DrawerPrefs>(() =>
    loadDrawerPrefs(mode === "Use it"),
  );
  const [mobileDismissed, setMobileDismissed] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const drawerOpen = drawerPrefs.open && !mobileDismissed && (!!view?.agentEnabled || historyOpen);
  const drawerOpenRef = useRef(drawerOpen);
  drawerOpenRef.current = drawerOpen;
  const drawerPrefsRef = useRef(drawerPrefs);
  drawerPrefsRef.current = drawerPrefs;
  const isExpandedRef = useRef(false);

  const updateDrawer = useCallback((updater: (prev: DrawerPrefs) => DrawerPrefs) => {
    setDrawerPrefsState((prev) => {
      const next = updater(prev);
      saveDrawerPrefs(next);
      return next;
    });
  }, []);

  // Clear temporary mobile dismissal when resizing back above phone width.
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 700px)");
    const onChange = (event: MediaQueryListEvent) => {
      if (!event.matches) setMobileDismissed(false);
    };
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  const [placement, setPlacement] = useState<Placement>();
  useEffect(() => {
    if (!placement) return;
    const timer = window.setTimeout(() => setPlacement(undefined), 5000);
    return () => window.clearTimeout(timer);
  }, [placement]);

  const toggleRef = useRef<HTMLButtonElement>(null);
  const asideRef = useRef<HTMLElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const drawerOwnedRef = useRef(false);
  const [focusTick, setFocusTick] = useState(0);
  const scrollMemoryRef = useRef(new Map<string, ScrollAnchor>());
  const navDrawer = useRef<HTMLDialogElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const shortcutHint = /Mac|iPhone|iPad/i.test(navigator.platform) ? "⌘/" : "Ctrl+/";

  const focusComposer = useCallback(() => {
    const field = composerRef.current;
    if (field && !field.disabled) {
      // On touch screens let people read the conversation before raising the keyboard.
      const target = window.matchMedia("(pointer: coarse)").matches
        ? asideRef.current?.querySelector<HTMLElement>(".agent-heading")
        : field;
      (target ?? field).focus({ preventScroll: true });
      drawerOwnedRef.current = true;
      return true;
    }
    const fallback = asideRef.current?.querySelector<HTMLElement>("button:not(:disabled)");
    if (fallback) {
      fallback.focus({ preventScroll: true });
      drawerOwnedRef.current = true;
      return true;
    }
    return false;
  }, []);

  const requestComposerFocus = useCallback(() => {
    setFocusTick((n) => n + 1);
  }, []);

  const openDrawer = useCallback(
    (options: { expanded?: boolean; focus?: boolean } = {}) => {
      const active = document.activeElement;
      if (
        !drawerOpenRef.current &&
        active instanceof HTMLElement &&
        active !== document.body &&
        active !== document.documentElement &&
        !asideRef.current?.contains(active)
      ) {
        returnFocusRef.current = active;
      }
      setMobileDismissed(false);
      updateDrawer((prev) => ({
        ...prev,
        open: true,
        ...(options.expanded !== undefined ? { expanded: options.expanded } : {}),
      }));
      if (options.focus) {
        drawerOwnedRef.current = true;
        requestComposerFocus();
      }
    },
    [requestComposerFocus, updateDrawer],
  );

  const closeDrawer = useCallback(
    (restoreFocus = true) => {
      drawerOwnedRef.current = false;
      setHistoryOpen(false);
      setMobileDismissed(false);
      updateDrawer((prev) => ({ ...prev, open: false, expanded: false }));
      if (!restoreFocus) return;
      requestAnimationFrame(() => {
        const target = returnFocusRef.current;
        if (
          target &&
          target.isConnected &&
          !asideRef.current?.contains(target) &&
          !target.closest("[hidden]")
        ) {
          target.focus({ preventScroll: true });
        } else {
          toggleRef.current?.focus({ preventScroll: true });
        }
      });
    },
    [updateDrawer],
  );

  const dismissOnPhone = useCallback(() => {
    if (window.innerWidth <= 700 && drawerOpenRef.current) {
      drawerOwnedRef.current = false;
      setMobileDismissed(true);
    }
  }, []);

  const dockOnPage = useCallback(() => {
    if (drawerPrefsRef.current.expanded) {
      updateDrawer((prev) => ({ ...prev, expanded: false }));
    }
  }, [updateDrawer]);

  const reveal = useCallback(
    (next: View, index: number, added = false) => {
      const page = next.group?.pages[next.page];
      const block = page?.blocks[index];
      if (!page || !block || !next.surface) return;
      const name = blockLabel(block);
      dockOnPage();
      dismissOnPhone();
      setPlacement({
        surfaceId: next.surface.createSurface.surfaceId,
        index,
        message: added ? name + " added to " + page.title : name + " on " + page.title,
      });
    },
    [dockOnPage, dismissOnPhone],
  );

  const wb = useWorkbenchEditor({
    view,
    change,
    act,
    setError,
    dockOnPage,
    dismissOnPhone,
    reveal,
  });

  useEffect(() => {
    if (focusTick === 0 || !drawerOpen) return;
    const frame = requestAnimationFrame(() => focusComposer());
    return () => cancelAnimationFrame(frame);
  }, [focusTick, drawerOpen, thread.threadId, focusComposer]);

  useEffect(() => {
    function onFocusIn(e: FocusEvent) {
      const target = e.target;
      if (!(target instanceof HTMLElement)) return;
      if (asideRef.current?.contains(target)) {
        drawerOwnedRef.current = true;
      } else if (target !== document.body && target !== document.documentElement) {
        drawerOwnedRef.current = false;
      }
    }
    window.addEventListener("focusin", onFocusIn);
    return () => window.removeEventListener("focusin", onFocusIn);
  }, []);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (document.querySelector("dialog[open]")) return;
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key === "/") {
        e.preventDefault();
        if (drawerOpenRef.current) closeDrawer(true);
        else openDrawer({ focus: true });
        return;
      }
      if (e.key === "Escape" && !e.defaultPrevented && drawerOpenRef.current) {
        const active = document.activeElement;
        const ownsInteraction =
          (active instanceof Node && asideRef.current?.contains(active)) ||
          isExpandedRef.current ||
          window.innerWidth <= 1040 ||
          (active === document.body && drawerOwnedRef.current);
        if (ownsInteraction) {
          e.preventDefault();
          closeDrawer(true);
        }
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [closeDrawer, openDrawer]);

  const destination = view ? (view.group?.title ?? "conversations") : undefined;
  const previous = useRef(destination);
  useEffect(() => {
    if (
      previous.current !== undefined &&
      previous.current !== destination &&
      document.activeElement === document.body
    ) {
      document.getElementById("content")?.focus({ preventScroll: true });
    }
    previous.current = destination;
  }, [destination]);

  if (!view)
    return (
      <main>
        {error || `Loading ${PRODUCT.name}…`}{" "}
        {error && (
          <button type="button" onClick={() => void refresh()}>
            Retry
          </button>
        )}
      </main>
    );

  if (view.study && view.study !== "working")
    return <StudyScreen phase={view.study} act={act} error={error} />;
  const { group, locked } = view;
  const isExpanded = drawerOpen && drawerPrefs.expanded && !group;
  isExpandedRef.current = isExpanded;
  const paneClass = isExpanded
    ? "agent-pane expanded"
    : `agent-pane ${drawerPrefs.wide ? "wide" : "show"}`;

  function open(title: string | null, page = 0) {
    setHistoryOpen(false);
    if (title !== null || drawerPrefsRef.current.expanded) dockOnPage();
    dismissOnPhone();
    wb.onNavigate(title);
    return act("open_page", { title, page });
  }

  // A block that links to another page navigates the way the rail does, so the
  // phone drawer gets out of the way and edit mode is asked first.
  const pageAction: Action = (name, args, notify) =>
    name === "open_page" && (typeof args.title === "string" || args.title === null)
      ? open(args.title, typeof args.page === "number" ? args.page : 0)
      : act(name, args, notify);

  const chatAction: Action = async (name, args, notify) => {
    if (name !== "add_component") return pageAction(name, args, notify);
    let inlineError = "";
    const next = await change(name, args, (message) => {
      inlineError = message;
    });
    if (inlineError) throw new Error(inlineError);
    const page = next?.group?.pages[next.page];
    if (next && page) reveal(next, page.blocks.length - 1, true);
    return !!next;
  };

  return (
    <AgentLevel value={view.level.number}>
      <RecordFocus value={view.agentEnabled && !view.desk && !view.application ? focus : null}>
        <Experience value={view.study ? "Understand it" : mode}>
          <Builder value={builder}>
            <ApplicationContext
              value={{
                ...appSelection,
                view,
                act: pageAction,
                ask: () => openDrawer({ focus: true }),
              }}
            >
              <LabContext
                value={{
                  ...lab,
                  view,
                  act: pageAction,
                  refresh,
                  ask: () => openDrawer({ focus: true }),
                  reveal: () => {
                    dockOnPage();
                    if (window.innerWidth <= 1040) closeDrawer(false);
                    requestAnimationFrame(() =>
                      document.getElementById("incident-details")?.focus(),
                    );
                  },
                }}
              >
                <div className="shell" data-mode={view.study ? "study" : mode}>
                  <title>
                    {mode === "Use it" && group?.title === "The Bets" && view.page === 0
                      ? `Practice tasks · ${PRODUCT.name}`
                      : group
                        ? group.pages.length === 1
                          ? `${group.title} · ${PRODUCT.name}`
                          : `${group.pages[view.page]?.title} · ${group.title} · ${PRODUCT.name}`
                        : `Conversations · ${PRODUCT.name}`}
                  </title>
                  <a
                    href="#content"
                    className="skip"
                    onClick={(e) => {
                      e.preventDefault();
                      document.getElementById("content")?.focus();
                    }}
                  >
                    Skip to content
                  </a>
                  <a className="skip" href="#workspace-tools">
                    Skip to workspace controls
                  </a>
                  <Navigation
                    view={view}
                    drawer={navDrawer}
                    open={(title, page) => void open(title, page)}
                    restore={(title) => void wb.restore(title)}
                    removeArchived={(name) => wb.setPendingDelete(name)}
                    importFile={() => file.current?.click()}
                    create={() => void wb.createWorkbench()}
                  />
                  <input
                    hidden
                    type="file"
                    accept=".json"
                    ref={file}
                    onChange={(e) => {
                      const source = e.target.files?.[0];
                      e.target.value = "";
                      if (source) void wb.importFile(source);
                    }}
                  />
                  <div className="content">
                    {error && (
                      <div role="alert">
                        {error}
                        <button
                          type="button"
                          aria-label="Dismiss error"
                          onClick={() => setError("")}
                        >
                          <X aria-hidden="true" />
                        </button>
                      </div>
                    )}
                    {group ? (
                      <OpenThread
                        value={(id, title) => {
                          selectThread(id, title);
                          openDrawer({ focus: true });
                        }}
                      >
                        <WorkbenchView
                          view={view}
                          group={group}
                          locked={locked}
                          wb={wb}
                          act={pageAction}
                          placement={placement}
                          agentRunning={thread.running}
                          open={(title, page) => void open(title, page)}
                          onDescribe={(prompt) => {
                            openDrawer({ focus: true });
                            void thread.send(prompt);
                          }}
                        />
                      </OpenThread>
                    ) : (
                      <Conversations
                        hidden={isExpanded}
                        ongoing={view.ongoingId}
                        readOnly={!view.agentEnabled}
                        current={
                          thread.isOngoing
                            ? thread.lines.find((l) => l.role === "You")?.text
                            : undefined
                        }
                        activeThreadId={selectedThread}
                        draftEntry={draftEntry}
                        busy={thread.running}
                        openConversation={(entry) => {
                          setHistoryOpen(!view.agentEnabled);
                          selectThread(isOngoing(entry.id) ? null : entry.id, entry.title);
                          openDrawer({ expanded: true, focus: true });
                        }}
                        startConversation={() => {
                          startNewConversation();
                          openDrawer({ expanded: true, focus: true });
                        }}
                        renameConversation={renameThread}
                      />
                    )}
                    {drawerOpen && thread.threadId && (
                      <AgentDrawer
                        view={view}
                        thread={thread}
                        draft={{ text, setText }}
                        wake={{ enabled: wake, setEnabled: setWake }}
                        drawer={{
                          paneClass,
                          isWideOrExpanded: group ? drawerPrefs.wide : isExpanded,
                          resizeLabel: group
                            ? drawerPrefs.wide
                              ? "Narrow agent"
                              : "Widen agent"
                            : isExpanded
                              ? "Dock agent"
                              : "Expand agent",
                          asideRef,
                          composerRef,
                          returnFocusRef,
                          scrollMemory: scrollMemoryRef.current,
                          onResize: () => {
                            if (group) updateDrawer((prev) => ({ ...prev, wide: !prev.wide }));
                            else updateDrawer((prev) => ({ ...prev, expanded: !prev.expanded }));
                          },
                          onClose: () => closeDrawer(true),
                          onFocusInside: () => {
                            drawerOwnedRef.current = true;
                          },
                        }}
                        actions={{
                          act: chatAction,
                          reveal: (index) => reveal(view, index),
                          promoteNew: wb.promoteNew,
                          duplicateAndAdd: wb.duplicateAndAdd,
                          onNewTopic: async () => {
                            if (await startNewTopic()) requestComposerFocus();
                          },
                          onBranchOff: async (purpose) => {
                            const branched = await branchActiveThread(purpose);
                            if (branched) requestComposerFocus();
                            return Boolean(branched);
                          },
                          onRename: async (title) =>
                            thread.threadId ? renameThread(thread.threadId, title) : false,
                          onOpenBranch: (id, title) => {
                            selectThread(id, title);
                            requestComposerFocus();
                          },
                          onReturnToOrigin: (source) => {
                            selectThread(isOngoing(source) ? null : source);
                            requestComposerFocus();
                          },
                          onBackToOngoing: () => {
                            selectThread(null);
                            requestComposerFocus();
                          },
                          onNewConversation: () => {
                            startNewConversation();
                            requestComposerFocus();
                          },
                        }}
                      />
                    )}
                  </div>
                  {builder && <WireLog />}
                  <footer className="workspace-tools" id="workspace-tools" tabIndex={-1}>
                    <button
                      type="button"
                      className="nav-toggle"
                      aria-label="Open navigation"
                      aria-haspopup="dialog"
                      onClick={() => navDrawer.current?.showModal()}
                    >
                      <Menu aria-hidden="true" />
                    </button>
                    <strong>{PRODUCT.name}</strong>
                    {view.study === "working" && <FinishTask act={act} busy={thread.running} />}
                    {!view.study && (
                      <ModeSwitch
                        mode={mode}
                        disabled={wb.isEditing}
                        choose={(next) => {
                          choose(next);
                          if (next === "Use it" && group && view.examples?.length) {
                            if (view.examples.some((e) => e.title === group.title)) {
                              if (view.page !== 0) void open(group.title);
                            } else if (locked && (group.title !== "The Bets" || view.page !== 0))
                              void open("The Bets");
                          }
                        }}
                      />
                    )}
                    {builder && (
                      <small
                        className={"level-chip level-" + view.level.number}
                        title="How much the agent may do in this console. Set with AGENT_CORE_LEVEL."
                      >
                        <b>Level {view.level.number}</b>
                        {view.level.name}
                      </small>
                    )}
                    <button
                      type="button"
                      aria-label="Refresh"
                      onClick={() => {
                        setError("");
                        void refresh();
                      }}
                    >
                      <RefreshCw aria-hidden="true" />
                    </button>
                    {view.agentEnabled && (
                      <button
                        type="button"
                        aria-label={builder ? "Agent" : "Ask"}
                        ref={toggleRef}
                        aria-expanded={drawerOpen}
                        aria-keyshortcuts="Control+/ Meta+/"
                        title={`Agent (${shortcutHint})`}
                        onClick={() => {
                          if (drawerOpen) closeDrawer(false);
                          else openDrawer({ focus: true });
                        }}
                      >
                        {builder ? "Agent" : "Ask"}
                      </button>
                    )}
                  </footer>
                  <DeleteWorkbenchDialog
                    title={wb.pendingDelete}
                    busy={wb.deleting}
                    onCancel={() => {
                      if (!wb.deleting) wb.setPendingDelete(null);
                    }}
                    onConfirm={wb.confirmDeleteArchived}
                  />
                </div>
              </LabContext>
            </ApplicationContext>
          </Builder>
        </Experience>
      </RecordFocus>
    </AgentLevel>
  );
}
