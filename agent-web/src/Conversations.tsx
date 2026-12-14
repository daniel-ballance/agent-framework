import { useEffect, useId, useRef, useState } from "react";
import { listConversations, type Entry } from "./lib/history";
import { isOngoing } from "./lib/routes";
import type { DraftEntry } from "./useConsole";
import "./styles/history.css";

const stamp = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

function originText(entry: Entry) {
  if (!entry.source) return null;
  const from = entry.source_label || (isOngoing(entry.source) ? "Ongoing" : "Conversation");
  const base = `Branched from ${from}`;
  return entry.origin_location ? `${base} · ${entry.origin_location}` : base;
}

export function Conversations({
  activeThreadId,
  ongoing,
  readOnly = false,
  current,
  draftEntry = null,
  openConversation,
  startConversation,
  renameConversation,
  busy,
  hidden = false,
}: {
  activeThreadId: string | null;
  ongoing?: string;
  readOnly?: boolean;
  current?: string;
  draftEntry?: DraftEntry | null;
  openConversation: (entry: Pick<Entry, "id" | "title">) => void;
  startConversation: () => void | Promise<void>;
  renameConversation?: (id: string, title: string) => Promise<boolean>;
  busy: boolean;
  hidden?: boolean;
}) {
  const renameInputId = useId();
  const [entries, setEntries] = useState<Entry[]>();
  const [failed, setFailed] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [saving, setSaving] = useState(false);
  const editInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!editingId) return;
    editInputRef.current?.focus();
    editInputRef.current?.select();
  }, [editingId]);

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

  const hasItems =
    Boolean(ongoing) || Boolean(draftEntry) || (entries !== undefined && entries.length > 0);
  const ongoingTitle = current || "Main chat";
  const ongoingSubtitle = !activeThreadId ? "Current chat" : current ? "Main chat" : null;

  return (
    <main className="history" hidden={hidden}>
      <h1 id="content" tabIndex={-1}>
        Conversations
      </h1>
      {failed ? (
        <p role="status">Couldn’t load conversations. Retrying…</p>
      ) : !entries && !draftEntry ? (
        <p role="status">Loading conversations…</p>
      ) : !hasItems ? (
        <section className="history-empty">
          <h2>No conversations yet</h2>
          <p>Start a conversation below or branch off from Ongoing in the Agent drawer.</p>
        </section>
      ) : (
        <ul aria-label="Conversations">
          {ongoing && (
            <li>
              <button
                type="button"
                className="entry-open"
                disabled={busy}
                aria-current={activeThreadId === null ? "true" : undefined}
                onClick={() => openConversation({ id: ongoing, title: "Main chat" })}
              >
                <span>
                  {ongoingTitle}
                  {ongoingSubtitle && <small>{ongoingSubtitle}</small>}
                </span>
              </button>
            </li>
          )}
          {draftEntry && (
            <li key={draftEntry.id} className="draft-entry">
              <button
                type="button"
                className="entry-open"
                disabled={busy}
                aria-current={activeThreadId === draftEntry.id ? "true" : undefined}
                onClick={() => openConversation({ id: draftEntry.id, title: draftEntry.title })}
              >
                <span>
                  {draftEntry.title} <small>{draftEntry.subtitle}</small>
                </span>{" "}
                <span className="entry-scope">This tab</span>
              </button>
            </li>
          )}
          {(entries ?? []).map((entry) => {
            const origin = originText(entry);
            const isEditing = editingId === entry.id;
            return (
              <li key={entry.id} className={isEditing ? "editing-entry" : undefined}>
                {isEditing ? (
                  <form
                    className="entry-rename-form"
                    onSubmit={async (e) => {
                      e.preventDefault();
                      const clean = editTitle.trim();
                      if (saving || !clean || !renameConversation) return;
                      setSaving(true);
                      const ok = await renameConversation(entry.id, clean);
                      setSaving(false);
                      if (ok) {
                        setEntries((prev) =>
                          prev?.map((item) =>
                            item.id === entry.id ? { ...item, title: clean } : item,
                          ),
                        );
                        setEditingId(null);
                      }
                    }}
                  >
                    <label htmlFor={renameInputId} className="sr-only">
                      Rename conversation
                    </label>
                    <input
                      id={renameInputId}
                      ref={editInputRef}
                      type="text"
                      name="title"
                      required
                      maxLength={100}
                      enterKeyHint="done"
                      disabled={saving}
                      value={editTitle}
                      onChange={(e) => setEditTitle(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Escape") {
                          e.preventDefault();
                          e.stopPropagation();
                          setEditingId(null);
                        }
                      }}
                    />
                    <footer className="panel-actions">
                      <button
                        type="submit"
                        aria-label="Save title"
                        disabled={saving || !editTitle.trim()}
                      >
                        Save
                      </button>
                      <button
                        type="button"
                        aria-label="Cancel rename"
                        disabled={saving}
                        onClick={() => setEditingId(null)}
                      >
                        Cancel
                      </button>
                    </footer>
                  </form>
                ) : (
                  <div className="entry-row">
                    <button
                      type="button"
                      className="entry-open"
                      disabled={busy}
                      aria-current={activeThreadId === entry.id ? "true" : undefined}
                      onClick={() => openConversation(entry)}
                    >
                      <span>
                        {entry.title} {origin && <small>{origin}</small>}
                      </span>{" "}
                      <time dateTime={entry.updated}>{stamp.format(new Date(entry.updated))}</time>
                    </button>
                    {renameConversation && (
                      <button
                        type="button"
                        className="entry-rename-btn"
                        disabled={busy}
                        aria-label={`Rename ${entry.title}`}
                        onClick={() => {
                          setEditingId(entry.id);
                          setEditTitle(entry.title);
                        }}
                      >
                        Rename
                      </button>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {!readOnly && (
        <footer className="toolbar-actions panel-actions">
          <button type="button" disabled={busy} onClick={() => void startConversation()}>
            New conversation
          </button>
        </footer>
      )}
    </main>
  );
}
