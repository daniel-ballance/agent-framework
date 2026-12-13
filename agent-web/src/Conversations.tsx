import { useEffect, useState } from "react";
import { ChevronRight, GitFork, MessageSquare, MessagesSquare, PenLine, Plus } from "lucide-react";
import { listConversations, type Entry } from "./lib/history";
import type { DraftEntry } from "./useConsole";
import "./styles/history.css";

const stamp = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

function sourceLabel(source: string) {
  return source === "ongoing" || source.startsWith("ongoing-") || source.startsWith("console")
    ? "Forked from Ongoing"
    : "Forked";
}

export function Conversations({
  activeThreadId,
  draftEntry = null,
  openConversation,
  startConversation,
  busy,
  hidden = false,
}: {
  activeThreadId: string | null;
  draftEntry?: DraftEntry | null;
  openConversation: (entry: Pick<Entry, "id" | "title">) => void;
  startConversation: () => void | Promise<void>;
  busy: boolean;
  hidden?: boolean;
}) {
  const [entries, setEntries] = useState<Entry[]>();
  const [failed, setFailed] = useState(false);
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

  const hasItems = Boolean(draftEntry) || (entries !== undefined && entries.length > 0);

  return (
    <main className="history" hidden={hidden}>
      <div className="toolbar">
        <h1 id="content" tabIndex={-1}>
          Conversations
        </h1>
        <button
          type="button"
          className="primary"
          disabled={busy}
          onClick={() => void startConversation()}
        >
          <Plus />
          New conversation
        </button>
      </div>
      {failed ? (
        <p role="status">Couldn’t load conversations. Retrying…</p>
      ) : !entries && !draftEntry ? (
        <p role="status">Loading conversations…</p>
      ) : !hasItems ? (
        <section className="history-empty">
          <MessagesSquare />
          <h2>No conversations yet</h2>
          <p>Start a conversation here or fork one from the Assistant drawer.</p>
        </section>
      ) : (
        <ul aria-label="Conversations">
          {draftEntry && (
            <li key={draftEntry.id} className="draft-entry">
              <button
                type="button"
                disabled={busy}
                aria-current={activeThreadId === draftEntry.id ? "true" : undefined}
                onClick={() => openConversation({ id: draftEntry.id, title: "New conversation" })}
              >
                <PenLine />
                <span>
                  {draftEntry.title} <small>{draftEntry.subtitle}</small>
                </span>{" "}
                <span className="draft-badge">This tab</span>
                <ChevronRight />
              </button>
            </li>
          )}
          {(entries ?? []).map((entry) => (
            <li key={entry.id}>
              <button
                type="button"
                disabled={busy}
                aria-current={activeThreadId === entry.id ? "true" : undefined}
                onClick={() => openConversation(entry)}
              >
                {entry.source ? <GitFork /> : <MessageSquare />}
                <span>
                  {entry.title} {entry.source && <small>{sourceLabel(entry.source)}</small>}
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
