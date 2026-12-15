import { tabHeaders } from "./lib/tab";
import {
  runTurn,
  type ChatLine,
  type PendingAnswer,
  type RecordRef,
  type Target,
} from "./lib/conversation";
import type { Selection } from "./lib/incidents";
import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { v4 } from "uuid";
import {
  clearPendingTurn,
  loadPendingTurns,
  savePendingTurn,
  useFailures,
  type Failure,
} from "./FailedPrompt";
import {
  readConversation,
  type BranchMarker,
  type TopicSummary,
  type TurnMeta,
} from "./lib/history";
import type { Preview, View } from "./lib/console";

type SendOptions = {
  revision?: number;
  explain?: boolean;
  retryId?: string;
  onStart?: () => void;
};

type Session = {
  id: string;
  title: string;
  contentVersion: string | null;
  lines: ChatLine[];
  changes: Record<string, Preview>;
  turns: TurnMeta[];
  branches: BranchMarker[];
  source: string | null;
  sourceLabel: string | null;
  originLocation: string | null;
  earlier: TopicSummary[];
};

export type EarlierTopic = {
  id: string;
  title: string;
  updated: string;
  version: string;
  lines: ChatLine[];
  changes: Record<string, Preview>;
  turns: TurnMeta[];
  branches: BranchMarker[];
};

function emptySession(
  id: string,
  title = "New conversation",
  earlier: TopicSummary[] = [],
): Session {
  return {
    id,
    title,
    contentVersion: null,
    lines: [],
    changes: {},
    turns: [],
    branches: [],
    source: null,
    sourceLabel: null,
    originLocation: null,
    earlier,
  };
}

function sessionFromRead(
  id: string,
  result: Awaited<ReturnType<typeof readConversation>>,
): Session {
  return {
    id,
    title: result.title,
    contentVersion: result.contentVersion ?? null,
    lines: result.lines ?? [],
    changes: result.changes,
    turns: result.turns ?? [],
    branches: result.branches ?? [],
    source: result.source ?? null,
    sourceLabel: result.sourceLabel ?? null,
    originLocation: result.originLocation ?? null,
    earlier: result.earlier,
  };
}

function topicFromRead(
  summary: TopicSummary,
  result: Awaited<ReturnType<typeof readConversation>>,
): EarlierTopic {
  return {
    id: summary.id,
    title: result.title || summary.title,
    updated: summary.updated,
    version: result.contentVersion ?? summary.version,
    lines: result.lines ?? [],
    changes: result.changes,
    turns: result.turns ?? [],
    branches: result.branches ?? [],
  };
}

function reconcilePendingTurns(
  thread: string,
  lines: ChatLine[],
  remember: (item: Failure) => void,
) {
  const matching = loadPendingTurns().filter((item) => item.thread === thread);
  if (!matching.length) return;
  const userLines = lines.filter(
    (line): line is { id: string; role: "You"; text: string } => line.role === "You",
  );
  for (const item of matching) {
    clearPendingTurn(item.id);
    const completed =
      userLines.length > item.priorCount &&
      userLines.slice(item.priorCount).some((line) => line.text === item.text);
    if (!completed) {
      remember({
        id: item.id,
        thread: item.thread,
        text: item.text,
        automatic: item.automatic,
        reason: "This request was interrupted before finishing.",
      });
    }
  }
}

export function useThread(
  view: View | undefined,
  selectedThread: string | null,
  onMissingThread: () => void,
  accept: (view: View) => void,
  refresh: () => Promise<void>,
  setError: (message: string) => void,
  options: {
    application?: Target;
    incident?: Selection;
    record?: RecordRef;
    builder?: boolean;
    isDraft?: boolean;
    draftTitle?: string;
    onDraftCommitted?: (id: string) => void;
  } = {},
) {
  const { isDraft = false, draftTitle, onDraftCommitted } = options;
  const isOngoing = selectedThread === null;
  const id = selectedThread ?? view?.ongoingId;
  const [session, setSession] = useState<Session>();
  const [loadedEarlier, setLoadedEarlier] = useState<Record<string, EarlierTopic>>({});
  const [revealedIds, setRevealedIds] = useState<string[]>([]);
  const [loadingEarlier, setLoadingEarlier] = useState(false);
  const [pending, setPending] = useState<SendOptions>();
  const [progress, setProgress] = useState("");
  const [resetSignal, setResetSignal] = useState(0);
  const running = !!pending;
  const active = session?.id === id ? session : undefined;
  const turn = useRef(false);
  const failures = useFailures();
  const previewVersion = useRef(0);
  const onMissingRef = useRef(onMissingThread);
  onMissingRef.current = onMissingThread;
  const onDraftCommittedRef = useRef(onDraftCommitted);
  onDraftCommittedRef.current = onDraftCommitted;
  const rememberFailureRef = useRef(failures.remember);
  rememberFailureRef.current = failures.remember;
  const prevOngoingSessionRef = useRef<Session | undefined>(undefined);

  if (isOngoing && session && session.id === id) {
    prevOngoingSessionRef.current = session;
  }

  // If Ongoing rotates remotely while we had messages loaded, seed loadedEarlier to prevent flicker.
  useEffect(() => {
    if (!isOngoing || !id) return;
    const prev = prevOngoingSessionRef.current;
    if (
      prev &&
      !prev.id.startsWith("ongoing-private-") &&
      !id.startsWith("ongoing-private-") &&
      prev.id !== id &&
      prev.lines.length > 0
    ) {
      setLoadedEarlier((map) =>
        map[prev.id]
          ? map
          : {
              ...map,
              [prev.id]: {
                id: prev.id,
                title: prev.title,
                updated: new Date().toISOString(),
                version: prev.contentVersion ?? "",
                lines: prev.lines,
                changes: prev.changes,
                turns: prev.turns,
                branches: prev.branches,
              },
            },
      );
    }
  }, [id, isOngoing]);

  useEffect(() => {
    if (!id || running) return;
    let disposed = false;

    if (isDraft) {
      const title = draftTitle?.trim() || "New conversation";
      const hasPending = loadPendingTurns().some((item) => item.thread === id);
      if (!hasPending) {
        setSession(emptySession(id, title));
        return;
      }
      // A reload interrupted a first turn on this draft: check whether the server saved it.
      void (async () => {
        try {
          const result = await readConversation(id, null);
          if (disposed || turn.current) return;
          if (result.exists && result.lines && result.lines.length > 0) {
            reconcilePendingTurns(id, result.lines, rememberFailureRef.current);
            setSession(sessionFromRead(id, result));
            onDraftCommittedRef.current?.(id);
            return;
          }
          reconcilePendingTurns(id, [], rememberFailureRef.current);
          setSession(emptySession(id, title));
        } catch {
          if (!disposed) setError("Couldn’t check the interrupted message. Retrying…");
        }
      })();
      return () => {
        disposed = true;
      };
    }

    let timer: number;
    let version: string | null = null;
    async function sync(thread: string) {
      try {
        if (!document.hidden) {
          const before = previewVersion.current;
          const result = await readConversation(thread, version);
          if (disposed || turn.current || before !== previewVersion.current) return;
          if (!result.exists && !isOngoing) {
            onMissingRef.current();
            return;
          }
          version = result.version;
          if (result.lines) {
            reconcilePendingTurns(thread, result.lines, rememberFailureRef.current);
            setSession(sessionFromRead(thread, result));
          } else {
            setSession((prev) =>
              prev?.id === thread
                ? {
                    ...prev,
                    title: result.title,
                    contentVersion: result.contentVersion ?? null,
                    source: result.source ?? prev.source,
                    sourceLabel: result.sourceLabel ?? prev.sourceLabel,
                    originLocation: result.originLocation ?? prev.originLocation,
                    earlier: result.earlier,
                  }
                : prev,
            );
          }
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
  }, [draftTitle, id, isDraft, isOngoing, running, setError]);

  const earlierSummaries = useMemo(
    () => (isOngoing ? (active?.earlier ?? []) : []),
    [active?.earlier, isOngoing],
  );
  const maxRevealedIdx = earlierSummaries.reduce(
    (max, topic, idx) => (revealedIds.includes(topic.id) ? idx : max),
    -1,
  );
  const revealedSummaries = useMemo(
    () => earlierSummaries.slice(0, maxRevealedIdx + 1),
    [earlierSummaries, maxRevealedIdx],
  );
  // A poll may retry a failed read with the same version. A cache write
  // must not cancel sibling requests or immediately retry a failed read.
  const staleTopics = useEffectEvent((topics: TopicSummary[]) =>
    topics.filter((summary) => loadedEarlier[summary.id]?.version !== summary.version),
  );
  useEffect(() => {
    const stale = staleTopics(revealedSummaries);
    if (!stale.length) return;
    let disposed = false;
    const before = previewVersion.current;
    void Promise.all(
      stale.map(async (summary) => {
        try {
          const result = await readConversation(summary.id);
          if (disposed || before !== previewVersion.current) return;
          setLoadedEarlier((prev) => ({ ...prev, [summary.id]: topicFromRead(summary, result) }));
        } catch {
          /* Retry on next active poll when the server is reachable. */
        }
      }),
    );
    return () => {
      disposed = true;
    };
  }, [revealedSummaries]);

  async function send(text: string, sendOptions: SendOptions = {}) {
    const { revision = view?.revision, retryId, onStart } = sendOptions;
    if (!text.trim() || !view?.agentEnabled || revision === undefined || !active || turn.current)
      return;
    const pendingId = retryId ?? v4();
    const priorCount = active.lines.filter((l) => l.role === "You").length;
    turn.current = true;
    savePendingTurn({
      id: pendingId,
      thread: active.id,
      text,
      priorCount,
      automatic: sendOptions.explain,
    });
    onStart?.();
    setPending(sendOptions);
    setProgress("");
    setError("");
    try {
      const { HttpAgent } = await import("@ag-ui/client");
      // The adapter owns the durable history. Only send this turn's new input.
      const agent = new HttpAgent({ url: "/ag-ui", headers: tabHeaders, threadId: active.id });
      const titleForTurn = isDraft ? draftTitle?.trim() || undefined : undefined;
      const handlers = {
        accept,
        setProgress,
        setLines(lines: ChatLine[]) {
          setSession((prev) =>
            prev?.id === active.id ? { ...prev, lines: [...active.lines, ...lines] } : prev,
          );
        },
      };
      if (
        options.application ||
        options.record ||
        options.incident ||
        sendOptions.explain ||
        options.builder === false
      ) {
        await runTurn(agent, text, revision, handlers, active.changes, titleForTurn, {
          builder: options.builder,
          application: options.application,
          incident: options.incident,
          record: options.record,
          explain: sendOptions.explain,
        });
      } else if (titleForTurn) {
        await runTurn(agent, text, revision, handlers, active.changes, titleForTurn);
      } else {
        await runTurn(agent, text, revision, handlers, active.changes);
      }
      clearPendingTurn(pendingId);
      if (retryId) failures.dismiss(retryId);
      if (isDraft) onDraftCommittedRef.current?.(active.id);
    } catch (error) {
      clearPendingTurn(pendingId);
      setSession((prev) => (prev?.id === active.id ? active : prev));
      failures.remember({
        id: pendingId,
        thread: active.id,
        text,
        automatic: sendOptions.explain,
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

  async function answerQuestion(answer: PendingAnswer) {
    const revision = view?.revision;
    if (!view?.agentEnabled || revision === undefined || !active || turn.current) return;
    turn.current = true;
    setPending({});
    setProgress("");
    setError("");
    try {
      const { HttpAgent } = await import("@ag-ui/client");
      const agent = new HttpAgent({ url: "/ag-ui", headers: tabHeaders, threadId: active.id });
      const baseLines = active.lines.filter(
        (line) => !(line.role === "Question" && line.id === answer.callId),
      );
      const handlers = {
        accept,
        setProgress,
        setLines(lines: ChatLine[]) {
          setSession((prev) =>
            prev?.id === active.id ? { ...prev, lines: [...baseLines, ...lines] } : prev,
          );
        },
      };
      await runTurn(agent, "", revision, handlers, active.changes, undefined, {
        builder: options.builder,
        application: options.application,
        incident: options.incident,
        record: options.record,
        answer,
      });
    } catch {
      setSession((prev) => (prev?.id === active.id ? active : prev));
      setError("Couldn’t submit your answer. Try again.");
    } finally {
      await refresh();
      turn.current = false;
      setPending(undefined);
    }
  }

  function preserveTopic(nextOngoingId: string) {
    const previous = active;
    const earlier = previous?.earlier ?? [];
    let nextEarlier = earlier;
    if (previous && previous.lines.length > 0) {
      const updated = new Date().toISOString();
      const firstUser = previous.lines.find((l) => l.role === "You");
      const topicTitle =
        firstUser && firstUser.role === "You"
          ? firstUser.text.trim().slice(0, 100) || "Earlier topic"
          : "Earlier topic";
      const prevVersion = previous.contentVersion ?? "";
      setLoadedEarlier((prev) => ({
        ...prev,
        [previous.id]: {
          id: previous.id,
          title: topicTitle,
          updated,
          version: prevVersion,
          lines: previous.lines,
          changes: previous.changes,
          turns: previous.turns,
          branches: previous.branches,
        },
      }));
      setRevealedIds((prev) => (prev.includes(previous.id) ? prev : [previous.id, ...prev]));
      nextEarlier = [
        { id: previous.id, title: topicTitle, updated, version: prevVersion },
        ...earlier.filter((t) => t.id !== previous.id),
      ];
    }
    setSession(emptySession(nextOngoingId, "Ongoing", nextEarlier));
    setResetSignal((n) => n + 1);
  }

  async function showEarlier() {
    if (!isOngoing || loadingEarlier) return;
    const next = earlierSummaries[maxRevealedIdx + 1];
    if (!next) return;
    const cached = loadedEarlier[next.id];
    if (cached && cached.version === next.version) {
      setRevealedIds((prev) => (prev.includes(next.id) ? prev : [...prev, next.id]));
      return;
    }
    setLoadingEarlier(true);
    try {
      const result = await readConversation(next.id);
      setLoadedEarlier((prev) => ({ ...prev, [next.id]: topicFromRead(next, result) }));
      setRevealedIds((prev) => (prev.includes(next.id) ? prev : [...prev, next.id]));
    } catch {
      setError("Couldn’t load earlier topic. Try again.");
    } finally {
      setLoadingEarlier(false);
    }
  }

  const revealedTopics: EarlierTopic[] = isOngoing
    ? revealedSummaries
        .map((summary) => loadedEarlier[summary.id])
        .filter((topic): topic is EarlierTopic => Boolean(topic))
        .reverse()
    : [];
  const unrevealedCount = isOngoing ? earlierSummaries.length - (maxRevealedIdx + 1) : 0;

  return {
    threadId: id,
    isOngoing,
    isDraft,
    contentVersion: active?.contentVersion ?? null,
    send,
    answerQuestion,
    running,
    progress,
    failed: failures.items.filter((f) => f.thread === id && f.id !== pending?.retryId),
    allFailures: failures.items.filter((f) => !f.thread.startsWith("ongoing-private-")),
    retry: (text: string, failedId: string) => send(text, { retryId: failedId }),
    dismiss: failures.dismiss,
    loading: !!id && !active,
    title: active?.title,
    lines: active?.lines ?? [],
    changes: active?.changes ?? {},
    turns: active?.turns ?? [],
    branches: active?.branches ?? [],
    source: active?.source ?? null,
    sourceLabel: active?.sourceLabel ?? null,
    originLocation: active?.originLocation ?? null,
    revealedTopics,
    unrevealedCount,
    loadingEarlier,
    showEarlier,
    resetSignal,
    preserveTopic,
    setTitle(targetId: string, title: string) {
      setSession((prev) => (prev?.id === targetId ? { ...prev, title } : prev));
    },
    updatePreview(callId: string, preview?: Preview, topicId?: string) {
      previewVersion.current++;
      if (topicId && topicId !== id) {
        setLoadedEarlier((prev) => {
          const topic = prev[topicId];
          if (!topic) return prev;
          const next = { ...topic.changes };
          delete next[callId];
          return {
            ...prev,
            [topicId]: {
              ...topic,
              changes: preview ? { ...next, [callId]: preview } : next,
            },
          };
        });
        return;
      }
      setSession((prev) => {
        if (!prev || prev.id !== id) return prev;
        const next = { ...prev.changes };
        delete next[callId];
        return { ...prev, changes: preview ? { ...next, [callId]: preview } : next };
      });
    },
  };
}

export type ThreadState = ReturnType<typeof useThread>;
