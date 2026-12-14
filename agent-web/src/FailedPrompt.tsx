import { useEffect, useRef, useState } from "react";
import { z } from "zod";

const failures = z.array(
  z.object({
    id: z.string(),
    thread: z.string(),
    text: z.string(),
    reason: z.string(),
    automatic: z.boolean().optional(),
  }),
);
export type Failure = z.infer<typeof failures>[number];
const key = "fieldwork.failed-prompts";

const pendingTurnsSchema = z.array(
  z.object({
    id: z.string(),
    thread: z.string(),
    text: z.string(),
    automatic: z.boolean().optional(),
    priorCount: z.number().int().nonnegative(),
  }),
);
export type PendingTurn = z.infer<typeof pendingTurnsSchema>[number];
const pendingKey = "fieldwork.pending-turns";

export function loadPendingTurns(): PendingTurn[] {
  try {
    return pendingTurnsSchema.parse(JSON.parse(sessionStorage.getItem(pendingKey) ?? "[]"));
  } catch {
    return [];
  }
}

function writePendingTurns(items: PendingTurn[]) {
  try {
    if (items.length) sessionStorage.setItem(pendingKey, JSON.stringify(items));
    else sessionStorage.removeItem(pendingKey);
  } catch {
    /* Ignore storage errors in private mode. */
  }
}

export function savePendingTurn(turn: PendingTurn) {
  writePendingTurns([...loadPendingTurns().filter((item) => item.id !== turn.id), turn]);
}

export function clearPendingTurn(id: string) {
  writePendingTurns(loadPendingTurns().filter((item) => item.id !== id));
}

export function useFailures() {
  const [items, setItems] = useState<Failure[]>(() => {
    try {
      return failures.parse(JSON.parse(sessionStorage.getItem(key) ?? "[]"));
    } catch {
      return [];
    }
  });
  useEffect(() => {
    try {
      if (items.length) sessionStorage.setItem(key, JSON.stringify(items));
      else sessionStorage.removeItem(key);
    } catch {
      /* In private mode the in-memory copy still survives history sync. */
    }
  }, [items]);
  return {
    items,
    remember(item: Failure) {
      setItems((old) => [...old.filter((f) => f.id !== item.id), item]);
    },
    dismiss(id: string) {
      setItems((old) => old.filter((f) => f.id !== id));
    },
  };
}

export function FailedPrompt({
  item,
  readOnly,
  disabled,
  retry,
  dismiss,
}: {
  item: Failure;
  readOnly?: boolean;
  disabled: boolean;
  retry: (text: string, id: string) => void;
  dismiss: (id: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(item.text);
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (editing) field.current?.focus();
  }, [editing]);
  if (item.automatic)
    return (
      <section className="failed-prompt">
        <p role="status">
          The automatic explanation was interrupted. Your action has its own result.
        </p>
        <footer className="panel-actions">
          <button type="button" onClick={() => dismiss(item.id)}>
            Dismiss
          </button>
        </footer>
      </section>
    );
  return (
    <section className="failed-prompt">
      <div role="status">{item.reason}</div>
      {editing ? (
        <textarea
          ref={field}
          aria-label="Edit failed message"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
      ) : (
        <p>{item.text}</p>
      )}
      <small>
        {readOnly
          ? "Only changes you approve can be saved. Check your selection before asking again."
          : "Check recent activity before retrying. Changes may already have been applied."}
      </small>
      <footer className="panel-actions">
        <button
          type="button"
          disabled={disabled || !text.trim()}
          onClick={() => retry(text, item.id)}
        >
          {editing ? "Send edit" : "Retry"}
        </button>
        <button
          type="button"
          disabled={disabled}
          onClick={() => {
            setText(item.text);
            setEditing(!editing);
          }}
        >
          {editing ? "Cancel" : "Edit"}
        </button>
        <button
          type="button"
          aria-label="Dismiss failed message"
          disabled={disabled}
          onClick={() => dismiss(item.id)}
        >
          Dismiss
        </button>
      </footer>
    </section>
  );
}
