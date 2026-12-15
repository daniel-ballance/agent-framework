import { limits } from "./lib/limits";
/**
 * Renders one A2UI surface: the page layout, plus the edit chrome around blocks.
 *
 * The server sends a complete `createSurface` message (agent_core.surface). The
 * block renderers live in catalog/; this file owns the column that holds them,
 * the per-block edit bar, and the rule for when to rebuild versus update.
 */
import {
  createContext,
  type ReactNode,
  useContext,
  useId,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import {
  A2uiSurface,
  createComponentImplementation,
  type ReactCatalogComponent,
} from "@a2ui/react";
import { Catalog, CommonSchemas, MessageProcessor, STRICT_VALIDATION } from "@a2ui/web_core/v1_0";
import { z } from "zod";
import { ArrowDown, ArrowUp, SlidersHorizontal, Trash2 } from "lucide-react";
import { PrimitiveSettings } from "./PrimitiveSettings";
import { components, isPrimitive } from "./catalog";
import { blockLabel, blockSettings, CATALOG_ID, firstSetting } from "./catalog/gallery";
import { Actions } from "./catalog/shared";
import { Place } from "./catalog/state";
import { layoutKey, type Action, type Block, type View } from "./lib/console";

export type Placement = { surfaceId: string; index: number; message: string };
export type SurfaceEditMode = {
  blocks: Block[];
  sources: View["sources"];
  layers: View["layers"];
  busy: boolean;
  openSettings: number | null;
  advancedOpen: Record<number, boolean>;
  focusKey: string | null;
  onFocusHandled: () => void;
  onToggleSettings: (index: number | null, focusAfter?: string) => void;
  onToggleAdvanced: (index: number, open: boolean) => void;
  onMove: (index: number, delta: -1 | 1) => void;
  onRemove: (index: number) => void;
  onUpdate: (index: number, patch: Partial<Block>, focusAfter?: string) => void;
};
const Target = createContext<Placement | undefined>(undefined);
const EditMode = createContext<SurfaceEditMode | undefined>(undefined);
// A chat card reuses this layout. Its blocks have no position on the page.
const OnPage = createContext(true);

function BlockSettings({
  id,
  index,
  block,
  editMode,
}: {
  id: string;
  index: number;
  block: Block;
  editMode: SurfaceEditMode;
}) {
  const fieldId = useId();
  const notifyId = useId();
  // The server names the datasets a block type can show. The gallery entry
  // declares every other setting, so nothing here depends on a block's name.
  const datasets = editMode.sources[block.component];
  const settings = blockSettings(block.component);
  const [noteText, setNoteText] = useState(block.text);
  useEffect(() => {
    setNoteText(block.text);
  }, [block.text]);

  function commitNote() {
    if (noteText !== block.text) {
      editMode.onUpdate(index, { text: noteText });
    }
  }

  return (
    <div
      id={id}
      className="block-config"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          setNoteText(block.text);
          editMode.onToggleSettings(null, `block-${index}-settings`);
        }
      }}
    >
      {isPrimitive(block.component) && settings.length > 0 && (
        <PrimitiveSettings
          key={JSON.stringify(block)}
          item={{ component: block.component, text: block.text, children: block.children }}
          index={index}
          busy={editMode.busy}
          save={(patch) => editMode.onUpdate(index, patch, `block-${index}-settings`)}
        />
      )}
      {!isPrimitive(block.component) && settings.includes("text") && (
        <div className="block-config-note">
          <label htmlFor={fieldId + "-note"}>Note text</label>
          <textarea
            id={fieldId + "-note"}
            data-edit-focus={`block-${index}-note`}
            rows={5}
            maxLength={limits.note}
            placeholder="Write an explanation or note (supports ## headings, - lists, `code`, **bold**, > callouts)…"
            value={noteText}
            onChange={(e) => setNoteText(e.target.value)}
            onBlur={commitNote}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                e.preventDefault();
                commitNote();
              }
            }}
          />
          <footer className="block-config-note-bar">
            <small>
              {Array.from(noteText).length}/{limits.note}
            </small>
            <button
              type="button"
              disabled={editMode.busy}
              onClick={() => {
                commitNote();
                editMode.onToggleSettings(null, `block-${index}-settings`);
              }}
            >
              Done
            </button>
          </footer>
        </div>
      )}
      {datasets && (
        <div className="block-config-field">
          <label htmlFor={fieldId + "-dataset"}>Dataset</label>
          <select
            id={fieldId + "-dataset"}
            data-edit-focus={`block-${index}-dataset`}
            disabled={editMode.busy}
            value={block.dataset ?? ""}
            onChange={(e) =>
              editMode.onUpdate(index, { dataset: e.target.value }, `block-${index}-dataset`)
            }
          >
            {datasets.map((dataset) => (
              <option key={dataset} value={dataset}>
                {dataset}
              </option>
            ))}
          </select>
        </div>
      )}
      {settings.includes("layer") && (
        <div className="block-config-field">
          <label htmlFor={fieldId + "-layer"}>Starting filter</label>
          <select
            id={fieldId + "-layer"}
            name="layer"
            data-edit-focus={`block-${index}-layer`}
            disabled={editMode.busy}
            value={block.layer ?? ""}
            onChange={(e) =>
              editMode.onUpdate(index, { layer: e.target.value || null }, `block-${index}-layer`)
            }
          >
            <option value="">Follow page</option>
            <option value="All">All layers</option>
            {editMode.layers.map((layer) => (
              <option key={layer} value={layer}>
                {layer}
              </option>
            ))}
          </select>
        </div>
      )}
      {settings.includes("notify") && (
        <details
          className="advanced-disclosure"
          open={!!editMode.advancedOpen[index]}
          onToggle={(e) => editMode.onToggleAdvanced(index, e.currentTarget.open)}
        >
          <summary>Advanced</summary>
          <div className="advanced-body">
            <label htmlFor={notifyId}>Agent notification</label>
            <select
              id={notifyId}
              data-edit-focus={`block-${index}-notify`}
              disabled={editMode.busy}
              value={block.notify}
              onChange={(e) =>
                editMode.onUpdate(
                  index,
                  { notify: e.target.value as Block["notify"] },
                  `block-${index}-notify`,
                )
              }
            >
              <option value="stage">Stage activity</option>
              <option value="wake">Wake agent</option>
            </select>
            <p className="field-hint">
              Stage records activity for your next turn. Wake starts an agent reply when enabled.
            </p>
          </div>
        </details>
      )}
      {!datasets && settings.length === 0 && (
        <p className="field-hint">This block has no settings.</p>
      )}
    </div>
  );
}

function BlockSlot({ index, children }: { index: number; children: ReactNode }) {
  const placement = useContext(Target);
  const editMode = useContext(EditMode);
  const onPage = useContext(OnPage);
  const configId = useId();
  const ref = useRef<HTMLDivElement>(null);
  const active = placement?.index === index;
  useEffect(() => {
    if (!active) return;
    const node = ref.current;
    node?.focus({ preventScroll: true });
    node?.scrollIntoView({ block: "start", behavior: "instant" });
  }, [active, placement]);
  const block = editMode?.blocks[index];
  const label = block ? blockLabel(block) : "";
  const settingsOpen = editMode?.openSettings === index;
  useEffect(() => {
    if (!editMode?.focusKey || editMode.busy) return;
    const target = ref.current?.querySelector<HTMLElement>(
      `[data-edit-focus="${editMode.focusKey}"]`,
    );
    if (target && !target.hasAttribute("disabled")) {
      target.focus({ preventScroll: true });
      target.scrollIntoView?.({ block: "nearest" });
      editMode.onFocusHandled();
    }
  }, [editMode, settingsOpen]);
  return (
    <div
      ref={ref}
      className={block ? "block-slot block-frame" : "block-slot"}
      tabIndex={-1}
      data-revealed={active || undefined}
    >
      {active && (
        <div role="status" className="placement">
          {placement.message}
        </div>
      )}
      <Place value={onPage ? index : null}>{children}</Place>
      {block && editMode && settingsOpen && (
        <BlockSettings id={configId} index={index} block={block} editMode={editMode} />
      )}
      {block && editMode && (
        <footer className="block-bar" aria-label={`Edit ${label}`}>
          <small>Block {index + 1}</small>
          {block.layer && <small>Filter · {block.layer}</small>}
          {block.notify === "wake" && <small className="block-badge wake">Wake</small>}
          <div className="block-bar-actions">
            <button
              type="button"
              data-edit-focus={`block-${index}-up`}
              aria-label={`Move ${label} up`}
              disabled={editMode.busy || index === 0}
              onClick={() => editMode.onMove(index, -1)}
            >
              <ArrowUp aria-hidden="true" />
            </button>
            <button
              type="button"
              data-edit-focus={`block-${index}-down`}
              aria-label={`Move ${label} down`}
              disabled={editMode.busy || index === editMode.blocks.length - 1}
              onClick={() => editMode.onMove(index, 1)}
            >
              <ArrowDown aria-hidden="true" />
            </button>
            <button
              type="button"
              data-edit-focus={`block-${index}-settings`}
              aria-expanded={settingsOpen}
              aria-controls={configId}
              aria-label={`Settings for ${label}`}
              onClick={() => {
                const firstField = firstSetting(
                  block.component,
                  Boolean(editMode.sources[block.component]),
                );
                editMode.onToggleSettings(
                  settingsOpen ? null : index,
                  settingsOpen ? undefined : `block-${index}-${firstField}`,
                );
              }}
            >
              <SlidersHorizontal aria-hidden="true" />
              <span>Settings</span>
            </button>
            <button
              type="button"
              data-edit-focus={`block-${index}-remove`}
              aria-label={`Remove ${label}`}
              disabled={editMode.busy}
              onClick={() => editMode.onRemove(index)}
            >
              <Trash2 aria-hidden="true" />
            </button>
          </div>
        </footer>
      )}
    </div>
  );
}

const workbench = createComponentImplementation(
  {
    name: "Workbench",
    schema: z.object({ children: CommonSchemas.ChildList }),
    allowedParents: ["Surface"],
    metadata: {
      extensions: {
        fieldwork: {
          binding: "Child ids",
          actions: {},
          description: "Root layout. Wraps each block in edit controls.",
        },
      },
    },
  },
  ({ props, buildChild }) => (
    <div className="stack">
      {props.children.map((child, index) => {
        const { id, basePath } =
          typeof child === "string" ? { id: child, basePath: undefined } : child;
        return (
          <BlockSlot key={id} index={index}>
            {buildChild(id, basePath)}
          </BlockSlot>
        );
      })}
    </div>
  ),
);

export function createCatalog(blocks: ReactCatalogComponent[]) {
  const layout = { ...workbench, allowedChildren: blocks.map((block) => block.name) };
  return new Catalog<ReactCatalogComponent>(CATALOG_ID, "1.0", [layout, ...blocks], [], {
    schemaId: CATALOG_ID,
  });
}

export const catalog = createCatalog(components);

type SurfaceMessage = NonNullable<View["surface"]>;
export function createProcessor(registered = catalog, message?: SurfaceMessage) {
  const initial = structuredClone(message?.createSurface.dataModel?.inputs);
  const processor = new MessageProcessor(
    [registered],
    ({ name, surfaceId }) => {
      if (name === "resetInputs" && initial) {
        processor.model.surfacesMap
          .get(surfaceId)
          ?.dataModel.set("/inputs", structuredClone(initial));
      }
    },
    { validationConfig: STRICT_VALIDATION },
  );
  return processor;
}

function process(message: SurfaceMessage) {
  const processor = createProcessor(catalog, message);
  processor.processMessages(message);
  const surface = processor.model.surfacesMap.get(message.createSurface.surfaceId);
  if (!surface) throw new Error("Invalid workbench surface");
  return {
    processor,
    surface,
    layout: layoutKey(message),
    graph: JSON.stringify(message.createSurface.components),
  };
}

export function Surface({
  message,
  act,
  placement,
  editMode,
  card = false,
}: {
  message: SurfaceMessage;
  act: Action;
  placement?: Placement;
  editMode?: SurfaceEditMode;
  card?: boolean;
}) {
  const active = useRef<ReturnType<typeof process> | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [surface, setSurface] = useState<ReturnType<typeof process>["surface"]>();
  useEffect(
    () => () => {
      active.current?.processor.dispose();
      active.current = null;
    },
    [],
  );
  useLayoutEffect(() => {
    const { dataModel, components } = message.createSurface;
    // Each independent snapshot can be played as-is. Preserve the mounted
    // instance and its focus only when the entire component graph matches.
    if (
      active.current &&
      active.current.layout === layoutKey(message) &&
      active.current.graph === JSON.stringify(components)
    ) {
      const surfaceId = active.current.surface.id;
      const inputs = active.current.surface.dataModel.get("/inputs");
      active.current.processor.processMessages({
        version: "1.0",
        updateDataModel: {
          surfaceId,
          path: "/",
          value: inputs ? { ...dataModel, inputs } : dataModel,
        },
      });
      return;
    }
    active.current?.processor.dispose();
    active.current = process(message);
    setSurface(active.current.surface);
  }, [message]);
  const activeEditMode =
    editMode && surface && active.current?.layout === layoutKey(message)
      ? editMode
      : editMode
        ? { ...editMode, focusKey: null }
        : undefined;
  return (
    <Actions value={act}>
      <EditMode value={activeEditMode}>
        <Target
          value={placement?.surfaceId === message.createSurface.surfaceId ? placement : undefined}
        >
          <OnPage value={!card}>
            <div ref={containerRef}>
              {surface && <A2uiSurface key={surface.id} surface={surface} />}
            </div>
          </OnPage>
        </Target>
      </EditMode>
    </Actions>
  );
}
