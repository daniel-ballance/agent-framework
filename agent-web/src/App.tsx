import { useRef, useState } from "react";
import {
  ArrowUp,
  Bot,
  Boxes,
  Copy,
  Download,
  LayoutDashboard,
  LockKeyhole,
  Maximize2,
  Minimize2,
  PanelRight,
  Pencil,
  Plus,
  RefreshCw,
  Upload,
  X,
} from "lucide-react";
import { Editor } from "./Editor";
import { exportGroup, importGroup } from "./lib/files";
import { Surface } from "./Surface";
import { useConsole } from "./useConsole";
import type { Group } from "./lib/console";

type Draft = { initial: Group; replace: string | null; revision: number };

export function App() {
  const { view, act, error, setError, lines, send, running, wake, setWake, refresh } = useConsole();
  const [panel, setPanel] = useState<"hide" | "show" | "wide">(() =>
    window.innerWidth <= 1040 ? "hide" : "show",
  );
  const [draft, setDraft] = useState<Draft>();
  const [text, setText] = useState("");
  const file = useRef<HTMLInputElement>(null);
  if (!view)
    return (
      <main>
        {error || "Loading console…"}{" "}
        {error && <button onClick={() => void refresh()}>Retry</button>}
      </main>
    );
  const { group, locked, revision } = view;
  const AgentPane = group ? "aside" : "main";
  const AgentHeading = group ? "h2" : "h1";
  function edit(initial: Group, replace: string | null = null) {
    setDraft({ initial, replace, revision });
  }
  function open(title: string | null, page = 0) {
    if (!group || !title) setPanel(window.innerWidth <= 1040 ? "hide" : "show");
    void act("open_page", { title, page });
  }
  return (
    <div className="shell">
      <title>
        {group
          ? `${group.pages[view.page]?.title} · ${group.title} · Fieldwork`
          : "Agent · Fieldwork"}
      </title>
      <header>
        <a href="#content" className="skip">
          Skip to content
        </a>
        <strong>
          <Boxes />
          Fieldwork
        </strong>
        <span>Console</span>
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
        <button
          aria-label="Agent panel"
          aria-expanded={!group || panel !== "hide"}
          onClick={() => setPanel(panel === "hide" ? "show" : "hide")}
          disabled={!group}
        >
          <PanelRight />
          Agent
        </button>
      </header>
      <nav>
        <button
          aria-label="Agent workspace"
          aria-current={!group ? "page" : undefined}
          className={!group ? "active" : ""}
          onClick={() => open(null)}
        >
          <Bot />
          Agent
        </button>
        <h3>Workbenches</h3>
        {view.groups.map((title) => (
          <button
            className={title === group?.title ? "active" : ""}
            key={title}
            aria-current={title === group?.title ? "page" : undefined}
            onClick={() => open(title)}
          >
            <LayoutDashboard />
            {title}
          </button>
        ))}
        <button
          onClick={() =>
            edit({
              title: "New workbench",
              version: 1,
              pages: [
                {
                  title: "Overview",
                  blocks: [{ component: "Summary", text: "", notify: "stage" }],
                },
              ],
            })
          }
        >
          <Plus />
          <span>
            New<span className="desktop"> workbench</span>
          </span>
        </button>
        <button onClick={() => file.current?.click()}>
          <Upload />
          Import
        </button>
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
      </nav>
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
              <div className="line">
                <button
                  onClick={() =>
                    edit(
                      locked ? { ...group, title: group.title + " copy" } : group,
                      locked ? null : group.title,
                    )
                  }
                >
                  {locked ? (
                    <>
                      <Copy />
                      Save a copy
                    </>
                  ) : (
                    <>
                      <Pencil />
                      Edit
                    </>
                  )}
                </button>
                <button onClick={() => exportGroup(group)}>
                  <Download />
                  Export
                </button>
              </div>
            </div>
            <div className="tabs">
              {group.pages.map((page, i) => (
                <button
                  key={i}
                  aria-current={view.page === i ? "page" : undefined}
                  onClick={() => open(group.title, i)}
                >
                  {page.title}
                </button>
              ))}
            </div>
            {view.surface && <Surface message={view.surface} act={act} />}
          </main>
        )}
        {(!group || panel !== "hide") && (
          <AgentPane className={`agent-pane ${!group ? "solo" : panel}`}>
            <AgentHeading
              className="agent-heading"
              id={!group ? "content" : undefined}
              tabIndex={!group ? -1 : undefined}
            >
              <Bot />
              Agent
              {group && (
                <>
                  <button
                    aria-label="Resize agent"
                    onClick={() => setPanel(panel === "show" ? "wide" : "show")}
                  >
                    {panel === "show" ? <Maximize2 /> : <Minimize2 />}
                  </button>
                  <button aria-label="Hide agent" onClick={() => setPanel("hide")}>
                    <X />
                  </button>
                </>
              )}
            </AgentHeading>
            <div className="messages" role="log">
              {!lines.length && (
                <>
                  <h3>{group ? "Ask about this view" : "What would you like to build?"}</h3>
                  <p>
                    {view.agentEnabled
                      ? "Try “Build a workbench with a Linux endpoint table.”"
                      : "Chat is off. You can explore the inventory and build workbenches without a model."}
                  </p>
                </>
              )}
              {lines.map(({ id, role, text }) => (
                <div key={id} className={role}>
                  <b>{role}</b>
                  {text}
                </div>
              ))}
              {running && <small>Working…</small>}
            </div>
            <section className="activity">
              <h3>Recent activity</h3>
              {view.recent.length ? (
                view.recent.slice(-3).map((action, i) => <p key={i}>{action}</p>)
              ) : (
                <p>Inventory opened</p>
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
            </section>
            <form
              className="composer"
              onSubmit={(e) => {
                e.preventDefault();
                void send(text);
                setText("");
              }}
            >
              <input
                disabled={!view.agentEnabled || running}
                aria-label="Message"
                placeholder={view.agentEnabled ? "Ask the agent…" : "Model not configured"}
                value={text}
                onChange={(e) => setText(e.target.value)}
              />
              <button
                disabled={!view.agentEnabled || !text.trim() || running}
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
          initial={draft.initial}
          close={() => setDraft(undefined)}
          save={(g) =>
            act("save_group", { group: g, replace: draft.replace, revision: draft.revision })
          }
        />
      )}
    </div>
  );
}
