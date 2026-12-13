import { useEffect, useState } from "react";
import {
  ChevronRight,
  GitFork,
  MessageSquare,
  PanelRight,
  Plus,
  MessagesSquare,
} from "lucide-react";
import { listConversations, type Entry } from "./lib/history";
import type { Action } from "./lib/console";
import "./styles/history.css";

const stamp = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

export function Conversations({
  act,
  showPanel,
  busy,
  mode,
  selectMode,
}: {
  mode: Entry["mode"];
  selectMode: (tab: Entry["mode"]) => void;
  act: Action;
  showPanel: () => void;
  busy: boolean;
}) {
  const [entries, setEntries] = useState<Entry[]>();
  const [failed, setFailed] = useState(false);
  const [opening, setOpening] = useState(false);
  useEffect(() => {
    let disposed = false;
    let timer: number;
    async function update() {
      try {
        const next = await listConversations();
        if (!disposed) {
          setEntries(next);
          setFailed(false);
        }
      } catch {
        if (!disposed) setFailed(true);
      }
      if (!disposed) timer = window.setTimeout(update, 5000);
    }
    void update();
    return () => {
      disposed = true;
      window.clearTimeout(timer);
    };
  }, []);
  async function open(entry?: Entry) {
    setOpening(true);
    const success = await act("open_conversation", { thread_id: entry?.id });
    if (success && entry?.mode === "Console") showPanel();
    setOpening(false);
  }
  const selected = entries?.filter((entry) => entry.mode === mode);
  return (
    <main className="history">
      <div className="toolbar">
        <h1 id="content" tabIndex={-1}>
          Conversations
        </h1>
        <button className="primary" disabled={busy || opening} onClick={() => void open()}>
          <Plus />
          New chat
        </button>
      </div>
      <div className="tabs">
        {(["Chat", "Console"] as const).map((tab) => (
          <button key={tab} aria-pressed={mode === tab} onClick={() => selectMode(tab)}>
            {tab === "Chat" ? <MessageSquare /> : <PanelRight />}
            {tab} {entries && <span>{entries.filter((entry) => entry.mode === tab).length}</span>}
          </button>
        ))}
      </div>
      {failed ? (
        <p role="status">Couldn’t load conversations. Retrying…</p>
      ) : !selected ? (
        <p role="status">Loading conversations…</p>
      ) : selected.length === 0 ? (
        <section className="history-empty">
          <MessagesSquare />
          <h2>{mode === "Chat" ? "No chats yet" : "No Console history yet"}</h2>
          <p>
            {mode === "Chat"
              ? "Start a new chat or fork a conversation from the Console panel."
              : "Send a message from a workbench to start a Console conversation."}
          </p>
        </section>
      ) : (
        <ul aria-label={mode + " conversations"}>
          {selected.map((entry) => (
            <li key={entry.id}>
              <button disabled={busy || opening} onClick={() => void open(entry)}>
                {entry.source ? <GitFork /> : mode === "Chat" ? <MessageSquare /> : <PanelRight />}
                <span>
                  {entry.title} {entry.source && <small>Forked from Console</small>}
                </span>{" "}
                <time dateTime={entry.updated}>{stamp.format(new Date(entry.updated))}</time>
                <ChevronRight />
              </button>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
