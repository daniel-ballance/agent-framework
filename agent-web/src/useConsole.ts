import { useState, useEffect, useCallback, useRef } from "react";
import type { HttpAgent } from "@ag-ui/client";
import { call, type Preview, type Action, type View } from "./lib/console";

import { runTurn, type ChatLine } from "./lib/conversation";
const describe = (error: unknown) =>
  error instanceof Error ? error.message : "Something went wrong.";

export function useConsole() {
  const [view, setView] = useState<View>();
  const [error, setError] = useState("");
  const [offline, setOffline] = useState(false);
  const [running, setRunning] = useState(false);
  const [wake, setWake] = useState(false);
  const [lines, setLines] = useState<ChatLine[]>([]);
  const [changes, setChanges] = useState<Record<string, Preview>>({});
  const conversation = useRef<HttpAgent | null>(null);
  const accept = useCallback((next: View) => {
    setView((prev) =>
      prev &&
      (prev.revision > next.revision ||
        (prev.revision === next.revision &&
          prev.agentEnabled === next.agentEnabled &&
          prev.agentLabel === next.agentLabel))
        ? prev
        : next,
    );
  }, []);
  const refresh = useCallback(async () => {
    try {
      accept(await call());
      setOffline(false);
    } catch {
      setOffline(true);
    }
  }, [accept]);
  useEffect(() => {
    let disposed = false;
    let timer: number;
    async function sync() {
      if (!document.hidden) await refresh();
      if (!disposed) timer = window.setTimeout(sync, 3000);
    }
    void sync();
    window.addEventListener("focus", refresh);
    return () => {
      disposed = true;
      window.clearTimeout(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [refresh]);

  async function send(text: string, revision = view?.revision) {
    if (!text.trim() || !view?.agentEnabled || revision === undefined || running) return;
    setRunning(true);
    setError("");
    try {
      const { HttpAgent } = await import("@ag-ui/client");
      const agent = (conversation.current ??= new HttpAgent({ url: "/ag-ui" }));
      await runTurn(agent, text, revision, { accept, setLines, setError }, changes);
    } catch (e) {
      setError(describe(e));
    } finally {
      await refresh();
      setRunning(false);
    }
  }

  const act: Action = async (name, args, notify) => {
    if (!view) return false;
    setError("");
    try {
      const next = await call(name, { revision: view.revision, ...args });
      accept(next);
      if (notify === "wake" && wake && next.agentEnabled && !running) {
        void send(
          "Review my latest action and briefly explain the result. Leave the view unchanged.",
          next.revision,
        );
      }
      return true;
    } catch (e) {
      setError(describe(e));
      await refresh();
      return false;
    }
  };

  return {
    view,
    act,
    error: error || (offline ? "Reconnecting to the console…" : ""),
    setError,
    changes,
    updatePreview(id: string, preview: Preview) {
      setChanges((previous) => {
        // Preserve the order of the most recently touched cards for the next turn.
        const next = { ...previous };
        delete next[id];
        return { ...next, [id]: preview };
      });
    },
    lines,
    send,
    running,
    wake,
    setWake,
    refresh,
  };
}
