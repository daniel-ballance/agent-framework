import { useState } from "react";
import { useThread } from "./useThread";
import { useWorkspace } from "./useWorkspace";
import type { Action } from "./lib/console";

export function useConsole() {
  const { view, mode, selectMode, change, accept, refresh, setError, error } = useWorkspace();
  const [wake, setWake] = useState(false);
  const thread = useThread(view, accept, refresh, setError);
  const act: Action = async (name, args, notify) => {
    const next = await change(name, args);
    if (!next) return false;
    if (notify === "wake" && wake && next.agentEnabled && !thread.running) {
      void thread.send(
        "Review my latest action and briefly explain the result. Leave the view unchanged.",
        { revision: next.revision },
      );
    }
    return true;
  };

  return {
    change,
    view,
    mode,
    selectMode,
    act,
    error,
    setError,
    ...thread,
    wake,
    setWake,
    refresh,
  };
}
