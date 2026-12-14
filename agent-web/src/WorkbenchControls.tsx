import { Experience, TaskHome, LessonStrip } from "./Modes";
import { useContext, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Copy,
  LockKeyhole,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { BlockGallery } from "./catalog/BlockGallery";
import { GroupActions } from "./GroupActions";
import { PageLink } from "./PageLink";
import { Surface, type Placement } from "./Surface";
import type { useWorkbenchEditor } from "./useWorkbenchEditor";
import type { Action, Block, Group, View } from "./lib/console";

function EmptyWorkbench({
  sources,
  busy,
  agentBuilds,
  agentRunning,
  onAdd,
  onDescribe,
}: {
  sources: View["sources"];
  busy: boolean;
  agentBuilds: boolean;
  agentRunning: boolean;
  onAdd: (block: Block) => void;
  onDescribe: (prompt: string) => void;
}) {
  const promptId = useId();
  const [prompt, setPrompt] = useState("");
  return (
    <section className="empty-workbench">
      <form
        className="describe-card"
        onSubmit={(e) => {
          e.preventDefault();
          const trimmed = prompt.trim();
          if (!trimmed || !agentBuilds || agentRunning) return;
          setPrompt("");
          onDescribe(trimmed);
        }}
      >
        <label htmlFor={promptId}>Describe what you want</label>
        <p className="field-hint">
          Tell the Agent what this workbench should track and it will build live blocks onto this
          page.
        </p>
        <div className="describe-row">
          <input
            id={promptId}
            type="text"
            placeholder={
              agentBuilds
                ? "e.g. Show a summary and a Python stack table…"
                : "The agent does not build pages here. Pick blocks below."
            }
            disabled={!agentBuilds || agentRunning}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
          />
          <button
            type="submit"
            className="primary"
            disabled={!agentBuilds || agentRunning || !prompt.trim()}
          >
            <Sparkles aria-hidden="true" />
            Ask Agent
          </button>
        </div>
      </form>
      <div className="empty-gallery">
        <h2>Or start with a block</h2>
        <BlockGallery
          sources={sources}
          existingBlocks={[]}
          busy={busy}
          full={false}
          onAdd={onAdd}
        />
      </div>
    </section>
  );
}

function EditPageBar({
  pages,
  activePage,
  busy,
  onSelect,
  onRename,
  onMove,
  onRemove,
  onAdd,
}: {
  pages: Group["pages"];
  activePage: number;
  busy: boolean;
  onSelect: (index: number) => void;
  onRename: (index: number, title: string) => void;
  onMove: (index: number, delta: -1 | 1) => void;
  onRemove: (index: number) => void;
  onAdd: () => void;
}) {
  const pageTitleId = useId();
  const current = pages[activePage];
  const [draft, setDraft] = useState(current?.title ?? "");
  useEffect(() => {
    setDraft(current?.title ?? "");
  }, [current?.title, activePage]);

  const discard = useRef(false);
  function commit() {
    if (discard.current) return void (discard.current = false);
    if (!current) return;
    const trimmed = draft.trim();
    if (!trimmed) {
      setDraft(current.title);
      return;
    }
    if (trimmed !== current.title) {
      onRename(activePage, trimmed);
    }
  }

  return (
    <nav aria-label="Pages" className="tabs edit-tabs">
      {pages.map((page, i) =>
        i === activePage ? (
          <div key={i} className="edit-tab active">
            <label htmlFor={pageTitleId} className="sr-only">
              Page name
            </label>
            <input
              id={pageTitleId}
              className="page-title-input"
              maxLength={64}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onBlur={commit}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  commit();
                } else if (e.key === "Escape") {
                  e.preventDefault();
                  e.stopPropagation();
                  discard.current = true;
                  setDraft(page.title);
                  e.currentTarget.blur();
                }
              }}
            />
            {pages.length > 1 && (
              <>
                <button
                  type="button"
                  className="tab-icon-btn"
                  aria-label={`Move page ${page.title} left`}
                  disabled={busy || i === 0}
                  onClick={() => onMove(i, -1)}
                >
                  <ArrowLeft aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="tab-icon-btn"
                  aria-label={`Move page ${page.title} right`}
                  disabled={busy || i === pages.length - 1}
                  onClick={() => onMove(i, 1)}
                >
                  <ArrowRight aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="tab-icon-btn"
                  aria-label={`Remove page ${page.title}`}
                  disabled={busy}
                  onClick={() => onRemove(i)}
                >
                  <Trash2 aria-hidden="true" />
                </button>
              </>
            )}
          </div>
        ) : (
          <button
            key={i}
            type="button"
            className="edit-tab-link"
            disabled={busy}
            onClick={() => onSelect(i)}
          >
            {page.title}
          </button>
        ),
      )}
      <button
        type="button"
        className="add-page-btn"
        disabled={busy || pages.length >= 10}
        onClick={onAdd}
      >
        <Plus aria-hidden="true" />
        Add page
      </button>
    </nav>
  );
}

export function DeleteWorkbenchDialog({
  title,
  busy,
  onCancel,
  onConfirm,
}: {
  title: string | null;
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => Promise<void>;
}) {
  const headingId = useId();
  const ref = useRef<HTMLDialogElement>(null);
  const pressedOutside = useRef(false);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (title && !dialog.open) dialog.showModal();
    else if (!title && dialog.open) dialog.close();
  }, [title]);

  if (!title) return null;

  function isOutside(e: React.PointerEvent<HTMLDialogElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    return (
      e.clientX < rect.left ||
      e.clientX > rect.right ||
      e.clientY < rect.top ||
      e.clientY > rect.bottom
    );
  }

  return (
    <dialog
      ref={ref}
      className="confirm-delete"
      aria-labelledby={headingId}
      {...({ closedby: "any" } as Record<string, string>)}
      onClose={onCancel}
      onPointerDown={(e) => {
        pressedOutside.current = isOutside(e);
      }}
      onPointerUp={(e) => {
        if (pressedOutside.current && isOutside(e) && !busy) {
          ref.current?.close();
        }
        pressedOutside.current = false;
      }}
    >
      <h1 id={headingId}>Delete workbench permanently?</h1>
      <p>“{title}” will be removed permanently and cannot be restored.</p>
      <footer>
        <button type="button" autoFocus disabled={busy} onClick={() => ref.current?.close()}>
          Cancel
        </button>
        <button type="button" className="danger" disabled={busy} onClick={() => void onConfirm()}>
          Delete permanently
        </button>
      </footer>
    </dialog>
  );
}

export function WorkbenchView({
  view,
  group,
  locked,
  wb,
  act,
  placement,
  agentRunning,
  open,
  onDescribe,
}: {
  view: View;
  group: Group;
  locked: boolean;
  wb: ReturnType<typeof useWorkbenchEditor>;
  act: Action;
  placement?: Placement;
  agentRunning: boolean;
  open: (title: string | null, page?: number) => void;
  onDescribe: (prompt: string) => void;
}) {
  const titleInputId = useId();
  const galleryId = useId();
  const addBlockBtnRef = useRef<HTMLButtonElement>(null);
  const galleryRef = useRef<HTMLDivElement>(null);
  const discardTitle = useRef(false);
  const currentPage = group.pages[view.page];
  useEffect(() => {
    if (wb.galleryOpen) galleryRef.current?.scrollIntoView?.({ block: "nearest" });
  }, [wb.galleryOpen]);
  // A new destination starts at the top. Editing and reveals keep their place.
  const mainRef = useRef<HTMLElement>(null);
  const destination = group.title + "\0" + view.page;
  const keepPlace = wb.isEditing || !!placement;
  useLayoutEffect(() => {
    if (!keepPlace && mainRef.current) mainRef.current.scrollTop = 0;
    // Only a change of destination resets the scroll position.
  }, [destination]);
  const mode = useContext(Experience);
  const simple = mode === "Use it" && !!view.examples?.length && !view.study;
  if (simple && group.title === "The Bets" && view.page === 0)
    return <TaskHome view={view} open={open} />;
  return (
    <main ref={mainRef}>
      {wb.visibleUndo && (
        <div className="archive-receipt" role="status">
          <span>{wb.visibleUndo.message}</span>
          <button type="button" disabled={wb.editBusy} onClick={() => void wb.runUndo()}>
            Undo
          </button>
          <button type="button" aria-label="Dismiss notice" onClick={wb.dismissUndo}>
            <X aria-hidden="true" />
          </button>
        </div>
      )}
      {simple && locked ? (
        <PageLink group="The Bets" className="tasks-back" navigate={() => open("The Bets", 0)}>
          ← All practice tasks
        </PageLink>
      ) : (
        <span className="section-name">
          {view.sections.find((section) => section.groups.includes(group.title))?.title ??
            "Workbenches"}
        </span>
      )}
      <div className={wb.isEditing ? "toolbar editing-toolbar" : "toolbar"}>
        {wb.isEditing ? (
          <div className="workbench-title-edit">
            <h1 id="content" tabIndex={-1} className="sr-only">
              {group.title}
            </h1>
            <label htmlFor={titleInputId} className="sr-only">
              Workbench name
            </label>
            <input
              id={titleInputId}
              ref={wb.titleInputRef}
              className="inline-workbench-title"
              maxLength={64}
              value={wb.titleDraft}
              onChange={(e) => wb.setTitleDraft(e.target.value)}
              onBlur={() => {
                if (discardTitle.current) discardTitle.current = false;
                else void wb.commitWorkbenchTitle();
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void wb.commitWorkbenchTitle();
                } else if (e.key === "Escape") {
                  e.preventDefault();
                  e.stopPropagation();
                  discardTitle.current = true;
                  wb.setTitleDraft(group.title);
                  e.currentTarget.blur();
                }
              }}
            />
          </div>
        ) : (
          <h1 id="content" tabIndex={-1}>
            {group.title}
          </h1>
        )}
        {locked && (
          <small>
            <LockKeyhole aria-hidden="true" />
            Built-in
          </small>
        )}
        {group.title === "The Bets" &&
          view.page === 0 &&
          view.examples?.map(({ title, label }, index) => (
            <button
              key={title}
              className={index ? "try-lab" : "primary try-lab"}
              type="button"
              onClick={() => open(title, 0)}
            >
              {label}
            </button>
          ))}
        <div className="toolbar-actions">
          {wb.saveReceipt && (
            <span key={wb.saveReceipt.key} className="save-receipt" role="status">
              <Check aria-hidden="true" />
              {wb.saveReceipt.text}
            </span>
          )}
          {locked ? (
            <button type="button" disabled={wb.editBusy} onClick={() => void wb.duplicateBuiltIn()}>
              <Copy aria-hidden="true" />
              Duplicate to edit
            </button>
          ) : wb.isEditing ? (
            <button
              type="button"
              className="primary"
              disabled={wb.editBusy}
              onClick={() => void wb.finishEditing()}
            >
              <Check aria-hidden="true" />
              Done
            </button>
          ) : (
            <button type="button" onClick={wb.startEditing}>
              <Pencil aria-hidden="true" />
              Edit
            </button>
          )}
          {!locked && (
            <GroupActions key={group.title} group={group} archive={() => void wb.archiveActive()} />
          )}
        </div>
      </div>
      {wb.isEditing ? (
        <EditPageBar
          pages={group.pages}
          activePage={view.page}
          busy={wb.editBusy}
          onSelect={(i) => open(group.title, i)}
          onRename={(i, title) => void wb.renamePage(i, title)}
          onMove={(i, delta) => void wb.movePage(i, delta)}
          onRemove={(i) => void wb.removePage(i)}
          onAdd={() => void wb.addPage()}
        />
      ) : (
        !(simple && view.page === 0 && view.examples?.some((e) => e.title === group.title)) &&
        group.pages.length > 1 && (
          <nav aria-label="Pages" className="tabs">
            {group.pages.map((page, i) => (
              <PageLink
                group={group.title}
                page={i}
                key={i}
                aria-current={view.page === i ? "page" : undefined}
                navigate={() => open(group.title, i)}
              >
                {page.title}
              </PageLink>
            ))}
          </nav>
        )
      )}
      <LessonStrip view={view} open={open} mode={mode} />
      {!locked && currentPage && currentPage.blocks.length === 0 ? (
        <EmptyWorkbench
          sources={view.sources}
          busy={wb.editBusy}
          // Building a page takes the compose tools, which the agent has at level 3.
          agentBuilds={view.level.number >= 3}
          agentRunning={agentRunning}
          onAdd={(block) => void wb.addBlock(block)}
          onDescribe={onDescribe}
        />
      ) : (
        <>
          {view.surface && (
            <Surface
              message={view.surface}
              act={act}
              placement={placement}
              editMode={wb.surfaceEditMode}
            />
          )}
          {wb.isEditing && currentPage && (
            <div className="add-block-area">
              <button
                ref={addBlockBtnRef}
                type="button"
                className="add-block-toggle"
                aria-expanded={wb.galleryOpen}
                aria-controls={galleryId}
                disabled={wb.editBusy || currentPage.blocks.length >= 12}
                onClick={() => wb.setGalleryOpen((o) => !o)}
              >
                <Plus aria-hidden="true" />
                {currentPage.blocks.length >= 12
                  ? "Page full (12 blocks)"
                  : wb.galleryOpen
                    ? "Hide block gallery"
                    : "Add block"}
              </button>
              {wb.galleryOpen && (
                <div
                  id={galleryId}
                  ref={galleryRef}
                  className="add-block-panel"
                  onKeyDown={(e) => {
                    if (e.key === "Escape") {
                      e.preventDefault();
                      e.stopPropagation();
                      wb.setGalleryOpen(false);
                      addBlockBtnRef.current?.focus();
                    }
                  }}
                >
                  <BlockGallery
                    sources={view.sources}
                    existingBlocks={currentPage.blocks}
                    busy={wb.editBusy}
                    full={currentPage.blocks.length >= 12}
                    onAdd={(block) => void wb.addBlock(block)}
                  />
                </div>
              )}
            </div>
          )}
        </>
      )}
    </main>
  );
}
