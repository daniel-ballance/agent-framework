import { useEffect, useRef, useState } from "react";
import {
  ArrowUp,
  ArrowLeft,
  RotateCcw,
  GitFork,
  Plus,
  Bot,
  Boxes,
  Menu,
  LockKeyhole,
  Maximize2,
  Minimize2,
  PanelRight,
  RefreshCw,
  X,
} from "lucide-react";
import { Conversations } from "./Conversations";
import { Conversation } from "./Conversation";
import { Editor } from "./Editor";
import { GroupActions } from "./GroupActions";
import { importGroup } from "./lib/files";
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

export function App() {
  const {
    change,
    failed,
    retry,
    dismiss,
    title,
    loading,
    mode,
    selectMode,
    changes,
    updatePreview,
    view,
    act,
    error,
    setError,
    lines,
    send,
    running,
    wake,
    setWake,
    refresh,
  } = useConsole();
  const [panel, setPanel] = useState<"hide" | "show" | "wide">(() =>
    window.innerWidth <= 1040 ? "hide" : "show",
  );
  const [placement, setPlacement] = useState<Placement>();
  useEffect(() => {
    if (!placement) return;
    const timer = window.setTimeout(() => setPlacement(undefined), 5000);
    return () => window.clearTimeout(timer);
  }, [placement]);
  const [archived, setArchived] = useState<string>();
  const [draft, setDraft] = useState<Draft>();
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const toggle = useRef<HTMLButtonElement>(null);
  const drawer = useRef<HTMLDialogElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const destination = view?.group?.title ?? view?.threadId;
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
        {error || "Loading console…"}{" "}
        {error && <button onClick={() => void refresh()}>Retry</button>}
      </main>
    );
  const { group, locked, revision, threadId } = view;
  const text = threadId ? (drafts[threadId] ?? "") : "";
  function setText(value: string) {
    if (threadId) setDrafts((prev) => ({ ...prev, [threadId]: value }));
  }
  const busy = running || loading;
  async function restore(title: string) {
    if (await act("restore_group", { title })) {
      setArchived(undefined);
      if (window.innerWidth <= 1040) setPanel("hide");
    }
  }
  function reveal(next: View, index: number, added = false) {
    const page = next.group?.pages[next.page];
    const block = page?.blocks[index];
    if (!page || !block || !next.surface) return;
    const name =
      block.component === "EndpointTable" ? "Endpoint table" : (block.dataset ?? block.component);
    if (window.innerWidth <= 1040) setPanel("hide");
    setPlacement({
      surfaceId: next.surface.createSurface.surfaceId,
      index,
      message: added ? name + " added to " + page.title : name + " on " + page.title,
    });
  }
  const chatAction: Action = async (name, args, notify) => {
    if (name !== "add_component") return act(name, args, notify);
    const next = await change(name, args);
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
    if (next && landing !== undefined && index !== undefined) reveal(next, index, true);
    return !!next;
  }
  const AgentPane = group ? "aside" : "main";
  const AgentHeading = group ? "h2" : "h1";
  function edit(initial: Group, replace: string | null = null) {
    setDraft({ initial, replace, revision });
  }
  function open(title: string | null, page = 0) {
    if (window.innerWidth <= 1040) setPanel("hide");
    else if (!group || !title) setPanel("show");
    void act("open_page", { title, page });
  }
  return (
    <div className="shell">
      <title>
        {group
          ? group.pages.length === 1
            ? `${group.title} · Fieldwork`
            : `${group.pages[view.page]?.title} · ${group.title} · Fieldwork`
          : threadId
            ? "Chat · Fieldwork"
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
          className="nav-toggle"
          aria-label="Open navigation"
          aria-haspopup="dialog"
          onClick={() => drawer.current?.showModal()}
        >
          <Menu />
        </button>
        <strong>
          <Boxes />
          Fieldwork
        </strong>
        <span>{group ? "Console" : threadId ? "Chat" : "Conversations"}</span>
        <small>Sample inventory</small>
        <button
          aria-label="Refresh"
          onClick={() => {
            setError("");
            void refresh();
          }}
        >
          <RefreshCw />
        </button>
        {group && (
          <button
            ref={toggle}
            aria-label="Agent panel"
            aria-expanded={panel !== "hide"}
            onClick={() => setPanel(panel === "hide" ? "show" : "hide")}
          >
            <PanelRight />
            Agent
          </button>
        )}
      </header>
      <Navigation
        view={view}
        drawer={drawer}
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
            <button aria-label="Dismiss error" onClick={() => setError("")}>
              <X />
            </button>
          </div>
        )}
        {group && (
          <main>
            {archived && view.archived?.includes(archived) && (
              <div className="archive-receipt" role="status">
                <span>Archived {archived}</span>
                <button onClick={() => void restore(archived)}>Undo</button>
                <button aria-label="Dismiss archive notice" onClick={() => setArchived(undefined)}>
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
                  Locked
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
        )}
        {!threadId && (
          <Conversations
            mode={mode}
            selectMode={selectMode}
            act={act}
            busy={running}
            showPanel={() => setPanel("show")}
          />
        )}
        {threadId && (!group || panel !== "hide") && (
          <AgentPane
            onKeyDown={(e) => {
              if (group && e.key === "Escape") {
                setPanel("hide");
                toggle.current?.focus();
              }
            }}
            className={`agent-pane ${!group ? "solo" : panel}`}
          >
            <div className="thread-header">
              <AgentHeading
                className="agent-heading"
                id={!group ? "content" : undefined}
                tabIndex={!group ? -1 : undefined}
              >
                <Bot />
                <span className="thread-kind">{group ? "Agent" : "Chat"}</span>
                {!group && <span className="mobile-title">{title || "Chat"}</span>}
                {view.agentLabel && <small>{view.agentLabel}</small>}
                {group && (
                  <>
                    <button
                      aria-label="Resize agent"
                      onClick={() => setPanel(panel === "show" ? "wide" : "show")}
                    >
                      {panel === "show" ? <Maximize2 /> : <Minimize2 />}
                    </button>
                    <button
                      aria-label="Hide agent"
                      onClick={() => {
                        setPanel("hide");
                        toggle.current?.focus();
                      }}
                    >
                      <X />
                    </button>
                  </>
                )}
              </AgentHeading>
              <div className="thread-controls">
                {group ? (
                  <>
                    <small>Console</small>
                    <button
                      disabled={busy || !lines.length}
                      onClick={() => void act("restart_console", {})}
                    >
                      <RotateCcw />
                      Restart
                    </button>
                    <button
                      disabled={busy || !lines.length}
                      onClick={() => void act("fork_conversation", {})}
                    >
                      <GitFork />
                      Fork into Chat
                    </button>
                  </>
                ) : (
                  <>
                    <button aria-label="Conversations" onClick={() => open(null)}>
                      <ArrowLeft />
                      <span>Conversations</span>
                    </button>
                    <small className="thread-title">{title}</small>
                    <button
                      aria-label="New chat"
                      disabled={busy}
                      onClick={() => void act("open_conversation", {})}
                    >
                      <Plus />
                      <span>New chat</span>
                    </button>
                  </>
                )}
              </div>
            </div>
            {loading ? (
              <div role="status" className="messages">
                Loading conversation…
              </div>
            ) : (
              <Conversation
                key={threadId}
                act={chatAction}
                reveal={(index) => reveal(view, index)}
                edit={(initial, page, block) =>
                  setDraft({ initial, revision, replace: null, promotion: { page, block } })
                }
                {...{ lines, running, view, send, changes, updatePreview, failed, retry, dismiss }}
              />
            )}
            <details className="activity">
              <summary>Recent activity {wake && " · Wake enabled"}</summary>
              {view.recent.length ? (
                view.recent.slice(-3).map((action, i) => <p key={i}>{action}</p>)
              ) : (
                <p>No activity yet</p>
              )}
              <label htmlFor="allow-wake">
                <input
                  id="allow-wake"
                  type="checkbox"
                  checked={wake}
                  disabled={!view.agentEnabled}
                  onChange={(e) => setWake(e.target.checked)}
                />
                Allow components to wake agent
              </label>
            </details>
            <form
              className="composer"
              onSubmit={(e) => {
                e.preventDefault();
                if (busy || !text.trim()) return;
                void send(text, { onStart: () => setText("") });
              }}
            >
              <input
                disabled={!view.agentEnabled}
                name="message"
                enterKeyHint="send"
                aria-label="Message"
                placeholder={view.agentEnabled ? "Ask the agent…" : "Model not configured"}
                value={text}
                onChange={(e) => setText(e.target.value)}
              />
              <button
                disabled={!view.agentEnabled || !text.trim() || busy}
                className="primary"
                aria-label="Send"
              >
                <ArrowUp />
              </button>
            </form>
          </AgentPane>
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
