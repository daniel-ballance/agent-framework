import { useEffect, useRef, useState } from "react";
import { RotateCcw, Pencil, X } from "lucide-react";
import { z } from "zod";

const failures = z.array(
  z.object({ id: z.string(), thread: z.string(), text: z.string(), reason: z.string() }),
);
export type Failure = z.infer<typeof failures>[number];
const key = "fieldwork.failed-prompts";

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
  disabled,
  retry,
  dismiss,
}: {
  item: Failure;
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
      <small>Check recent activity before retrying. Changes may already have been applied.</small>
      <footer>
        <button disabled={disabled || !text.trim()} onClick={() => retry(text, item.id)}>
          <RotateCcw />
          {editing ? "Send edit" : "Retry"}
        </button>
        <button
          disabled={disabled}
          onClick={() => {
            setText(item.text);
            setEditing(!editing);
          }}
        >
          <Pencil />
          {editing ? "Cancel" : "Edit"}
        </button>
        <button
          aria-label="Dismiss failed message"
          disabled={disabled}
          onClick={() => dismiss(item.id)}
        >
          <X />
        </button>
      </footer>
    </section>
  );
}
