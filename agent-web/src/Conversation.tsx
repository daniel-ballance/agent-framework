import { Component, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Check, Copy, GitBranch, Plus, PanelTop } from "lucide-react";
import { FailedPrompt, type Failure } from "./FailedPrompt";
import { Surface } from "./Surface";
import {
  changePreview,
  formatLocation,
  type Action,
  type Block,
  type Group,
  type Preview,
  type View,
} from "./lib/console";
import type { ChatLine } from "./lib/conversation";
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

type Context = {
  view: View;
  act: Action;
  edit: (group: Group, page: number, block: Block) => void;
  reveal: (index: number) => void;
  updatePreview: (id: string, preview?: Preview, topicId?: string) => void;
};

function PreviewCard({
  id,
  threadId,
  original,
  changed,
  view,
  act,
  edit,
  reveal,
  updatePreview,
}: Context & { id: string; threadId: string; original: Preview; changed?: Preview }) {
  if (
    changed &&
    (changed.block.platform ?? "All") === (original.block.platform ?? "All") &&
    changed.selected === original.selected
  )
    changed = undefined;
  const preview = changed ?? original;
  const { block, surface } = preview;
  const { group, locked } = view;
  const page = group?.pages[view.page];
  const [destination, setDestination] = useState("");
  const targets = Object.entries(view.destinations).flatMap(([title, pages]) =>
    pages.map((name, page) => ({ title, name, page, key: JSON.stringify([title, page, name]) })),
  );
  const target = (!group || locked) && targets.find((t) => t.key === destination);
  const [busy, setBusy] = useState(false);
  const [issue, setIssue] = useState("");
  const card = useRef<HTMLElement>(null);
  const existing = page?.blocks.findIndex(
    (b) =>
      b.component === block.component &&
      b.text === block.text &&
      b.dataset === block.dataset &&
      b.notify === block.notify &&
      b.platform === block.platform,
  );
  const full = page?.blocks.length === 12;
  const title = block.component === "EndpointTable" ? "Endpoint table" : block.component;
  const interact: Action = async (name, args) => {
    if (busy || !threadId) return false;
    setBusy(true);
    setIssue("");
    try {
      const next =
        name === "filter_endpoints"
          ? await changePreview(threadId, id, args.platform as Block["platform"], null)
          : await changePreview(threadId, id, block.platform, args.name as string | null);
      updatePreview(
        id,
        next.block.platform === original.block.platform && next.selected === original.selected
          ? undefined
          : next,
        threadId,
      );
      return true;
    } catch {
      setIssue("Unable to update preview. Try again.");
      return false;
    } finally {
      setBusy(false);
    }
  };
  async function reset() {
    if (busy || !threadId) return;
    setBusy(true);
    setIssue("");
    try {
      await changePreview(threadId, id, null, null, true);
      updatePreview(id, undefined, threadId);
      card.current?.focus({ preventScroll: true });
    } catch {
      setIssue("Couldn’t reset the preview. Try again.");
    } finally {
      setBusy(false);
    }
  }
  async function promote() {
    if (busy) return;
    if (!target && !group) {
      edit(
        { version: 1, title: "New workbench", pages: [{ title: "Overview", blocks: [block] }] },
        0,
        block,
      );
    } else if (!target && locked && group) {
      const copy = structuredClone(group);
      copy.title += " workbench";
      copy.pages[view.page]!.blocks.push(block);
      edit(copy, view.page, block);
    } else {
      setBusy(true);
      setIssue("");
      try {
        if (
          !(await act(
            "add_component",
            target ? { block, title: target.title, page: target.page } : { block },
          ))
        ) {
          setIssue("Couldn’t add this component. Check the open page and try again.");
        }
      } catch (error) {
        setIssue(
          error instanceof Error && error.message
            ? error.message
            : "Couldn’t add this component. Check the open page and try again.",
        );
      }
      setBusy(false);
    }
  }
  const label = target
    ? "Add to page"
    : !group
      ? "Start a workbench"
      : locked
        ? "Clone and add"
        : "Add to page";
  return (
    <article
      ref={card}
      tabIndex={-1}
      className="preview"
      aria-label={title + " preview"}
      aria-busy={busy}
    >
      <div className="preview-label">
        <PanelTop />
        {title}
        <small>{changed ? "Modified" : "Preview"}</small>
      </div>
      <Surface message={surface} act={interact} />
      {changed && (
        <div className="preview-change">
          <span role="status">
            Original · {original.block.platform ?? "All platforms"}
            {original.selected && " · " + original.selected}
            <br />
            Showing · {block.platform ?? "All platforms"}
            {preview.selected && " · " + preview.selected}
          </span>
          <button type="button" disabled={busy} onClick={() => void reset()}>
            Reset
          </button>
        </div>
      )}
      <footer>
        {issue && <p role="alert">{issue}</p>}
        {(!group || locked) && targets.length > 0 && (
          <label className="destination">
            Destination
            <select
              name="destination"
              value={target ? target.key : ""}
              onChange={(event) => setDestination(event.target.value)}
              disabled={busy}
            >
              <option value="">{locked ? group?.title + " workbench" : "New workbench"}</option>
              {targets.map(({ title, name, key }) => (
                <option key={key} value={key}>
                  {title} / {name}
                </option>
              ))}
            </select>
          </label>
        )}
        {!locked && existing !== undefined && existing >= 0 ? (
          <span role="status">
            <Check /> On {page?.title}
            <button type="button" onClick={() => reveal(existing)}>
              View on page
            </button>
          </span>
        ) : full ? (
          <small>Page full · 12 components</small>
        ) : (
          <button
            type="button"
            onClick={() => void promote()}
            disabled={busy}
            aria-label={label + " · " + title}
          >
            {!target && locked ? <Copy /> : <Plus />}
            {label}
          </button>
        )}
      </footer>
    </article>
  );
}

export type ScrollAnchor = {
  follow: boolean;
  scrollTop: number;
};

type Props = Context & {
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
  changes: Record<string, Preview>;
  send: (text: string) => Promise<void>;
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
        <GitBranch aria-hidden="true" />
        <span>
          Branched off: <b>{branch.title}</b>
        </span>
      </button>
    </div>
  ));
}

function renderLines(
  lines: ChatLine[],
  threadId: string,
  changes: Record<string, Preview>,
  turns: TurnMeta[],
  branches: BranchMarker[],
  running: boolean,
  context: Context,
  openBranch?: (id: string, title: string) => void,
  optimisticCurrent = false,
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
    } else {
      nodes.push(
        <div key={line.id} className={"bubble " + line.role}>
          <b>{line.role}</b>
          {line.text}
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
  changes,
  send,
  failed,
  retry,
  dismiss,
  ...context
}: Props) {
  const { view } = context;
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
    // Only run on mount of this thread instance (keyed by threadKey).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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
        {!lines.length && !failed.length && (
          <>
            {hasEarlier && revealedTopics.length > 0 ? (
              <p className="topic-hint">
                New topic started. Context was reset; earlier messages stay above for reference.
              </p>
            ) : (
              <div className="intro">
                <h3>{view.group ? "Ask about this view" : "How can I help?"}</h3>
                {view.agentEnabled ? (
                  <>
                    <p>Explore a preview or ask me to build a workbench.</p>
                    <button
                      type="button"
                      disabled={running}
                      onClick={() => void send("Show me Linux endpoints in a preview.")}
                    >
                      Show Linux endpoints
                    </button>
                    <button
                      type="button"
                      disabled={running}
                      onClick={() => void send("Show the operating system breakdown in a preview.")}
                    >
                      Compare operating systems
                    </button>
                    {view.group &&
                      !view.locked &&
                      !view.group.pages[view.page]?.blocks.some(
                        (b) => b.component === "Summary",
                      ) && (
                        <button
                          type="button"
                          disabled={running}
                          onClick={() => void send("Add a summary directly to this page.")}
                        >
                          Add a summary to this page
                        </button>
                      )}
                  </>
                ) : (
                  <p>
                    Assistant is off. You can explore the inventory and build workbenches without a
                    model.
                  </p>
                )}
              </div>
            )}
          </>
        )}
        {renderLines(lines, threadId, changes, turns, branches, running, context, openBranch, true)}
        {failed.map((item) => (
          <FailedPrompt
            key={item.id}
            item={item}
            disabled={running || !view.agentEnabled}
            retry={retry}
            dismiss={dismiss}
          />
        ))}
        {running && <small>Working…</small>}
      </div>
    </div>
  );
}
