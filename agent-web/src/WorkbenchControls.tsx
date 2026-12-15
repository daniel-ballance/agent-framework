import { limits } from "./lib/limits";
import { Experience, TaskHome, LessonStrip } from "./Modes";
import { useContext, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Check, Trash2, X } from "lucide-react";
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
          {agentBuilds
            ? "The agent can add live blocks to this page."
            : "Pick blocks below to build this page."}
        </p>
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
        <footer className="panel-actions">
          <button type="submit" disabled={!agentBuilds || agentRunning || !prompt.trim()}>
            Ask Agent
          </button>
        </footer>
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
}: {
  pages: Group["pages"];
  activePage: number;
  busy: boolean;
  onSelect: (index: number) => void;
  onRename: (index: number, title: string) => void;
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
              maxLength={limits.title}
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
    if (!wb.galleryOpen) return;
    galleryRef.current?.querySelector("button")?.focus({ preventScroll: true });
    galleryRef.current?.scrollIntoView?.({ block: "start" });
  }, [wb.galleryOpen]);
  // A new destination starts at the top. Editing and reveals keep their place.
  const mainRef = useRef<HTMLDivElement>(null);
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
    <main className="workbench">
      <div ref={mainRef} className="workbench-page">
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
              maxLength={limits.title}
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
        {wb.isEditing ? (
          <EditPageBar
            pages={group.pages}
            activePage={view.page}
            busy={wb.editBusy}
            onSelect={(i) => open(group.title, i)}
            onRename={(i, title) => void wb.renamePage(i, title)}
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
              <section className="add-block-area">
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
                      full={currentPage.blocks.length >= limits.blocks}
                      onAdd={(block) => void wb.addBlock(block)}
                    />
                  </div>
                )}
                <footer className="panel-actions">
                  <button
                    ref={addBlockBtnRef}
                    type="button"
                    className="add-block-toggle"
                    aria-expanded={wb.galleryOpen}
                    aria-controls={galleryId}
                    disabled={wb.editBusy || currentPage.blocks.length >= limits.blocks}
                    onClick={() => wb.setGalleryOpen((o) => !o)}
                  >
                    {currentPage.blocks.length >= limits.blocks
                      ? "Page full (" + limits.blocks + " blocks)"
                      : wb.galleryOpen
                        ? "Hide block gallery"
                        : "Add block"}
                  </button>
                </footer>
              </section>
            )}
          </>
        )}
      </div>
      {mode === "Build it" && (
        <footer className="workbench-actions panel-actions">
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
          {locked && <small>Built-in</small>}
          {wb.isEditing && currentPage && (
            <div className="page-actions" role="group" aria-label="Page actions">
              {group.pages.length > 1 && (
                <>
                  <button
                    type="button"
                    aria-label={`Move page ${currentPage.title} left`}
                    disabled={wb.editBusy || view.page === 0}
                    onClick={() => void wb.movePage(view.page, -1)}
                  >
                    <ArrowLeft aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Move page ${currentPage.title} right`}
                    disabled={wb.editBusy || view.page === group.pages.length - 1}
                    onClick={() => void wb.movePage(view.page, 1)}
                  >
                    <ArrowRight aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Remove page ${currentPage.title}`}
                    disabled={wb.editBusy}
                    onClick={() => void wb.removePage(view.page)}
                  >
                    <Trash2 aria-hidden="true" />
                  </button>
                </>
              )}
              <button
                type="button"
                disabled={wb.editBusy || group.pages.length >= limits.pages}
                onClick={() => void wb.addPage()}
              >
                Add page
              </button>
            </div>
          )}
          {!wb.visibleUndo && wb.saveReceipt && (
            <span key={wb.saveReceipt.key} className="save-receipt" role="status">
              <Check aria-hidden="true" />
              {wb.saveReceipt.text}
            </span>
          )}
          {locked ? (
            <button type="button" disabled={wb.editBusy} onClick={() => void wb.duplicateBuiltIn()}>
              Duplicate to edit
            </button>
          ) : wb.isEditing ? (
            <button type="button" disabled={wb.editBusy} onClick={() => void wb.finishEditing()}>
              Done
            </button>
          ) : (
            <button type="button" onClick={wb.startEditing}>
              Edit
            </button>
          )}
          {!locked && (
            <GroupActions key={group.title} group={group} archive={() => void wb.archiveActive()} />
          )}
        </footer>
      )}
    </main>
  );
}
