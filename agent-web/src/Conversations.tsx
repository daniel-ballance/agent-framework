import { useEffect, useId, useRef, useState } from "react";
import {
  Check,
  ChevronRight,
  GitBranch,
  MessageSquare,
  MessagesSquare,
  Pencil,
  PenLine,
  Plus,
  X,
} from "lucide-react";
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

  return (
    <main className="history" hidden={hidden}>
      <div className="toolbar">
        <h1 id="content" tabIndex={-1}>
          Conversations
        </h1>
        {!readOnly && (
          <button
            type="button"
            className="primary"
            disabled={busy}
            onClick={() => void startConversation()}
          >
            <Plus aria-hidden="true" />
            New conversation
          </button>
        )}
      </div>
      {failed ? (
        <p role="status">Couldn’t load conversations. Retrying…</p>
      ) : !entries && !draftEntry ? (
        <p role="status">Loading conversations…</p>
      ) : !hasItems ? (
        <section className="history-empty">
          <MessagesSquare aria-hidden="true" />
          <h2>No conversations yet</h2>
          <p>Start a conversation here or branch off from Ongoing in the Agent drawer.</p>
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
                <MessageSquare />
                <span>
                  {current?.slice(0, 80) || "Main chat"}
                  <small>{activeThreadId ? "Main chat" : "Current chat"}</small>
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
                <PenLine aria-hidden="true" />
                <span>
                  {draftEntry.title} <small>{draftEntry.subtitle}</small>
                </span>{" "}
                <span className="draft-badge">This tab</span>
                <ChevronRight aria-hidden="true" />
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
                    <button
                      type="submit"
                      className="primary"
                      aria-label="Save title"
                      disabled={saving || !editTitle.trim()}
                    >
                      <Check aria-hidden="true" />
                      Save
                    </button>
                    <button
                      type="button"
                      aria-label="Cancel rename"
                      disabled={saving}
                      onClick={() => setEditingId(null)}
                    >
                      <X aria-hidden="true" />
                    </button>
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
                      {entry.source ? (
                        <GitBranch aria-hidden="true" />
                      ) : (
                        <MessageSquare aria-hidden="true" />
                      )}
                      <span>
                        {entry.title} {origin && <small>{origin}</small>}
                      </span>{" "}
                      <time dateTime={entry.updated}>{stamp.format(new Date(entry.updated))}</time>
                      <ChevronRight aria-hidden="true" />
                    </button>
                    {renameConversation && (
                      <button
                        type="button"
                        className="entry-rename-btn"
                        disabled={busy}
                        aria-label={`Rename ${entry.title}`}
                        title="Rename conversation"
                        onClick={() => {
                          setEditingId(entry.id);
                          setEditTitle(entry.title);
                        }}
                      >
                        <Pencil aria-hidden="true" />
                      </button>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </main>
  );
}
