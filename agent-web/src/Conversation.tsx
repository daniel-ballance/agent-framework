import { Component, useEffect, useRef, useState, type ReactNode } from "react";
import { Check, Copy, Plus, PanelTop } from "lucide-react";
import { FailedPrompt, type Failure } from "./FailedPrompt";
import { Surface } from "./Surface";
import {
  changePreview,
  type Action,
  type Block,
  type Group,
  type Preview,
  type View,
} from "./lib/console";
import type { ChatLine } from "./lib/conversation";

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
  updatePreview: (id: string, preview?: Preview) => void;
};

function PreviewCard({
  id,
  original,
  changed,
  view,
  act,
  edit,
  reveal,
  updatePreview,
}: Context & { id: string; original: Preview; changed?: Preview }) {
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
    if (busy || !view.threadId) return false;
    setBusy(true);
    setIssue("");
    try {
      const next =
        name === "filter_endpoints"
          ? await changePreview(view.threadId, id, args.platform as Block["platform"], null)
          : await changePreview(view.threadId, id, block.platform, args.name as string | null);
      updatePreview(
        id,
        next.block.platform === original.block.platform && next.selected === original.selected
          ? undefined
          : next,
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
    if (busy || !view.threadId) return;
    setBusy(true);
    setIssue("");
    try {
      await changePreview(view.threadId, id, null, null, true);
      updatePreview(id);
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
      if (
        !(await act(
          "add_component",
          target ? { block, title: target.title, page: target.page } : { block },
        ))
      )
        setIssue("Couldn’t add this component. Check the open page and try again.");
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
        <small>{changed ? "Modified" : "Chat preview"}</small>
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
          <button disabled={busy} onClick={() => void reset()}>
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
            <button onClick={() => reveal(existing)}>View on page</button>
          </span>
        ) : full ? (
          <small>Page full · 12 components</small>
        ) : (
          <button onClick={() => void promote()} disabled={busy} aria-label={label + " · " + title}>
            {!target && locked ? <Copy /> : <Plus />}
            {label}
          </button>
        )}
      </footer>
    </article>
  );
}

type Props = Context & {
  failed: Failure[];
  retry: (text: string, id: string) => void;
  dismiss: (id: string) => void;
  lines: ChatLine[];
  running: boolean;
  changes: Record<string, Preview>;
  send: (text: string) => Promise<void>;
};
export function Conversation({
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
  const log = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  useEffect(() => {
    const node = log.current;
    if (!node) return;
    const observer = new ResizeObserver(() => {
      if (follow.current) node.scrollTop = node.scrollHeight;
    });
    observer.observe(node);
    if (node.firstElementChild) observer.observe(node.firstElementChild);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    const node = log.current;
    if (node && lines.at(-1)?.role === "You") {
      follow.current = true;
      node.scrollTop = node.scrollHeight;
    }
  }, [lines]);
  return (
    <div
      ref={log}
      className="messages"
      role="log"
      aria-label="Conversation"
      onScroll={(e) => {
        const node = e.currentTarget;
        follow.current = node.scrollHeight - node.scrollTop - node.clientHeight < 80;
      }}
    >
      <div className="transcript">
        {!lines.length && !failed.length && (
          <div className="intro">
            <h3>{view.group ? "Ask about this view" : "What would you like to build?"}</h3>
            {view.agentEnabled ? (
              <>
                <p>Explore a preview in chat or ask me to build a page.</p>
                <button
                  disabled={running}
                  onClick={() => void send("Show me Linux endpoints in chat.")}
                >
                  Show Linux endpoints
                </button>
                <button
                  disabled={running}
                  onClick={() => void send("Show the operating system breakdown in chat.")}
                >
                  Compare operating systems
                </button>
                {view.group &&
                  !view.locked &&
                  !view.group.pages[view.page]?.blocks.some((b) => b.component === "Summary") && (
                    <button
                      disabled={running}
                      onClick={() => void send("Add a summary directly to this page.")}
                    >
                      Add a summary to this page
                    </button>
                  )}
              </>
            ) : (
              <p>
                Chat is off. You can explore the inventory and build workbenches without a model.
              </p>
            )}
          </div>
        )}
        {lines.map((line) =>
          line.role === "Preview" ? (
            <CardBoundary key={line.id}>
              <div inert={running}>
                <PreviewCard
                  {...context}
                  id={line.id}
                  original={line.preview}
                  changed={changes[line.id]}
                />
              </div>
            </CardBoundary>
          ) : (
            <div key={line.id} className={"bubble " + line.role}>
              <b>{line.role}</b>
              {line.text}
            </div>
          ),
        )}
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
