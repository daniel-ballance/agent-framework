import { useContext, useState } from "react";
import { History, Plus, Copy } from "lucide-react";
import { LabContext, filterSummary } from "./LabContext";
import { listConversations, type Entry } from "./lib/history";
import type { ThreadState } from "./useThread";
import type { View } from "./lib/console";

export function ChatTools({
  thread,
  busy,
  start,
  open,
  copy,
}: {
  thread: ThreadState;
  busy: boolean;
  start: () => void;
  open: (id: string | null, title: string) => void;
  copy: () => void;
}) {
  const [show, setShow] = useState(false);
  const [entries, setEntries] = useState<Entry[]>();
  const [failed, setFailed] = useState(false);
  function toggle() {
    setShow(!show);
    if (!show) {
      setFailed(false);
      void listConversations().then(setEntries, () => setFailed(true));
    }
  }
  const current = thread.isOngoing
    ? thread.lines.find((l) => l.role === "You")?.text || "Main chat"
    : thread.title;
  return (
    <div className="chat-tools">
      <div className="thread-controls">
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            setShow(false);
            start();
          }}
        >
          <Plus />
          New chat
        </button>
        <button type="button" disabled={busy} aria-expanded={show} onClick={toggle}>
          <History />
          History
        </button>
        {thread.lines.length > 0 && (
          <details>
            <summary>More</summary>
            <button
              type="button"
              disabled={busy}
              onClick={(e) => {
                e.currentTarget.closest("details")?.removeAttribute("open");
                copy();
              }}
            >
              <Copy />
              Make a copy
            </button>
          </details>
        )}
      </div>
      {show && (
        <div className="recent-chats">
          <strong>Current chat</strong>
          <p>{current}</p>
          {failed && <p role="status">Couldn’t load history. Close and reopen it to try again.</p>}
          {!thread.isOngoing && (
            <button
              disabled={busy}
              type="button"
              onClick={() => {
                open(null, "Main chat");
                setShow(false);
              }}
            >
              Main chat
            </button>
          )}
          {entries
            ?.filter((e) => e.id !== thread.threadId)
            .map((e) => (
              <button
                disabled={busy}
                type="button"
                key={e.id}
                onClick={() => {
                  open(e.id, e.title);
                  setShow(false);
                }}
              >
                {e.title}
              </button>
            ))}
        </div>
      )}
    </div>
  );
}

export function ChatContext({
  view,
  send,
  busy,
}: {
  view: View;
  send: (text: string) => Promise<void>;
  busy: boolean;
}) {
  const lab = useContext(LabContext);
  const [choosing, setChoosing] = useState(false);
  if (!lab || !view.desk) return null;
  const row = view.desk.rows.find((r) => r.id === lab.selection.selected);
  const suggestions = row
    ? [
        "How urgent is this?",
        "Draft a handover",
        ...(view.level.number > 1 && row.owner !== "Jo" ? ["Give this to Jo."] : []),
      ]
    : ["Which urgent incidents have no owner?", "Show all incidents"];
  return (
    <div className="chat-context">
      <div className="lab-actions">
        <b>{row ? "Asking about " + row.id + " · " + row.title : "Incident queue"}</b>
        <button type="button" aria-expanded={choosing} onClick={() => setChoosing(!choosing)}>
          {row ? "Change" : "Choose incident"}
        </button>
        {row && (
          <button
            type="button"
            onClick={() => {
              lab.update({ selected: null });
              setChoosing(false);
            }}
          >
            Clear
          </button>
        )}
      </div>
      {choosing && (
        <div className="recent-chats">
          {view.desk.rows.map((r) => (
            <button
              key={r.id}
              type="button"
              onClick={() => {
                lab.update({ selected: r.id });
                setChoosing(false);
              }}
            >
              {r.id} · {r.title}
            </button>
          ))}
        </div>
      )}
      <small>
        {filterSummary(lab.selection.query)} ·{" "}
        {view.level.number > 1 ? "You approve all changes." : "Read only."}
      </small>
      <div className="lab-actions">
        {suggestions.map((text) => (
          <button type="button" key={text} disabled={busy} onClick={() => void send(text)}>
            {text}
          </button>
        ))}
      </div>
    </div>
  );
}
