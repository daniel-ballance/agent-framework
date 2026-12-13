import { Component, useEffect, useRef, useState, type ReactNode } from "react";
import { Check, Copy, Plus, PanelTop } from "lucide-react";
import { Surface } from "./Surface";
import {
  renderInline,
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
  edit: (group: Group) => void;
  updatePreview: (id: string, preview: Preview) => void;
};

function PreviewCard({
  id,
  preview,
  view,
  act,
  edit,
  updatePreview,
}: Context & { id: string; preview: Preview }) {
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
  const exists = page?.blocks.some(
    (b) =>
      b.component === block.component &&
      b.text === block.text &&
      b.notify === block.notify &&
      b.platform === block.platform,
  );
  const full = page?.blocks.length === 12;
  const title = block.component === "EndpointTable" ? "Endpoint table" : block.component;
  const interact: Action = async (name, args) => {
    if (busy) return false;
    setBusy(true);
    setIssue("");
    try {
      const next =
        name === "filter_endpoints"
          ? await renderInline({ ...block, platform: args.platform as Block["platform"] }, null)
          : await renderInline(block, args.name as string | null);
      updatePreview(id, next);
      return true;
    } catch {
      setIssue("Unable to update preview. Try again.");
      return false;
    } finally {
      setBusy(false);
    }
  };
  async function promote() {
    if (busy) return;
    if (!target && !group) {
      edit({ version: 1, title: "New workbench", pages: [{ title: "Overview", blocks: [block] }] });
    } else if (!target && locked && group) {
      const copy = structuredClone(group);
      copy.title += " copy";
      copy.pages[view.page]!.blocks.push(block);
      edit(copy);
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
        ? "Add to a copy"
        : "Add to page";
  return (
    <article className="preview" aria-label={title + " preview"} aria-busy={busy}>
      <div className="preview-label">
        <PanelTop />
        {title}
        <small>Chat preview</small>
      </div>
      <Surface message={surface} act={interact} />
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
              <option value="">{locked ? "Copy of " + group?.title : "New workbench"}</option>
              {targets.map(({ title, name, key }) => (
                <option key={key} value={key}>
                  {title} / {name}
                </option>
              ))}
            </select>
          </label>
        )}
        {!locked && exists ? (
          <span role="status">
            <Check /> On {page?.title}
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
  lines: ChatLine[];
  running: boolean;
  changes: Record<string, Preview>;
  send: (text: string) => Promise<void>;
};
export function Conversation({ lines, running, changes, send, ...context }: Props) {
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
        {!lines.length && (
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
              <PreviewCard {...context} id={line.id} preview={changes[line.id] ?? line.preview} />
            </CardBoundary>
          ) : (
            <div key={line.id} className={"bubble " + line.role}>
              <b>{line.role}</b>
              {line.text}
            </div>
          ),
        )}
        {running && <small>Working…</small>}
      </div>
    </div>
  );
}
