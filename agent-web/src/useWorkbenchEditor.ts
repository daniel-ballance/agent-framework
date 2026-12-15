import { limits } from "./lib/limits";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { importGroup } from "./lib/files";
import { blockLabel, firstSetting, needsSetup } from "./catalog/gallery";
import {
  uniqueWorkbenchTitle,
  type Action,
  type Block,
  type Group,
  type View,
} from "./lib/console";
import type { SurfaceEditMode } from "./Surface";

export type UndoNotice =
  | { kind: "edit"; workbench: string; message: string; previous: Group; page: number }
  | {
      kind: "duplicate";
      workbench: string;
      message: string;
      fromTitle: string | null;
      fromPage: number;
    }
  | { kind: "archive"; title: string; message: string };

type ChangeFn = (
  name: Parameters<Action>[0],
  args: Record<string, unknown>,
  onError?: (message: string) => void,
) => Promise<View | undefined>;

function uniquePageTitle(pages: Group["pages"]): string {
  const taken = new Set(pages.map((p) => p.title));
  for (let n = pages.length + 1; n < 100; n++) {
    const candidate = `Page ${n}`;
    if (!taken.has(candidate)) return candidate;
  }
  return "New page";
}

export function useWorkbenchEditor({
  view,
  change,
  act,
  setError,
  dockOnPage,
  dismissOnPhone,
  reveal,
}: {
  view: View | undefined;
  change: ChangeFn;
  act: Action;
  setError: (msg: string) => void;
  dockOnPage: () => void;
  dismissOnPhone: () => void;
  reveal: (next: View, index: number, added?: boolean) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [focusTitleOnEdit, setFocusTitleOnEdit] = useState(false);
  const [titleDraft, setTitleDraft] = useState("");
  const [editBusy, setEditBusy] = useState(false);
  const [saveReceipt, setSaveReceipt] = useState<{ text: string; key: number } | null>(null);
  const [openSettings, setOpenSettings] = useState<number | null>(null);
  const [advancedOpen, setAdvancedOpen] = useState<Record<number, boolean>>({});
  const [editFocusKey, setEditFocusKey] = useState<string | null>(null);
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [undo, setUndo] = useState<UndoNotice | null>(null);
  const [pendingDelete, setPendingDelete] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  const editBusyRef = useRef(false);
  const expectedWorkbenchRef = useRef<string | null>(null);
  const titleInputRef = useRef<HTMLInputElement>(null);

  const activeTitle = view?.group?.title ?? null;
  const activeLocked = view?.locked ?? true;
  const activePage = view?.page ?? 0;

  useEffect(() => {
    setTitleDraft(activeTitle ?? "");
  }, [activeTitle]);

  useEffect(() => {
    if (!saveReceipt) return;
    const timer = window.setTimeout(() => setSaveReceipt(null), 3500);
    return () => window.clearTimeout(timer);
  }, [saveReceipt]);

  // Reset navigation state before the new page can receive clicks. A late
  // reset from a locked page would clear the title set by Duplicate to edit.
  useLayoutEffect(() => {
    if (activeTitle === null || activeLocked) {
      setEditing(false);
      setOpenSettings(null);
      setGalleryOpen(false);
      setAdvancedOpen({});
      expectedWorkbenchRef.current = null;
      return;
    }
    if (expectedWorkbenchRef.current !== activeTitle) {
      setEditing(false);
      setOpenSettings(null);
      setGalleryOpen(false);
      setAdvancedOpen({});
      expectedWorkbenchRef.current = activeTitle;
    }
  }, [activeTitle, activeLocked]);

  useEffect(() => {
    setOpenSettings(null);
    setAdvancedOpen({});
    setGalleryOpen(false);
  }, [activePage]);

  useEffect(() => {
    if (!editing || !focusTitleOnEdit) return;
    const frame = requestAnimationFrame(() => {
      titleInputRef.current?.focus();
      titleInputRef.current?.select();
      setFocusTitleOnEdit(false);
    });
    return () => cancelAnimationFrame(frame);
  }, [editing, focusTitleOnEdit, activeTitle]);

  const confirmEdit = useCallback((message: string) => {
    setSaveReceipt({ text: message, key: Date.now() });
  }, []);

  const group = view?.group ?? null;
  const locked = view?.locked ?? true;
  const currentPage = group?.pages[activePage];
  const isEditing = editing && Boolean(group) && !locked;

  // Edits run one at a time against the latest saved definition, so a click made
  // while a rename is still saving is applied after it instead of being dropped.
  const live = useRef({ view, group, locked });
  live.current = { view, group, locked };
  const queue = useRef<Promise<unknown>>(Promise.resolve());

  function edit(job: (now: { view: View; group: Group }) => Promise<unknown>) {
    const run = queue.current.then(async () => {
      const now = live.current;
      if (now.view && now.group && !now.locked) await job({ view: now.view, group: now.group });
    });
    queue.current = run.catch(() => undefined);
    return run;
  }

  async function commitGroup(
    nextGroup: Group,
    options: {
      page?: number;
      undo?: UndoNotice;
      confirm?: string;
      focusAfter?: string;
      openBlockSettings?: number | null;
    } = {},
  ) {
    const now = live.current;
    if (!now.view || !now.group) return false;
    expectedWorkbenchRef.current = nextGroup.title;
    const next = await change("save_group", {
      group: nextGroup,
      replace: now.group.title,
      page: options.page ?? now.view.page,
    });
    if (!next) {
      expectedWorkbenchRef.current = now.group.title;
      return false;
    }
    live.current = { view: next, group: next.group, locked: next.locked };
    // Undo restores an earlier definition, so it expires once a later edit is saved.
    setUndo(options.undo ?? null);
    if (options.confirm) confirmEdit(options.confirm);
    if (options.openBlockSettings !== undefined) setOpenSettings(options.openBlockSettings);
    if (options.focusAfter) setEditFocusKey(options.focusAfter);
    return true;
  }

  async function createWorkbench() {
    if (!view || editBusyRef.current) return;
    const title = uniqueWorkbenchTitle("Untitled workbench", view);
    await queue.current;
    editBusyRef.current = true;
    setEditBusy(true);
    expectedWorkbenchRef.current = title;
    const next = await change("save_group", {
      group: { version: 1, title, pages: [{ title: "Overview", blocks: [] }] },
      replace: null,
    });
    editBusyRef.current = false;
    setEditBusy(false);
    if (next) {
      dockOnPage();
      dismissOnPhone();
      setTitleDraft(title);
      setEditing(true);
      setFocusTitleOnEdit(true);
      setOpenSettings(null);
      setGalleryOpen(false);
      setUndo(null);
      confirmEdit("Created");
    } else {
      expectedWorkbenchRef.current = group?.title ?? null;
    }
  }

  async function duplicateBuiltIn() {
    if (!view || !group || !locked || editBusyRef.current) return;
    const fromTitle = group.title;
    const fromPage = view.page;
    const title = uniqueWorkbenchTitle(`${fromTitle} copy`, view);
    const copy: Group = { ...structuredClone(group), title };
    await queue.current;
    editBusyRef.current = true;
    setEditBusy(true);
    expectedWorkbenchRef.current = title;
    const next = await change("save_group", { group: copy, replace: null, page: fromPage });
    editBusyRef.current = false;
    setEditBusy(false);
    if (next) {
      dockOnPage();
      dismissOnPhone();
      setTitleDraft(title);
      setEditing(true);
      setFocusTitleOnEdit(true);
      setOpenSettings(null);
      setGalleryOpen(false);
      setUndo({
        kind: "duplicate",
        workbench: title,
        message: `Duplicated “${fromTitle}”`,
        fromTitle,
        fromPage,
      });
      confirmEdit("Saved copy");
    } else {
      expectedWorkbenchRef.current = group.title;
    }
  }

  async function importFile(source: File) {
    if (!view) return;
    try {
      const imported = await importGroup(source, view.sources);
      const title = uniqueWorkbenchTitle(imported.title, view);
      const fromTitle = view.group?.title ?? null;
      const fromPage = view.page;
      await queue.current;
      editBusyRef.current = true;
      setEditBusy(true);
      expectedWorkbenchRef.current = title;
      const next = await change("save_group", {
        group: { ...imported, title },
        replace: null,
      });
      editBusyRef.current = false;
      setEditBusy(false);
      if (next) {
        dockOnPage();
        dismissOnPhone();
        setTitleDraft(title);
        setEditing(true);
        setFocusTitleOnEdit(false);
        setUndo({
          kind: "duplicate",
          workbench: title,
          message: `Imported “${title}”`,
          fromTitle,
          fromPage,
        });
        confirmEdit("Imported");
      } else {
        expectedWorkbenchRef.current = group?.title ?? null;
      }
    } catch (error) {
      editBusyRef.current = false;
      setEditBusy(false);
      setError(
        error instanceof Error && !(error instanceof SyntaxError)
          ? error.message
          : "Choose a valid workbench JSON export.",
      );
    }
  }

  async function promoteNew(block: Block): Promise<boolean> {
    if (!view || editBusyRef.current) return false;
    const title = uniqueWorkbenchTitle("Untitled workbench", view);
    await queue.current;
    editBusyRef.current = true;
    setEditBusy(true);
    expectedWorkbenchRef.current = title;
    const next = await change("save_group", {
      group: { version: 1, title, pages: [{ title: "Overview", blocks: [block] }] },
      replace: null,
    });
    editBusyRef.current = false;
    setEditBusy(false);
    if (!next) {
      expectedWorkbenchRef.current = group?.title ?? null;
      return false;
    }
    setTitleDraft(title);
    setEditing(true);
    setFocusTitleOnEdit(true);
    setOpenSettings(null);
    setGalleryOpen(false);
    setUndo(null);
    reveal(next, 0, true);
    confirmEdit("Created");
    return true;
  }

  async function duplicateAndAdd(block: Block): Promise<boolean> {
    if (!view || !group || !locked || editBusyRef.current) return false;
    const fromTitle = group.title;
    const fromPage = view.page;
    const title = uniqueWorkbenchTitle(`${fromTitle} copy`, view);
    const copy: Group = { ...structuredClone(group), title };
    const targetPage = copy.pages[fromPage];
    if (!targetPage || targetPage.blocks.length >= limits.blocks) return false;
    targetPage.blocks.push(block);
    const addedIndex = targetPage.blocks.length - 1;
    await queue.current;
    editBusyRef.current = true;
    setEditBusy(true);
    expectedWorkbenchRef.current = title;
    const next = await change("save_group", { group: copy, replace: null, page: fromPage });
    editBusyRef.current = false;
    setEditBusy(false);
    if (!next) {
      expectedWorkbenchRef.current = group.title;
      return false;
    }
    setTitleDraft(title);
    setEditing(true);
    setFocusTitleOnEdit(false);
    setOpenSettings(null);
    setGalleryOpen(false);
    setUndo({
      kind: "duplicate",
      workbench: title,
      message: `Duplicated “${fromTitle}” and added ${blockLabel(block)}`,
      fromTitle,
      fromPage,
    });
    reveal(next, addedIndex, true);
    confirmEdit("Saved copy");
    return true;
  }

  function commitWorkbenchTitle() {
    const trimmed = titleDraft.trim();
    return edit(async ({ group }) => {
      if (!trimmed) return setTitleDraft(group.title);
      if (trimmed === group.title) return;
      const renamed = { ...structuredClone(group), title: trimmed };
      if (!(await commitGroup(renamed, { confirm: "Renamed" }))) setTitleDraft(group.title);
    });
  }

  function addBlock(block: Block) {
    setEditing(true);
    setGalleryOpen(false);
    return edit(async ({ view, group }) => {
      const updated = structuredClone(group);
      const blocks = updated.pages[view.page]?.blocks;
      if (!blocks || blocks.length >= limits.blocks) return;
      blocks.push(block);
      const newIndex = blocks.length - 1;
      // The gallery entry says whether a new block starts in its settings.
      const setup = needsSetup(block.component);
      const field = setup
        ? firstSetting(block.component, Boolean(view.sources[block.component]))
        : "settings";
      await commitGroup(updated, {
        confirm: `Added ${blockLabel(block)}`,
        openBlockSettings: setup ? newIndex : null,
        focusAfter: `block-${newIndex}-${field}`,
      });
    });
  }

  function moveBlock(index: number, delta: -1 | 1) {
    return edit(async ({ view, group }) => {
      const updated = structuredClone(group);
      const blocks = updated.pages[view.page]?.blocks;
      const target = index + delta;
      if (!blocks || target < 0 || target >= blocks.length) return;
      const [moved] = blocks.splice(index, 1);
      blocks.splice(target, 0, moved!);
      const edge = delta < 0 ? target === 0 : target === blocks.length - 1;
      await commitGroup(updated, {
        confirm: `Moved ${blockLabel(moved!)}`,
        openBlockSettings:
          openSettings === index ? target : openSettings === target ? index : openSettings,
        focusAfter: `block-${target}-${delta < 0 === edge ? "down" : "up"}`,
      });
    });
  }

  function removeBlock(index: number) {
    return edit(async ({ view, group }) => {
      const updated = structuredClone(group);
      const [removed] = updated.pages[view.page]?.blocks.splice(index, 1) ?? [];
      if (!removed) return;
      const remaining = updated.pages[view.page]!.blocks.length;
      await commitGroup(updated, {
        undo: {
          kind: "edit",
          workbench: group.title,
          message: `Removed ${blockLabel(removed)}`,
          previous: group,
          page: view.page,
        },
        confirm: "Saved",
        openBlockSettings: null,
        focusAfter: remaining > 0 ? `block-${Math.min(index, remaining - 1)}-settings` : undefined,
      });
    });
  }

  function updateBlock(index: number, patch: Partial<Block>, focusAfter?: string) {
    return edit(async ({ view, group }) => {
      const updated = structuredClone(group);
      const block = updated.pages[view.page]?.blocks[index];
      if (!block) return;
      Object.assign(block, patch);
      await commitGroup(updated, { confirm: "Saved", focusAfter });
    });
  }

  function addPage() {
    return edit(async ({ group }) => {
      if (group.pages.length >= limits.pages) return;
      const updated = structuredClone(group);
      const title = uniquePageTitle(updated.pages);
      updated.pages.push({ title, blocks: [] });
      await commitGroup(updated, {
        page: updated.pages.length - 1,
        confirm: `Added ${title}`,
        openBlockSettings: null,
      });
    });
  }

  function renamePage(index: number, title: string) {
    return edit(async ({ group }) => {
      const updated = structuredClone(group);
      const page = updated.pages[index];
      if (!page || page.title === title) return;
      page.title = title;
      await commitGroup(updated, { page: index, confirm: "Renamed page" });
    });
  }

  function movePage(index: number, delta: -1 | 1) {
    return edit(async ({ group }) => {
      const target = index + delta;
      if (target < 0 || target >= group.pages.length) return;
      const updated = structuredClone(group);
      const [moved] = updated.pages.splice(index, 1);
      updated.pages.splice(target, 0, moved!);
      await commitGroup(updated, { page: target, confirm: `Moved ${moved!.title}` });
    });
  }

  function removePage(index: number) {
    return edit(async ({ group }) => {
      if (group.pages.length <= 1) return;
      const updated = structuredClone(group);
      const [removed] = updated.pages.splice(index, 1);
      if (!removed) return;
      await commitGroup(updated, {
        page: Math.min(index, updated.pages.length - 1),
        undo: {
          kind: "edit",
          workbench: group.title,
          message: `Removed page “${removed.title}”`,
          previous: group,
          page: index,
        },
        confirm: "Saved",
        openBlockSettings: null,
      });
    });
  }

  async function restore(title: string) {
    if (await act("restore_group", { title })) {
      setUndo(null);
      dockOnPage();
      dismissOnPhone();
    }
  }

  async function archiveActive() {
    if (!group) return;
    await queue.current;
    const title = live.current.group?.title ?? group.title;
    if (await act("archive_group", { title })) {
      setEditing(false);
      setUndo({ kind: "archive", title, message: `Archived ${title}` });
    }
  }

  async function runUndo() {
    if (!undo || editBusyRef.current) return;
    if (undo.kind === "archive") {
      await restore(undo.title);
      return;
    }
    if (undo.kind === "edit") {
      const { previous, page } = undo;
      await edit(() =>
        commitGroup(previous, { page, confirm: "Restored", openBlockSettings: null }),
      );
      return;
    }
    await queue.current;
    editBusyRef.current = true;
    setEditBusy(true);
    const { workbench, fromTitle, fromPage } = undo;
    const archivedView = await change("archive_group", { title: workbench });
    if (archivedView) {
      // Deleting lands wherever the server chooses. Go back to where the copy was made.
      const landed = await change("delete_group", { title: workbench });
      if (landed?.group?.title !== fromTitle || landed.page !== fromPage) {
        await change("open_page", { title: fromTitle, page: fromPage });
      }
      setEditing(false);
      setUndo(null);
      confirmEdit("Undone");
    }
    editBusyRef.current = false;
    setEditBusy(false);
  }

  async function confirmDeleteArchived() {
    if (!pendingDelete || deleting) return;
    const target = pendingDelete;
    setDeleting(true);
    const next = await change("delete_group", { title: target });
    setDeleting(false);
    if (next) {
      if (undo?.kind === "archive" && undo.title === target) setUndo(null);
      setPendingDelete(null);
      confirmEdit(`Deleted “${target}”`);
    }
  }

  function startEditing() {
    if (!group || locked) return;
    expectedWorkbenchRef.current = group.title;
    setEditing(true);
  }

  async function finishEditing() {
    await commitWorkbenchTitle();
    setEditing(false);
    setOpenSettings(null);
    setGalleryOpen(false);
  }

  function onNavigate(title: string | null) {
    if (title !== group?.title) {
      setEditing(false);
      expectedWorkbenchRef.current = title;
    }
  }

  const visibleUndo =
    view &&
    undo &&
    ((undo.kind === "archive" && view.archived?.includes(undo.title)) ||
      (undo.kind === "edit" && group?.title === undo.workbench) ||
      (undo.kind === "duplicate" && group?.title === undo.workbench))
      ? undo
      : null;

  const surfaceEditMode: SurfaceEditMode | undefined =
    view && isEditing && currentPage
      ? {
          blocks: currentPage.blocks,
          sources: view.sources,
          layers: view.layers,
          busy: editBusy,
          openSettings,
          advancedOpen,
          focusKey: editFocusKey,
          onFocusHandled: () => setEditFocusKey(null),
          onToggleSettings: (index, focusAfter) => {
            setOpenSettings(index);
            if (focusAfter) setEditFocusKey(focusAfter);
          },
          onToggleAdvanced: (index, open) =>
            setAdvancedOpen((prev) => (prev[index] === open ? prev : { ...prev, [index]: open })),
          onMove: (index, delta) => void moveBlock(index, delta),
          onRemove: (index) => void removeBlock(index),
          onUpdate: (index, patch, focusAfter) => void updateBlock(index, patch, focusAfter),
        }
      : undefined;

  return {
    isEditing,
    editBusy,
    titleDraft,
    setTitleDraft,
    titleInputRef,
    saveReceipt,
    galleryOpen,
    setGalleryOpen,
    visibleUndo,
    dismissUndo: () => setUndo(null),
    pendingDelete,
    setPendingDelete,
    deleting,
    surfaceEditMode,
    createWorkbench,
    duplicateBuiltIn,
    importFile,
    promoteNew,
    duplicateAndAdd,
    commitWorkbenchTitle,
    addBlock,
    addPage,
    renamePage,
    movePage,
    removePage,
    restore,
    archiveActive,
    runUndo,
    confirmDeleteArchived,
    startEditing,
    finishEditing,
    onNavigate,
  };
}
