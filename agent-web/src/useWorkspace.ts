import { useCallback, useEffect, useRef, useState } from "react";
import { call, layoutKey, type Action, type View } from "./lib/console";
import { clearWire } from "./lib/wire";
import { PRODUCT } from "./lib/product";
import { restoreDestination, viewUrl } from "./lib/routes";

const describe = (error: unknown) =>
  error instanceof Error ? error.message : "Something went wrong.";

export function useWorkspace() {
  const [view, setView] = useState<View>();
  const [error, setError] = useState("");
  const [recovered, setRecovered] = useState("");
  const [offline, setOffline] = useState(false);
  const latest = useRef<View | undefined>(undefined);
  const restoring = useRef(true);
  const channel = useRef<BroadcastChannel | null>(null);
  const retry = useRef<(() => Promise<void>) | undefined>(undefined);
  const writing = useRef<Promise<View> | undefined>(undefined);
  const accept = useCallback((next: View, push = false) => {
    if (restoring.current || writing.current) return;
    const prev = latest.current;
    if (prev && prev.revision > next.revision) return;
    const url = viewUrl(next);
    const state = next.pageContext ? { pageContext: next.pageContext } : null;
    if (push && location.search !== url) history.pushState(state, "", url);
    else if (location.search !== url || prev?.revision !== next.revision)
      history.replaceState(state, "", url);
    if (
      prev &&
      prev.revision === next.revision &&
      prev.automationsVersion === next.automationsVersion &&
      prev.agentEnabled === next.agentEnabled &&
      prev.agentLabel === next.agentLabel &&
      prev.level.number === next.level.number &&
      layoutKey(prev.surface) === layoutKey(next.surface) &&
      JSON.stringify(prev.surface?.createSurface.components) ===
        JSON.stringify(next.surface?.createSurface.components) &&
      JSON.stringify(prev.surface?.createSurface.dataModel) ===
        JSON.stringify(next.surface?.createSurface.dataModel)
    )
      return;
    if (prev?.application?.privateChat && prev.ongoingId !== next.ongoingId) clearWire();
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
    // Only send an invalidation. Each window reads its own role-filtered data.
    if (typeof window.BroadcastChannel === "function") {
      channel.current = new window.BroadcastChannel("fieldwork-workspace");
      channel.current.onmessage = ({ data }) => {
        if (Number.isSafeInteger(data) && data > (latest.current?.revision ?? 0)) void refresh();
      };
    }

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
      channel.current?.close();
      channel.current = null;
      window.clearTimeout(timer);
      window.removeEventListener("popstate", restore);
      window.removeEventListener("focus", refresh);
    };
  }, [accept, refresh]);

  async function change(
    name: Parameters<Action>[0],
    args: Record<string, unknown>,
    onError?: (message: string) => void,
  ) {
    const current = latest.current ?? view;
    if (!current || restoring.current || writing.current) return;
    if (!onError) setError("");
    setRecovered("");
    try {
      writing.current = call(name, { revision: current.revision, ...args });
      const next = await writing.current;
      writing.current = undefined;
      // A rename, delete, archive or new topic updates the current entry without adding a Back stop.
      const push =
        name !== "archive_group" &&
        name !== "delete_group" &&
        name !== "new_topic" &&
        !(name === "save_group" && args.replace);
      accept(next, push);
      channel.current?.postMessage(next.revision);
      return next;
    } catch (e) {
      writing.current = undefined;
      // The tool can commit before we lose its reply. Reconcile by operation ID.
      if (name === "decide_incident" || name === "undo_incident") {
        const id =
          name === "undo_incident"
            ? args.operation
            : (args.proposal as { operation?: unknown })?.operation;
        await refresh();
        const result = typeof id === "string" ? latest.current?.desk?.receipts[id] : undefined;
        if (
          result &&
          result.result ===
            (name === "undo_incident" ? "undone" : args.confirm ? "applied" : "cancelled")
        ) {
          setRecovered(result.proposal.operation);
          return latest.current;
        }
        return;
      }
      const message = describe(e);
      if (onError) onError(message);
      else setError(message);
      await refresh();
    }
  }
  return {
    view,
    recovered,
    change,
    accept(next: View) {
      accept(next);
      channel.current?.postMessage(next.revision);
    },
    refresh,
    setError,
    error: error || (offline ? `Reconnecting to ${PRODUCT.name}…` : ""),
  };
}
