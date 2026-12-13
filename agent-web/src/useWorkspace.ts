import { useCallback, useEffect, useRef, useState } from "react";
import { call, type Action, type View } from "./lib/console";
import { directoryMode, restoreDestination, viewUrl, type DirectoryMode } from "./lib/routes";

const describe = (error: unknown) =>
  error instanceof Error ? error.message : "Something went wrong.";

export function useWorkspace() {
  const [view, setView] = useState<View>();
  const [mode, setMode] = useState(directoryMode);
  const [error, setError] = useState("");
  const [offline, setOffline] = useState(false);
  const latest = useRef<View | undefined>(undefined);
  const restoring = useRef(true);
  const retry = useRef<(() => Promise<void>) | undefined>(undefined);
  const writing = useRef<Promise<View> | undefined>(undefined);
  const accept = useCallback((next: View, push = false) => {
    if (restoring.current || writing.current) return;
    const prev = latest.current;
    if (prev && prev.revision > next.revision) return;
    const tab = directoryMode();
    const url = viewUrl(next, tab);
    const state = next.pageContext ? { pageContext: next.pageContext } : null;
    if (push && location.search !== url) history.pushState(state, "", url);
    else if (location.search !== url || prev?.revision !== next.revision)
      history.replaceState(state, "", url);
    setMode(tab);
    if (
      prev &&
      prev.revision === next.revision &&
      prev.agentEnabled === next.agentEnabled &&
      prev.agentLabel === next.agentLabel
    )
      return;
    latest.current = next;
    setView(next);
  }, []);

  const refresh = useCallback(async () => {
    if (restoring.current) return retry.current?.();
    if (writing.current) return;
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
    let syncing = false;
    let traversal = 0;

    // Coalesce rapid Back/Forward presses. Each MCP navigation needs the revision
    // after the preceding navigation, even if its result is no longer displayed.
    async function restore() {
      traversal++;
      restoring.current = true;
      if (syncing) return;
      syncing = true;
      while (!disposed) {
        const ticket = traversal;
        const search = location.search;
        const context = history.state?.pageContext;
        try {
          await writing.current?.catch(() => undefined);
          if (disposed || ticket !== traversal) continue;
          const current = await call();
          if (disposed || ticket !== traversal) continue;
          let next = current;
          let issue = "";
          try {
            next = await restoreDestination(search, current, context);
          } catch (e) {
            issue = describe(e);
            next = await call();
          }
          if (disposed || ticket !== traversal) continue;
          restoring.current = false;
          accept(next);
          setError(issue);
          setOffline(false);
        } catch {
          if (disposed || ticket !== traversal) continue;
          setOffline(true);
        }
        break;
      }
      syncing = false;
    }
    async function sync() {
      if (!syncing && (restoring.current || !document.hidden)) await refresh();
      if (!disposed) timer = window.setTimeout(sync, 3000);
    }
    retry.current = restore;
    void sync();
    window.addEventListener("popstate", restore);
    window.addEventListener("focus", refresh);
    return () => {
      retry.current = undefined;
      disposed = true;
      window.clearTimeout(timer);
      window.removeEventListener("popstate", restore);
      window.removeEventListener("focus", refresh);
    };
  }, [accept, refresh]);

  async function change(name: Parameters<Action>[0], args: Record<string, unknown>) {
    if (!view || restoring.current || writing.current) return;
    setError("");
    try {
      writing.current = call(name, { revision: view.revision, ...args });
      const next = await writing.current;
      writing.current = undefined;
      // A rename replaces the current page's old address.
      accept(next, name !== "archive_group" && !(name === "save_group" && args.replace));
      return next;
    } catch (e) {
      writing.current = undefined;
      setError(describe(e));
      await refresh();
    }
  }
  function selectMode(tab: DirectoryMode) {
    if (!view || view.threadId || restoring.current || mode === tab) return;
    history.pushState(null, "", viewUrl(view, tab));
    setMode(tab);
  }
  return {
    view,
    mode,
    selectMode,
    change,
    accept,
    refresh,
    setError,
    error: error || (offline ? "Reconnecting to the console…" : ""),
  };
}
