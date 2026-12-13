import { useCallback, useEffect, useRef, useState } from "react";
import { Boxes, Menu, LockKeyhole, PanelRight, RefreshCw, X } from "lucide-react";
import { Assistant } from "./Assistant";
import type { ScrollAnchor } from "./Conversation";
import { Conversations } from "./Conversations";
import { Editor } from "./Editor";
import { GroupActions } from "./GroupActions";
import { importGroup } from "./lib/files";
import { urlThread } from "./lib/routes";
import { PageLink } from "./PageLink";
import { Navigation } from "./Navigation";
import { Surface, type Placement } from "./Surface";
import { useConsole } from "./useConsole";
import type { Block, Group, View, Action } from "./lib/console";

type Draft = {
  promotion?: { page: number; block: Block };
  initial: Group;
  replace: string | null;
  revision: number;
};

type DrawerPrefs = {
  open: boolean;
  wide: boolean;
  expanded: boolean;
};

const drawerStorageKey = "fieldwork.assistant.drawer";

function loadDrawerPrefs(): DrawerPrefs {
  const hasLinkedThread = urlThread(location.search) !== null;
  const fallback: DrawerPrefs = {
    open: hasLinkedThread || window.innerWidth > 1040,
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
  const {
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
  } = useConsole();
  const [drawerPrefs, setDrawerPrefsState] = useState<DrawerPrefs>(loadDrawerPrefs);
  const [mobileDismissed, setMobileDismissed] = useState(false);
  const drawerOpen = drawerPrefs.open && !mobileDismissed;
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
  const [archived, setArchived] = useState<string>();
  const [draft, setDraft] = useState<Draft>();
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
      field.focus({ preventScroll: true });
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
        {error || "Loading Fieldwork…"}{" "}
        {error && (
          <button type="button" onClick={() => void refresh()}>
            Retry
          </button>
        )}
      </main>
    );

  const { group, locked, revision } = view;
  const isExpanded = drawerOpen && drawerPrefs.expanded && !group;
  isExpandedRef.current = isExpanded;
  const paneClass = isExpanded
    ? "agent-pane expanded"
    : `agent-pane ${drawerPrefs.wide ? "wide" : "show"}`;

  function dockOnPage() {
    if (drawerPrefsRef.current.expanded) {
      updateDrawer((prev) => ({ ...prev, expanded: false }));
    }
  }

  async function restore(title: string) {
    if (await act("restore_group", { title })) {
      setArchived(undefined);
      dockOnPage();
      dismissOnPhone();
    }
  }

  function reveal(next: View, index: number, added = false) {
    const page = next.group?.pages[next.page];
    const block = page?.blocks[index];
    if (!page || !block || !next.surface) return;
    const name =
      block.component === "EndpointTable" ? "Endpoint table" : (block.dataset ?? block.component);
    dockOnPage();
    dismissOnPhone();
    setPlacement({
      surfaceId: next.surface.createSurface.surfaceId,
      index,
      message: added ? name + " added to " + page.title : name + " on " + page.title,
    });
  }

  const chatAction: Action = async (name, args, notify) => {
    if (name !== "add_component") return act(name, args, notify);
    let inlineError = "";
    const next = await change(name, args, (message) => {
      inlineError = message;
    });
    if (inlineError) throw new Error(inlineError);
    const page = next?.group?.pages[next.page];
    if (next && page) reveal(next, page.blocks.length - 1, true);
    return !!next;
  };

  async function save(g: Group) {
    if (!draft) return false;
    const { promotion } = draft;
    const index = promotion
      ? g.pages[promotion.page]?.blocks.findLastIndex(
          (b) =>
            b.component === promotion.block.component &&
            b.platform === promotion.block.platform &&
            b.text === promotion.block.text &&
            b.dataset === promotion.block.dataset,
        )
      : undefined;
    const landing = index !== undefined && index >= 0 ? promotion?.page : undefined;
    const next = await change("save_group", {
      group: g,
      replace: draft.replace,
      revision: draft.revision,
      page: landing,
    });
    if (next) {
      dockOnPage();
      if (landing !== undefined && index !== undefined) reveal(next, index, true);
    }
    return !!next;
  }

  function edit(initial: Group, replace: string | null = null) {
    setDraft({ initial, replace, revision });
  }

  function open(title: string | null, page = 0) {
    if (title !== null || drawerPrefsRef.current.expanded) dockOnPage();
    dismissOnPhone();
    void act("open_page", { title, page });
  }

  return (
    <div className="shell">
      <title>
        {group
          ? group.pages.length === 1
            ? `${group.title} · Fieldwork`
            : `${group.pages[view.page]?.title} · ${group.title} · Fieldwork`
          : "Conversations · Fieldwork"}
      </title>
      <header>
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
        <button
          type="button"
          className="nav-toggle"
          aria-label="Open navigation"
          aria-haspopup="dialog"
          onClick={() => navDrawer.current?.showModal()}
        >
          <Menu />
        </button>
        <strong>
          <Boxes />
          Fieldwork
        </strong>
        <span>{group ? (locked ? "Built-in" : "Workbench") : "Conversations"}</span>
        <small>Sample inventory</small>
        <button
          type="button"
          aria-label="Refresh"
          onClick={() => {
            setError("");
            void refresh();
          }}
        >
          <RefreshCw />
        </button>
        <button
          type="button"
          ref={toggleRef}
          aria-expanded={drawerOpen}
          aria-keyshortcuts="Control+/ Meta+/"
          title={`Assistant (${shortcutHint})`}
          onClick={() => {
            if (drawerOpen) closeDrawer(false);
            else openDrawer({ focus: true });
          }}
        >
          <PanelRight />
          Assistant
        </button>
      </header>
      <Navigation
        view={view}
        drawer={navDrawer}
        open={open}
        restore={restore}
        importFile={() => file.current?.click()}
        create={() =>
          edit({
            title: "New workbench",
            version: 1,
            pages: [
              { title: "Overview", blocks: [{ component: "Summary", text: "", notify: "stage" }] },
            ],
          })
        }
      />
      <input
        hidden
        type="file"
        accept=".json"
        ref={file}
        onChange={async (e) => {
          const source = e.target.files?.[0];
          e.target.value = "";
          if (!source) return;
          try {
            const imported = await importGroup(source);
            if (view.groups.includes(imported.title)) imported.title += " copy";
            edit(imported);
          } catch {
            setError("Choose a valid workbench JSON export under 256 KB.");
          }
        }}
      />
      <div className="content">
        {error && (
          <div role="alert">
            {error}
            <button type="button" aria-label="Dismiss error" onClick={() => setError("")}>
              <X />
            </button>
          </div>
        )}
        {group ? (
          <main>
            {archived && view.archived?.includes(archived) && (
              <div className="archive-receipt" role="status">
                <span>Archived {archived}</span>
                <button type="button" onClick={() => void restore(archived)}>
                  Undo
                </button>
                <button
                  type="button"
                  aria-label="Dismiss archive notice"
                  onClick={() => setArchived(undefined)}
                >
                  <X />
                </button>
              </div>
            )}
            <span className="section-name">
              {Object.keys(view.sections).find((section) =>
                view.sections[section]?.includes(group.title),
              ) ?? "Workbenches"}
            </span>
            <div className="toolbar">
              <h1 id="content" tabIndex={-1}>
                {group.title}
              </h1>
              {locked && (
                <small>
                  <LockKeyhole />
                  Built-in
                </small>
              )}
              <GroupActions
                key={group.title}
                group={group}
                locked={locked}
                edit={edit}
                archive={async () => {
                  if (await act("archive_group", { title: group.title })) setArchived(group.title);
                }}
              />
            </div>
            {group.pages.length > 1 && (
              <nav aria-label="Pages" className="tabs">
                {group.pages.map((page, i) => (
                  <PageLink
                    group={group.title}
                    page={i}
                    key={i}
                    aria-current={view.page === i ? "page" : undefined}
                    navigate={() => open(group.title, i)}
                  >
                    {page.title}
                  </PageLink>
                ))}
              </nav>
            )}
            {view.surface && (
              <Surface message={view.surface} act={act} placement={draft ? undefined : placement} />
            )}
          </main>
        ) : (
          <Conversations
            hidden={isExpanded}
            activeThreadId={selectedThread}
            draftEntry={draftEntry}
            busy={thread.running}
            openConversation={(entry) => {
              selectThread(entry.id, entry.title);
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
          <Assistant
            view={view}
            thread={thread}
            draft={{ text, setText }}
            wake={{ enabled: wake, setEnabled: setWake }}
            drawer={{
              paneClass,
              isWideOrExpanded: group ? drawerPrefs.wide : isExpanded,
              resizeLabel: group
                ? drawerPrefs.wide
                  ? "Narrow assistant"
                  : "Widen assistant"
                : isExpanded
                  ? "Dock assistant"
                  : "Expand assistant",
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
              edit: (initial, page, block) =>
                setDraft({ initial, revision, replace: null, promotion: { page, block } }),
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
                const isOngoingSource =
                  source === "ongoing" ||
                  source.startsWith("ongoing-") ||
                  source.startsWith("console");
                selectThread(isOngoingSource ? null : source);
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
      {draft && (
        <Editor
          datasets={view.datasets}
          initial={draft.initial}
          close={() => setDraft(undefined)}
          save={save}
        />
      )}
    </div>
  );
}
