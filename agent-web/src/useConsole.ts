import { useApplication } from "./ApplicationContext";
import type { RecordRef } from "./lib/conversation";
import { useIncidentSelection } from "./LabContext";
import { useCallback, useRef, useState } from "react";
import { v4 } from "uuid";
import { loadPendingTurns } from "./FailedPrompt";
import { forkConversation, renameConversation, type Entry } from "./lib/history";
import { urlThread } from "./lib/routes";
import { useThread } from "./useThread";
import { useWorkspace } from "./useWorkspace";
import type { Action } from "./lib/console";

const threadStorageKey = "fieldwork.agent.thread";
const draftIdStorageKey = "fieldwork.agent.draft-id";
const draftTitleStorageKey = "fieldwork.agent.draft-title";
const draftsStorageKey = "fieldwork.agent.drafts";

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

export function useConsole(builder = true) {
  const { view, change, accept, refresh, setError, error, recovered } = useWorkspace();
  const lab = useIncidentSelection(view);
  const appSelection = useApplication(view);
  const app = view?.application;
  const [row, setRow] = useState<{ layout?: string; record?: RecordRef }>();
  const layout = view?.surface?.createSurface.surfaceId;
  const record = layout && row?.layout === layout ? row.record : undefined;
  const focus = { record, select: (next?: RecordRef) => setRow({ layout, record: next }) };
  const [wake, setWake] = useState(false);
  const [savedThread, setSelectedThread] = useState<string | null>(readInitialThread);
  const selectedThread = app?.privateChat ? null : savedThread;
  const [draftThreadId, setDraftThreadId] = useState<string | null>(readInitialDraftId);
  const [draftTitle, setDraftTitleState] = useState<string>(
    () => readStorage(draftTitleStorageKey) ?? "",
  );
  const [drafts, setDrafts] = useState<Record<string, string>>(readInitialDrafts);
  const [knownTitles, setKnownTitles] = useState<Record<string, string>>({});
  const selectedThreadRef = useRef(selectedThread);
  selectedThreadRef.current = selectedThread;

  const setDraftId = useCallback((id: string | null) => {
    setDraftThreadId(id);
    writeStorage(draftIdStorageKey, id);
    if (id === null) {
      setDraftTitleState("");
      writeStorage(draftTitleStorageKey, null);
    }
  }, []);

  const setDraftTitle = useCallback((value: string) => {
    const clean = value.replace(/\s+/g, " ").trim().slice(0, 100);
    setDraftTitleState(clean);
    writeStorage(draftTitleStorageKey, clean || null);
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
    builder,
    record,
    application: app
      ? { key: app.key, role: app.role, selected: appSelection.selected }
      : undefined,
    incident: view?.desk && !app ? lab.selection : undefined,
    draftTitle,
    onDraftCommitted: handleDraftCommitted,
  });

  const draftKey = app?.privateChat && view ? view.ongoingId : (selectedThread ?? "ongoing");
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
        { revision: next.revision, explain: true },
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

  async function branchActiveThread(purpose: string): Promise<Entry | undefined> {
    if (!thread.threadId) return undefined;
    setError("");
    const sourceSelection = selectedThreadRef.current;
    try {
      const branched = await forkConversation(
        thread.threadId,
        thread.contentVersion,
        purpose.trim() || undefined,
      );
      if (selectedThreadRef.current !== sourceSelection) return undefined;
      selectThread(branched.id, branched.title);
      return branched;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn’t branch this conversation.");
      await refresh();
      return undefined;
    }
  }

  async function renameThread(id: string, title: string): Promise<boolean> {
    const clean = title.replace(/\s+/g, " ").trim().slice(0, 100);
    if (!clean) return false;
    setError("");
    if (id === draftThreadId) {
      setDraftTitle(clean);
      setKnownTitles((prev) => ({ ...prev, [id]: clean }));
      thread.setTitle(id, clean);
      return true;
    }
    try {
      const updated = await renameConversation(id, clean);
      setKnownTitles((prev) => ({ ...prev, [id]: updated.title }));
      thread.setTitle(id, updated.title);
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn’t rename this conversation.");
      return false;
    }
  }

  async function startNewTopic(): Promise<boolean> {
    const next = await change("new_topic", {});
    if (!next) return false;
    thread.preserveTopic(next.ongoingId);
    return true;
  }

  // Expose an unfinished per-tab draft in the directory whenever it holds a title, text, or failed prompts.
  let draftEntry: DraftEntry | null = null;
  if (draftThreadId) {
    const draftText = (drafts[draftThreadId] ?? "").trim();
    const draftFailure = thread.allFailures.find((f) => f.thread === draftThreadId);
    const draftPending = loadPendingTurns().find((p) => p.thread === draftThreadId);
    if (draftTitle || draftText || draftFailure || draftPending) {
      const sample = draftText || draftFailure?.text || draftPending?.text || "";
      const firstLine = sample.split("\n")[0]?.trim() ?? "";
      draftEntry = {
        id: draftThreadId,
        title: draftTitle || firstLine.slice(0, 80) || "New conversation",
        subtitle: draftFailure || draftPending ? "Draft · Interrupted" : "Draft · Unsent",
      };
    }
  }

  const displayTitle = thread.title ?? (selectedThread ? knownTitles[selectedThread] : undefined);

  return {
    focus,
    appSelection,
    lab: { ...lab, recovered },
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
    branchActiveThread,
    renameThread,
    startNewTopic,
    wake,
    setWake,
    refresh,
  };
}
