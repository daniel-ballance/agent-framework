import { Component, useContext, useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import { AskUserCard } from "./AskUserCard";
import { Builder } from "./LabContext";
import { IncidentCard } from "./IncidentCard";
import { FailedPrompt, type Failure } from "./FailedPrompt";
import { PreviewCard, type PreviewContext } from "./PreviewCard";
import { Prose } from "./catalog/Prose";
import { formatLocation, type Preview } from "./lib/console";
import type { ChatLine, PendingAnswer } from "./lib/conversation";
import type { BranchMarker, TurnMeta } from "./lib/history";
import type { EarlierTopic } from "./useThread";

class CardBoundary extends Component<{ children: ReactNode }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override render() {
    return this.state.failed ? <p role="status">Preview unavailable.</p> : this.props.children;
  }
}

export type ScrollAnchor = {
  follow: boolean;
  scrollTop: number;
};

type Props = PreviewContext & {
  threadId: string;
  isOngoing?: boolean;
  revealedTopics?: EarlierTopic[];
  unrevealedCount?: number;
  loadingEarlier?: boolean;
  showEarlier?: () => void;
  resetSignal?: number;
  scrollMemory?: Map<string, ScrollAnchor>;
  turns?: TurnMeta[];
  branches?: BranchMarker[];
  openBranch?: (id: string, title: string) => void;
  failed: Failure[];
  retry: (text: string, id: string) => void;
  dismiss: (id: string) => void;
  lines: ChatLine[];
  running: boolean;
  progress?: string;
  changes: Record<string, Preview>;
  draftPrompt?: (text: string) => void;
  send: (text: string) => Promise<void>;
  answerQuestion?: (answer: PendingAnswer) => Promise<void>;
};

// What the agent can do at each level (agent_core.levels), in one line.
const REACH: Record<number, string> = {
  1: "The agent sees what you do here and can explain it. It cannot change anything.",
  2: "The agent can work the controls on these pages, with the same tools you use.",
  3: "I can explain this page, show results and change demo records when you ask.",
};

function renderBranchMarkers(
  items: BranchMarker[],
  running: boolean,
  openBranch?: (id: string, title: string) => void,
) {
  return items.map((branch) => (
    <div key={"branch-" + branch.id} className="transcript-marker branch-marker">
      <button
        type="button"
        disabled={running}
        onClick={() => openBranch?.(branch.id, branch.title)}
      >
        <span>
          Branched off: <b>{branch.title}</b>
        </span>
      </button>
    </div>
  ));
}

// Only optional evidence may be folded. Keep unstructured replies intact.
export function Reply({ text }: { text: string }) {
  const marker = "\n## Details\n";
  const index = text.indexOf(marker);
  if (index <= 0 || text.includes("```") || text.trim().split(/\s+/).length <= 60)
    return <Prose text={text} compact />;
  return (
    <>
      <Prose text={text.slice(0, index)} compact />
      <details className="answer-details">
        <summary>More detail</summary>
        <Prose text={text.slice(index + marker.length)} compact />
      </details>
    </>
  );
}

function renderLines(
  lines: ChatLine[],
  threadId: string,
  changes: Record<string, Preview>,
  turns: TurnMeta[],
  branches: BranchMarker[],
  running: boolean,
  context: PreviewContext,
  openBranch?: (id: string, title: string) => void,
  optimisticCurrent = false,
  answerQuestion?: (answer: PendingAnswer) => Promise<void>,
) {
  const turnLocations = new Map(turns.map((t) => [t.index, t.location]));
  const totalUsers = lines.filter((l) => l.role === "You").length;
  const placedBranches = new Set<string>();
  const nodes: ReactNode[] = [];
  let userIndex = 0;

  for (const line of lines) {
    if (line.role === "You") {
      const beforeTurn = branches.filter(
        (b) => b.after_turn <= userIndex && !placedBranches.has(b.id),
      );
      beforeTurn.forEach((b) => placedBranches.add(b.id));
      nodes.push(...renderBranchMarkers(beforeTurn, running, openBranch));

      const loc =
        turnLocations.get(userIndex) ??
        (optimisticCurrent && running && userIndex === totalUsers - 1
          ? formatLocation(context.view)
          : undefined);
      const prevLoc = userIndex > 0 ? turnLocations.get(userIndex - 1) : undefined;
      if (loc && prevLoc && loc !== prevLoc) {
        nodes.push(
          <div key={"loc-" + line.id} className="transcript-marker location-marker">
            <span>On {loc}</span>
          </div>,
        );
      }
      userIndex++;
    }

    if (line.role === "Preview") {
      nodes.push(
        <CardBoundary key={line.id}>
          <div inert={running}>
            <PreviewCard
              {...context}
              id={line.id}
              threadId={threadId}
              original={line.preview}
              changed={changes[line.id]}
            />
          </div>
        </CardBoundary>,
      );
    } else if (line.role === "Question") {
      nodes.push(
        <CardBoundary key={line.id}>
          <AskUserCard
            callId={line.id}
            questions={line.questions}
            disabled={running}
            onSubmit={async (answer) => {
              await answerQuestion?.(answer);
            }}
          />
        </CardBoundary>,
      );
    } else if (line.card) {
      nodes.push(
        <CardBoundary key={line.id}>
          <IncidentCard original={line.card} />
        </CardBoundary>,
      );
    } else if (
      line.role === "You" &&
      (line.automatic || turns.some((turn) => turn.index === userIndex - 1 && turn.automatic))
    ) {
      nodes.push(<small key={line.id}>Automatic explanation</small>);
    } else {
      nodes.push(
        <div key={line.id} className={"bubble " + line.role}>
          <b>{line.role}</b>
          {/* The agent writes Markdown. What a person typed is shown as typed. */}
          {line.role === "Agent" ? (
            <div className="prose">
              <Reply text={line.text} />
            </div>
          ) : (
            line.text
          )}
        </div>,
      );
    }
  }

  const trailing = branches.filter((b) => !placedBranches.has(b.id));
  nodes.push(...renderBranchMarkers(trailing, running, openBranch));
  return nodes;
}

export function Conversation({
  threadId,
  isOngoing = false,
  revealedTopics = [],
  unrevealedCount = 0,
  loadingEarlier = false,
  showEarlier,
  resetSignal = 0,
  scrollMemory,
  turns = [],
  branches = [],
  openBranch,
  lines,
  running,
  progress,
  changes,
  send,
  answerQuestion,
  draftPrompt,
  failed,
  retry,
  dismiss,
  ...context
}: Props) {
  const { view } = context;
  const builder = useContext(Builder);
  const threadKey = isOngoing ? "ongoing" : threadId;
  const log = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const programmaticTop = useRef<number | null>(null);
  const restoreTarget = useRef<number | null>(null);
  const prependAnchor = useRef<{ scrollTop: number; scrollHeight: number; count: number } | null>(
    null,
  );
  const lastReset = useRef(resetSignal);
  const lastLineId = useRef(lines.at(-1)?.id);

  useLayoutEffect(() => {
    const node = log.current;
    if (!node) return;
    const saved = scrollMemory?.get(threadKey);
    if (saved && !saved.follow) {
      follow.current = false;
      restoreTarget.current = saved.scrollTop;
      node.scrollTop = saved.scrollTop;
      programmaticTop.current = node.scrollTop;
      if (Math.abs(node.scrollTop - saved.scrollTop) <= 2) {
        restoreTarget.current = null;
      }
    } else {
      follow.current = true;
      restoreTarget.current = null;
      node.scrollTop = node.scrollHeight;
      programmaticTop.current = node.scrollTop;
      scrollMemory?.set(threadKey, { follow: true, scrollTop: node.scrollTop });
    }
  }, [scrollMemory, threadKey]);

  useEffect(() => {
    const node = log.current;
    if (!node) return;
    const observer = new ResizeObserver(() => {
      if (restoreTarget.current !== null) {
        node.scrollTop = restoreTarget.current;
        programmaticTop.current = node.scrollTop;
        if (Math.abs(node.scrollTop - restoreTarget.current) <= 2) {
          restoreTarget.current = null;
        }
        return;
      }
      if (follow.current) {
        node.scrollTop = node.scrollHeight;
        programmaticTop.current = node.scrollTop;
        scrollMemory?.set(threadKey, { follow: true, scrollTop: node.scrollTop });
      }
    });
    observer.observe(node);
    if (node.firstElementChild) observer.observe(node.firstElementChild);
    return () => observer.disconnect();
  }, [scrollMemory, threadKey]);

  useLayoutEffect(() => {
    const node = log.current;
    const anchor = prependAnchor.current;
    if (!node || !anchor) return;
    if (revealedTopics.length > anchor.count) {
      const delta = node.scrollHeight - anchor.scrollHeight;
      node.scrollTop = anchor.scrollTop + delta;
      programmaticTop.current = node.scrollTop;
      follow.current = false;
      restoreTarget.current = null;
      scrollMemory?.set(threadKey, { follow: false, scrollTop: node.scrollTop });
      prependAnchor.current = null;
    }
  }, [revealedTopics.length, scrollMemory, threadKey]);

  useLayoutEffect(() => {
    if (resetSignal === lastReset.current) return;
    lastReset.current = resetSignal;
    prependAnchor.current = null;
    restoreTarget.current = null;
    const node = log.current;
    if (!node) return;
    follow.current = true;
    node.scrollTop = node.scrollHeight;
    programmaticTop.current = node.scrollTop;
    scrollMemory?.set(threadKey, { follow: true, scrollTop: node.scrollTop });
  }, [resetSignal, scrollMemory, threadKey]);

  useEffect(() => {
    const last = lines.at(-1);
    const prevId = lastLineId.current;
    lastLineId.current = last?.id;
    const node = log.current;
    if (node && last?.role === "You" && last.id !== prevId) {
      restoreTarget.current = null;
      follow.current = true;
      node.scrollTop = node.scrollHeight;
      programmaticTop.current = node.scrollTop;
      scrollMemory?.set(threadKey, { follow: true, scrollTop: node.scrollTop });
    }
  }, [lines, scrollMemory, threadKey]);

  const hasEarlier = isOngoing && (revealedTopics.length > 0 || unrevealedCount > 0);
  const showAddSummary =
    builder &&
    view.agentLabel !== "Local demo" &&
    view.level.number >= 3 &&
    view.group &&
    !view.locked &&
    !view.group.pages[view.page]?.blocks.some((b) => b.component === "Summary");

  return (
    <div
      ref={log}
      className="messages"
      role="log"
      aria-label="Conversation"
      onScroll={(e) => {
        const node = e.currentTarget;
        if (
          programmaticTop.current !== null &&
          Math.abs(node.scrollTop - programmaticTop.current) <= 2
        ) {
          programmaticTop.current = null;
          return;
        }
        programmaticTop.current = null;
        restoreTarget.current = null;
        follow.current = node.scrollHeight - node.scrollTop - node.clientHeight < 80;
        scrollMemory?.set(threadKey, { follow: follow.current, scrollTop: node.scrollTop });
      }}
    >
      <div className="transcript">
        {isOngoing && unrevealedCount > 0 && showEarlier && (
          <div className="earlier-control">
            <button
              type="button"
              className="show-earlier"
              disabled={loadingEarlier}
              onClick={() => {
                const node = log.current;
                if (node) {
                  prependAnchor.current = {
                    scrollTop: node.scrollTop,
                    scrollHeight: node.scrollHeight,
                    count: revealedTopics.length,
                  };
                }
                follow.current = false;
                restoreTarget.current = null;
                void showEarlier();
              }}
            >
              {loadingEarlier
                ? "Loading earlier…"
                : unrevealedCount === 1
                  ? "Show earlier topic"
                  : `Show earlier (${unrevealedCount} topics)`}
            </button>
          </div>
        )}
        {revealedTopics.map((topic) => (
          <div key={topic.id} className="earlier-topic">
            <div className="earlier-messages">
              {renderLines(
                topic.lines,
                topic.id,
                topic.changes,
                topic.turns,
                topic.branches,
                running,
                context,
                openBranch,
              )}
            </div>
            <div className="topic-divider" role="separator">
              <span>New topic</span>
            </div>
          </div>
        ))}
        {isOngoing && revealedTopics.length === 0 && unrevealedCount > 0 && lines.length > 0 && (
          <div className="topic-divider" role="separator">
            <span>Current topic</span>
          </div>
        )}
        {!lines.length && !isOngoing && (
          <small>
            This starts a new chat. I can still see the current page and recent changes.
          </small>
        )}
        {!lines.length && !failed.length && (
          <>
            {view.application ? (
              <div className="intro">
                <h3>Ask about {view.application.title.toLowerCase()}</h3>
                <p>
                  {view.agentLabel === "Local demo"
                    ? "This practice assistant follows a script. "
                    : ""}
                  Choose a question, then edit or send it.
                </p>
                <footer className="panel-actions">
                  {view.application.questions.map((q) => (
                    <button
                      key={q}
                      type="button"
                      disabled={running}
                      onClick={() => draftPrompt?.(q)}
                    >
                      {q}
                    </button>
                  ))}
                </footer>
              </div>
            ) : view.agentLabel === "Local guide" ? (
              <div className="intro">
                <h3>Ask about an experiment</h3>
                <p>
                  This scripted guide explains the examples. Run them on the page to see what
                  happens.
                </p>
                <footer className="panel-actions">
                  {[
                    "What can the assistant see?",
                    "Who approves a change?",
                    "What if the reply is lost?",
                  ].map((q) => (
                    <button type="button" key={q} disabled={running} onClick={() => void send(q)}>
                      {q}
                    </button>
                  ))}
                </footer>
              </div>
            ) : view.desk ? (
              <div className="intro">
                <h3>Try a handover</h3>
                <p>
                  {view.agentLabel === "Local demo"
                    ? "This practice assistant follows a script. Try the suggestions below or ask about a sample incident."
                    : "Select an incident and ask about its notes or next steps."}
                </p>
                <p>
                  {view.level.number > 1
                    ? "I can look things up and draft updates. You approve changes."
                    : "I can read incidents and explain their notes."}
                </p>
              </div>
            ) : hasEarlier && revealedTopics.length > 0 ? (
              <p className="topic-hint">
                New topic started. I can still see the current page and recent changes.
              </p>
            ) : (
              <div className="intro">
                <h3>{view.group ? "Ask about this view" : "How can I help?"}</h3>
                {view.agentEnabled ? (
                  <>
                    {view.agentLabel !== "Local demo" && (
                      <p>{REACH[view.level.number] ?? REACH[3]}</p>
                    )}
                    {view.agentLabel === "Local demo" ? (
                      <>
                        <p>
                          This local demo can show the stack and explain permission levels. Open
                          Incident lab for the handover exercise.
                        </p>
                        <footer className="panel-actions">
                          {["Show the stack", "Show the four levels"].map((q) => (
                            <button type="button" key={q} onClick={() => void send(q)}>
                              {q}
                            </button>
                          ))}
                        </footer>
                      </>
                    ) : (
                      (view.starters.length > 0 || showAddSummary) && (
                        <footer className="panel-actions">
                          {view.starters.map((starter) => (
                            <button
                              key={starter.label}
                              type="button"
                              disabled={running}
                              onClick={() =>
                                starter.prompt !== starter.label && draftPrompt
                                  ? draftPrompt(starter.prompt)
                                  : void send(starter.label)
                              }
                            >
                              {starter.label}
                            </button>
                          ))}
                          {showAddSummary && (
                            <button
                              type="button"
                              disabled={running}
                              onClick={() => void send("Add a summary to this page")}
                            >
                              Add a summary to this page
                            </button>
                          )}
                        </footer>
                      )
                    )}
                  </>
                ) : (
                  <p>The agent is off. Every page and control works without a model.</p>
                )}
              </div>
            )}
          </>
        )}
        {renderLines(
          lines,
          threadId,
          changes,
          turns,
          branches,
          running,
          context,
          openBranch,
          true,
          answerQuestion,
        )}
        {failed.map((item) => (
          <FailedPrompt
            key={item.id}
            item={item}
            disabled={running || !view.agentEnabled}
            readOnly={!!view.desk}
            retry={retry}
            dismiss={dismiss}
          />
        ))}
        {running && (
          <small role="status">
            {progress || (view.desk ? "Checking the incident queue…" : "Preparing a reply…")}
          </small>
        )}
      </div>
    </div>
  );
}
