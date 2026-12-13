import { useEffect, useRef, useState } from "react";
import { v4 } from "uuid";
import { useFailures } from "./FailedPrompt";
import { readConversation } from "./lib/history";
import { runTurn, type ChatLine } from "./lib/conversation";
import type { Preview, View } from "./lib/console";

type SendOptions = {
  revision?: number;
  retryId?: string;
  onStart?: () => void;
};

type Session = {
  id: string;
  title: string;
  lines: ChatLine[];
  changes: Record<string, Preview>;
};
export function useThread(
  view: View | undefined,
  accept: (view: View) => void,
  refresh: () => Promise<void>,
  setError: (message: string) => void,
) {
  const id = view?.threadId;
  const [session, setSession] = useState<Session>();
  const [pending, setPending] = useState<SendOptions>();
  const running = !!pending;
  const active = session?.id === id ? session : undefined;
  const turn = useRef(false);
  const failures = useFailures();
  const previewVersion = useRef(0);

  useEffect(() => {
    if (!id || running) return;
    let disposed = false;
    let timer: number;
    let version: string | null = null;
    async function sync(thread: string) {
      try {
        if (!document.hidden) {
          const before = previewVersion.current;
          const result = await readConversation(thread, version);
          if (disposed || turn.current || before !== previewVersion.current) return;
          const { title, lines } = result;
          version = result.version;
          if (lines)
            setSession({
              id: thread,
              title,
              lines,
              changes: result.changes,
            });
        }
      } catch {
        if (!disposed) setError("Couldn’t load conversation history. Retrying…");
      } finally {
        if (!disposed) timer = window.setTimeout(() => void sync(thread), 4000);
      }
    }
    void sync(id);
    return () => {
      disposed = true;
      window.clearTimeout(timer);
    };
  }, [id, running, setError]);

  async function send(text: string, options: SendOptions = {}) {
    const { revision = view?.revision, retryId, onStart } = options;
    if (!text.trim() || !view?.agentEnabled || revision === undefined || !active || turn.current)
      return;
    turn.current = true;
    onStart?.();
    setPending(options);
    setError("");
    try {
      const { HttpAgent } = await import("@ag-ui/client");
      // The adapter owns the durable history. Only send this turn's new input.
      const agent = new HttpAgent({ url: "/ag-ui", threadId: active.id });
      await runTurn(
        agent,
        text,
        revision,
        {
          accept,
          setLines(lines) {
            setSession((prev) =>
              prev?.id === active.id ? { ...prev, lines: [...active.lines, ...lines] } : prev,
            );
          },
        },
        active.changes,
      );
      if (retryId) failures.dismiss(retryId);
    } catch (error) {
      setSession((prev) => (prev?.id === active.id ? active : prev));
      failures.remember({
        id: retryId ?? v4(),
        thread: active.id,
        text,
        reason:
          error instanceof Error && /output retries/i.test(error.message)
            ? "The agent couldn’t finish its answer."
            : "The reply was interrupted.",
      });
    } finally {
      await refresh();
      turn.current = false;
      setPending(undefined);
    }
  }
  return {
    send,
    running,
    failed: failures.items.filter((f) => f.thread === id && f.id !== pending?.retryId),
    retry: (text: string, failedId: string) => send(text, { retryId: failedId }),
    dismiss: failures.dismiss,
    loading: !!id && !active,
    title: active?.title,
    lines: active?.lines ?? [],
    changes: active?.changes ?? {},
    updatePreview(callId: string, preview?: Preview) {
      previewVersion.current++;
      setSession((prev) => {
        if (!prev || prev.id !== id) return prev;
        const next = { ...prev.changes };
        delete next[callId];
        return { ...prev, changes: preview ? { ...next, [callId]: preview } : next };
      });
    },
  };
}
