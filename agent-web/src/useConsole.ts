import { useCallback, useRef, useState } from "react";
import { v4 } from "uuid";
import { loadPendingTurns } from "./FailedPrompt";
import { forkConversation, type Entry } from "./lib/history";
import { urlThread } from "./lib/routes";
import { useThread } from "./useThread";
import { useWorkspace } from "./useWorkspace";
import type { Action } from "./lib/console";

const threadStorageKey = "fieldwork.assistant.thread";
const draftIdStorageKey = "fieldwork.assistant.draft-id";
const draftsStorageKey = "fieldwork.assistant.drafts";

function readStorage(key: string): string | null {
  try {
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string | null) {
  try {
    if (value === null) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, value);
  } catch {
    /* Ignore storage errors in private mode. */
  }
}

function readInitialThread(): string | null {
  const fromUrl = urlThread(location.search);
  if (fromUrl) {
    writeStorage(threadStorageKey, fromUrl);
    return fromUrl;
  }
  const stored = readStorage(threadStorageKey);
  return stored && stored.startsWith("chat-") ? stored : null;
}

function readInitialDraftId(): string | null {
  const stored = readStorage(draftIdStorageKey);
  return stored && stored.startsWith("chat-") ? stored : null;
}

function readInitialDrafts(): Record<string, string> {
  try {
    const raw = readStorage(draftsStorageKey);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const result: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === "string") result[k] = v;
    }
    return result;
  } catch {
    return {};
  }
}

export type DraftEntry = {
  id: string;
  title: string;
  subtitle: string;
};

export function useConsole() {
  const { view, change, accept, refresh, setError, error } = useWorkspace();
  const [wake, setWake] = useState(false);
  const [selectedThread, setSelectedThread] = useState<string | null>(readInitialThread);
  const [draftThreadId, setDraftThreadId] = useState<string | null>(readInitialDraftId);
  const [drafts, setDrafts] = useState<Record<string, string>>(readInitialDrafts);
  const [knownTitles, setKnownTitles] = useState<Record<string, string>>({});
  const selectedThreadRef = useRef(selectedThread);
  selectedThreadRef.current = selectedThread;

  const setDraftId = useCallback((id: string | null) => {
    setDraftThreadId(id);
    writeStorage(draftIdStorageKey, id);
  }, []);

  const selectThread = useCallback((id: string | null, titleHint?: string) => {
    if (id && titleHint) {
      setKnownTitles((prev) => (prev[id] === titleHint ? prev : { ...prev, [id]: titleHint }));
    }
    setSelectedThread(id);
    writeStorage(threadStorageKey, id);
  }, []);

  const fallbackToOngoing = useCallback(() => selectThread(null), [selectThread]);

  const handleDraftCommitted = useCallback(
    (id: string) => {
      if (draftThreadId === id) setDraftId(null);
    },
    [draftThreadId, setDraftId],
  );

  const isDraft = selectedThread !== null && selectedThread === draftThreadId;
  const thread = useThread(view, selectedThread, fallbackToOngoing, accept, refresh, setError, {
    isDraft,
    onDraftCommitted: handleDraftCommitted,
  });

  const draftKey = selectedThread ?? "ongoing";
  const text = drafts[draftKey] ?? "";
  const setText = useCallback(
    (value: string) => {
      setDrafts((prev) => {
        const next = { ...prev };
        if (value) next[draftKey] = value;
        else delete next[draftKey];
        writeStorage(draftsStorageKey, Object.keys(next).length ? JSON.stringify(next) : null);
        return next;
      });
    },
    [draftKey],
  );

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

  function startNewConversation(): string {
    setError("");
    const id = draftThreadId ?? `chat-${v4()}`;
    if (id !== draftThreadId) setDraftId(id);
    selectThread(id, "New conversation");
    return id;
  }

  async function forkActiveThread(): Promise<Entry | undefined> {
    if (!thread.threadId) return undefined;
    setError("");
    const sourceSelection = selectedThreadRef.current;
    try {
      const forked = await forkConversation(thread.threadId, thread.contentVersion);
      if (selectedThreadRef.current !== sourceSelection) return undefined;
      selectThread(forked.id, forked.title);
      return forked;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn’t fork this conversation.");
      await refresh();
      return undefined;
    }
  }

  async function startNewTopic(): Promise<boolean> {
    const next = await change("new_topic", {});
    if (!next) return false;
    thread.preserveTopic(next.ongoingId);
    return true;
  }

  // Expose an unfinished per-tab draft in the directory whenever it holds text or failed prompts.
  let draftEntry: DraftEntry | null = null;
  if (draftThreadId) {
    const draftText = (drafts[draftThreadId] ?? "").trim();
    const draftFailure = thread.allFailures.find((f) => f.thread === draftThreadId);
    const draftPending = loadPendingTurns().find((p) => p.thread === draftThreadId);
    if (draftText || draftFailure || draftPending) {
      const sample = draftText || draftFailure?.text || draftPending?.text || "";
      const firstLine = sample.split("\n")[0]?.trim() ?? "";
      draftEntry = {
        id: draftThreadId,
        title: firstLine.slice(0, 80) || "New conversation",
        subtitle: draftFailure || draftPending ? "Draft · Interrupted" : "Draft · Unsent",
      };
    }
  }

  const displayTitle = thread.title ?? (selectedThread ? knownTitles[selectedThread] : undefined);

  return {
    change,
    view,
    act,
    error,
    setError,
    thread: { ...thread, displayTitle },
    text,
    setText,
    selectedThread,
    selectThread,
    draftEntry,
    startNewConversation,
    forkActiveThread,
    startNewTopic,
    wake,
    setWake,
    refresh,
  };
}
