import { Builder } from "./LabContext";
import { useContext, useEffect, useRef, useState } from "react";
import { Check, ChevronDown, Copy, PanelTop, Plus } from "lucide-react";
import { Surface } from "./Surface";
import { blockLabel } from "./catalog/gallery";
import {
  request,
  previewSchema,
  uniqueWorkbenchTitle,
  changePreview,
  type Action,
  type Block,
  type Preview,
  type View,
} from "./lib/console";

export type PreviewContext = {
  view: View;
  act: Action;
  promoteNew: (block: Block) => Promise<boolean>;
  duplicateAndAdd: (block: Block) => Promise<boolean>;
  reveal: (index: number) => void;
  updatePreview: (id: string, preview?: Preview, topicId?: string) => void;
};

export function PreviewCard({
  id,
  threadId,
  original,
  changed,
  view,
  act,
  promoteNew,
  duplicateAndAdd,
  reveal,
  updatePreview,
}: PreviewContext & { id: string; threadId: string; original: Preview; changed?: Preview }) {
  if (
    changed &&
    (changed.block.layer ?? "All") === (original.block.layer ?? "All") &&
    changed.selected === original.selected
  )
    changed = undefined;
  const builder = useContext(Builder);
  const [refreshed, setRefreshed] = useState<Preview>();
  const base = changed ?? original;
  const preview =
    refreshed &&
    JSON.stringify(refreshed.block) === JSON.stringify(base.block) &&
    refreshed.selected === base.selected
      ? refreshed
      : base;
  async function refresh() {
    setBusy(true);
    setIssue("");
    try {
      setRefreshed(
        previewSchema.parse(
          await request("render_inline", { block: base.block, selected: base.selected }),
        ),
      );
    } catch {
      setIssue("Couldn’t refresh. The previous result is still here.");
    } finally {
      setBusy(false);
    }
  }
  const { block, surface } = preview;
  const { group, locked } = view;
  const page = group?.pages[view.page];
  const targets = Object.entries(view.destinations).flatMap(([title, pages]) =>
    pages.map((name, pageIndex) => ({
      title,
      name,
      page: pageIndex,
      key: `${title}\0${pageIndex}`,
    })),
  );
  const otherTargets =
    group && !locked
      ? targets.filter((t) => !(t.title === group.title && t.page === view.page))
      : targets;
  const showMenu = Boolean(group) || otherTargets.length > 0;
  const [menuOpen, setMenuOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [issue, setIssue] = useState("");
  const card = useRef<HTMLElement>(null);
  const menuWrapRef = useRef<HTMLDivElement>(null);
  const menuTriggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    function onPointerDown(event: PointerEvent) {
      if (menuWrapRef.current && !event.composedPath().includes(menuWrapRef.current)) {
        setMenuOpen(false);
      }
    }
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [menuOpen]);

  function closeMenu(returnFocus = false) {
    setMenuOpen(false);
    if (returnFocus) requestAnimationFrame(() => menuTriggerRef.current?.focus());
  }

  const existing = page?.blocks.findIndex(
    (b) =>
      b.component === block.component &&
      b.text === block.text &&
      b.dataset === block.dataset &&
      b.notify === block.notify &&
      (b.layer ?? "All") === (block.layer ?? "All") &&
      JSON.stringify(b.query ?? null) === JSON.stringify(block.query ?? null),
  );
  const full = page?.blocks.length === 12;
  const title = blockLabel(block);
  // Filtering or selecting inside a card changes the card, not the workspace.
  // Anything else a block does (following a link, say) is a real action.
  const interact: Action = async (name, args, notify) => {
    if (name !== "filter_stack" && name !== "select_technology") return act(name, args, notify);
    if (busy || !threadId) return false;
    setBusy(true);
    setIssue("");
    try {
      const next =
        name === "filter_stack"
          ? await changePreview(threadId, id, args.layer as Block["layer"], null)
          : await changePreview(threadId, id, block.layer, args.name as string | null);
      updatePreview(
        id,
        next.block.layer === original.block.layer && next.selected === original.selected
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
  async function runAdd(target?: { title: string; page: number }) {
    if (busy) return;
    setBusy(true);
    setIssue("");
    try {
      if (
        !(await act(
          "add_component",
          target ? { block, title: target.title, page: target.page } : { block },
        ))
      ) {
        setIssue("Couldn’t add this block. Check the destination page and try again.");
      }
    } catch (error) {
      setIssue(
        error instanceof Error && error.message
          ? error.message
          : "Couldn’t add this block. Check the destination page and try again.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function runCreate(fn: (b: Block) => Promise<boolean>) {
    if (busy) return;
    setBusy(true);
    setIssue("");
    try {
      if (!(await fn(block))) {
        setIssue("Couldn’t create workbench. Try again.");
      }
    } catch (error) {
      setIssue(
        error instanceof Error && error.message
          ? error.message
          : "Couldn’t create workbench. Try again.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <article
      ref={card}
      tabIndex={-1}
      className="preview"
      aria-label={title + " preview"}
      aria-busy={busy}
    >
      <div className="preview-label">
        <PanelTop aria-hidden="true" />
        {title}
        <small>
          {preview.createdAt ? (
            <time dateTime={preview.createdAt}>
              {new Date(preview.createdAt).toLocaleTimeString()}
            </time>
          ) : (
            "Preview"
          )}
        </small>
        <button type="button" onClick={() => void refresh()} disabled={busy}>
          Refresh
        </button>
      </div>
      <Surface message={surface} act={interact} />
      {changed && (
        <div className="preview-change">
          <span role="status">
            Original · {original.block.layer ?? "All layers"}
            {original.selected && " · " + original.selected}
            <br />
            Showing · {block.layer ?? "All layers"}
            {preview.selected && " · " + preview.selected}
          </span>
          <button type="button" disabled={busy} onClick={() => void reset()}>
            Reset
          </button>
        </div>
      )}
      <footer>
        {issue && <p role="alert">{issue}</p>}
        <div className="promote-group">
          {group && existing !== undefined && existing >= 0 ? (
            <span role="status">
              <Check aria-hidden="true" /> On {page?.title}
              <button type="button" onClick={() => reveal(existing)}>
                View on page
              </button>
            </span>
          ) : !builder ? (
            <button
              type="button"
              className="promote-primary"
              disabled={busy}
              onClick={() =>
                void runCreate((b) =>
                  act("save_group", {
                    group: {
                      version: 1,
                      title: uniqueWorkbenchTitle(title + (b.layer ? " · " + b.layer : ""), view),
                      pages: [{ title: "Overview", blocks: [b] }],
                    },
                  }),
                )
              }
            >
              Save this view
            </button>
          ) : !locked && group && full ? (
            <small>Page full · 12 blocks</small>
          ) : !locked && group && page ? (
            <button
              type="button"
              className="promote-primary"
              onClick={() => void runAdd()}
              disabled={busy}
              aria-label={`Add to ${page.title} · ${title}`}
            >
              <Plus aria-hidden="true" />
              Add to {page.title}
            </button>
          ) : locked && group ? (
            <button
              type="button"
              className="promote-primary"
              onClick={() => void runCreate(duplicateAndAdd)}
              disabled={busy}
              aria-label={`Duplicate & add · ${title}`}
            >
              <Copy aria-hidden="true" />
              Duplicate &amp; add
            </button>
          ) : (
            <button
              type="button"
              className="promote-primary"
              onClick={() => void runCreate(promoteNew)}
              disabled={busy}
              aria-label={`New workbench · ${title}`}
            >
              <Plus aria-hidden="true" />
              New workbench
            </button>
          )}
          {builder && showMenu && (
            <div
              className="promote-menu-wrap"
              ref={menuWrapRef}
              onBlur={(e) => {
                if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) {
                  setMenuOpen(false);
                }
              }}
            >
              <button
                ref={menuTriggerRef}
                type="button"
                className="promote-menu-trigger"
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                aria-label={`Other destinations · ${title}`}
                disabled={busy}
                onClick={() => setMenuOpen((open) => !open)}
                onKeyDown={(e) => {
                  if (e.key === "ArrowDown") {
                    e.preventDefault();
                    setMenuOpen(true);
                    requestAnimationFrame(() =>
                      menuRef.current
                        ?.querySelector<HTMLButtonElement>('[role="menuitem"]')
                        ?.focus(),
                    );
                  } else if (e.key === "Escape" && menuOpen) {
                    e.preventDefault();
                    e.stopPropagation();
                    closeMenu(true);
                  }
                }}
              >
                <ChevronDown aria-hidden="true" />
              </button>
              {menuOpen && (
                <div
                  ref={menuRef}
                  role="menu"
                  aria-label="Other destinations"
                  className="promote-menu"
                  onKeyDown={(e) => {
                    const items = [
                      ...(menuRef.current?.querySelectorAll<HTMLButtonElement>(
                        '[role="menuitem"]:not(:disabled)',
                      ) ?? []),
                    ];
                    const current = items.indexOf(document.activeElement as HTMLButtonElement);
                    if (e.key === "Escape") {
                      e.preventDefault();
                      e.stopPropagation();
                      closeMenu(true);
                    } else if (e.key === "ArrowDown" && items.length) {
                      e.preventDefault();
                      items[(current + 1) % items.length]?.focus();
                    } else if (e.key === "ArrowUp" && items.length) {
                      e.preventDefault();
                      items[(current - 1 + items.length) % items.length]?.focus();
                    } else if (e.key === "Home" && items.length) {
                      e.preventDefault();
                      items[0]?.focus();
                    } else if (e.key === "End" && items.length) {
                      e.preventDefault();
                      items[items.length - 1]?.focus();
                    } else if (e.key === "Tab") {
                      setMenuOpen(false);
                    }
                  }}
                >
                  {otherTargets.map((target) => (
                    <button
                      key={target.key}
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        closeMenu();
                        void runAdd({ title: target.title, page: target.page });
                      }}
                    >
                      {target.title} › {target.name}
                    </button>
                  ))}
                  {group && otherTargets.length > 0 && <hr aria-hidden="true" />}
                  {group && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        closeMenu();
                        void runCreate(promoteNew);
                      }}
                    >
                      <Plus aria-hidden="true" />
                      New workbench
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </footer>
    </article>
  );
}
