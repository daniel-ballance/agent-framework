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
import { A2uiSurface, createComponentImplementation } from "@a2ui/react";
import { Catalog, CommonSchemas, MessageProcessor } from "@a2ui/web_core/v1_0";
import { z } from "zod";
import {
  ArrowDown,
  ArrowUp,
  CircleCheck,
  Layers as LayersIcon,
  SlidersHorizontal,
  Trash2,
  Wrench,
} from "lucide-react";
import { Report } from "./Report";
import { blockLabel, type Action, type Block, type View } from "./lib/console";
import { parseNote, type NoteInline } from "./lib/note";

const Actions = createContext<Action>(async () => false);
const stack = z.object({
  rows: z.array(
    z.object({ name: z.string(), layer: z.string(), role: z.string(), stage: z.string() }),
  ),
  selected: z.string().nullable(),
  runtime: z.number(),
  layer: z.string(),
  counts: z.record(z.number()),
});
const schema = z.object({
  data: CommonSchemas.DynamicValue,
  notify: z.enum(["wake", "stage"]),
  text: z.string(),
  scope: z.number().int().optional(),
});
export type Placement = { surfaceId: string; index: number; message: string };
export type SurfaceEditMode = {
  blocks: Block[];
  datasets: string[];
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
      {block.component === "Note" && (
        <div className="block-config-note">
          <label htmlFor={fieldId}>Note text</label>
          <textarea
            id={fieldId}
            data-edit-focus={`block-${index}-note`}
            rows={5}
            maxLength={4000}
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
          <div className="block-config-note-bar">
            <small>{noteText.length}/4000</small>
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
          </div>
        </div>
      )}
      {block.component === "Records" && (
        <div className="block-config-field">
          <label htmlFor={fieldId}>Dataset</label>
          <select
            id={fieldId}
            data-edit-focus={`block-${index}-dataset`}
            disabled={editMode.busy}
            value={block.dataset ?? ""}
            onChange={(e) =>
              editMode.onUpdate(index, { dataset: e.target.value }, `block-${index}-dataset`)
            }
          >
            {editMode.datasets.map((dataset) => (
              <option key={dataset} value={dataset}>
                {dataset}
              </option>
            ))}
          </select>
        </div>
      )}
      {block.component !== "Note" && block.component !== "Records" && (
        <div className="block-config-field">
          <label htmlFor={fieldId}>Starting filter</label>
          <select
            id={fieldId}
            name="layer"
            data-edit-focus={`block-${index}-layer`}
            disabled={editMode.busy}
            value={block.layer ?? ""}
            onChange={(e) =>
              editMode.onUpdate(
                index,
                { layer: (e.target.value || null) as Block["layer"] },
                `block-${index}-layer`,
              )
            }
          >
            <option value="">Follow page</option>
            <option value="All">All layers</option>
            <option value="Protocols">Protocols</option>
            <option value="Python">Python</option>
            <option value="Web">Web</option>
          </select>
        </div>
      )}
      {(block.component === "StackTable" ||
        block.component === "Layers" ||
        block.component === "Records") && (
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
    </div>
  );
}

function BlockSlot({ index, children }: { index: number; children: ReactNode }) {
  const placement = useContext(Target);
  const editMode = useContext(EditMode);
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
      {block && editMode && (
        <div className="block-bar">
          <span className="block-title">{label}</span>
          {block.layer && <small className="block-badge">{block.layer}</small>}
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
              onClick={() => editMode.onToggleSettings(settingsOpen ? null : index)}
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
        </div>
      )}
      {block && editMode && settingsOpen && (
        <BlockSettings id={configId} index={index} block={block} editMode={editMode} />
      )}
      {children}
    </div>
  );
}

const column = createComponentImplementation(
  {
    name: "Column",
    schema: z.object({ children: CommonSchemas.ChildList }),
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

const summary = createComponentImplementation({ name: "Summary", schema }, ({ props }) => {
  const { rows, runtime, layer } = stack.parse(props.data);
  return (
    <>
      {layer !== "All" && <small className="scope-label">{layer} stack</small>}
      <section className="metrics">
        <div>
          <LayersIcon aria-hidden="true" />
          Technologies<strong>{rows.length}</strong>
        </div>
        <div>
          <CircleCheck color="#00876b" aria-hidden="true" />
          Runtime<strong>{runtime}</strong>
        </div>
        <div>
          <Wrench color="#c87918" aria-hidden="true" />
          Tooling<strong>{rows.length - runtime}</strong>
        </div>
      </section>
    </>
  );
});
const layers = createComponentImplementation({ name: "Layers", schema }, ({ props }) => {
  const scope = props.scope === undefined ? {} : { scope: props.scope };
  const { counts, layer } = stack.parse(props.data);
  const act = useContext(Actions);
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  return (
    <section className="card">
      <h2>
        Stack layers <small>{layer === "All" ? "All technologies" : layer + " selected"}</small>
      </h2>
      <div className="platforms">
        {Object.entries(counts).map(([name, count]) => (
          <button
            key={name}
            aria-pressed={name === layer}
            onClick={() =>
              void act(
                "filter_stack",
                { ...scope, layer: layer === name ? "All" : name },
                props.notify,
              )
            }
          >
            {name}
            <b>{count}</b>
            <span>
              <i style={{ width: (count / total) * 100 + "%" }} />
            </span>
          </button>
        ))}
      </div>
    </section>
  );
});
const table = createComponentImplementation({ name: "StackTable", schema }, ({ props }) => {
  const captionId = useId();
  const scope = props.scope === undefined ? {} : { scope: props.scope };
  const { rows, selected, layer } = stack.parse(props.data);
  const act = useContext(Actions);
  return (
    <section className="card grid">
      <h2>
        Technology catalog <small role="status">{rows.length} results</small>
        <select
          aria-label="Stack layer"
          value={layer}
          onChange={(e) =>
            void act("filter_stack", { ...scope, layer: e.target.value }, props.notify)
          }
        >
          {["All", "Protocols", "Python", "Web"].map((item) => (
            <option key={item} value={item}>
              {item === "All" ? "All layers" : item}
            </option>
          ))}
        </select>
      </h2>
      <div className="table-scroll" role="region" tabIndex={0} aria-labelledby={captionId}>
        <table>
          <caption className="sr-only" id={captionId}>
            {layer} stack technologies
          </caption>
          <thead>
            <tr>
              <th scope="col">Technology</th>
              <th scope="col">Layer</th>
              <th scope="col">Role</th>
              <th scope="col">Stage</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.name} className={row.name === selected ? "selected" : ""}>
                <th scope="row">
                  <button
                    aria-pressed={row.name === selected}
                    onClick={() =>
                      void act(
                        "select_technology",
                        { ...scope, name: row.name === selected ? null : row.name },
                        props.notify,
                      )
                    }
                  >
                    {row.name}
                  </button>
                </th>
                <td data-label="Layer">{row.layer}</td>
                <td data-label="Role">{row.role}</td>
                <td data-label="Stage">
                  <span className={row.stage}>{row.stage}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
});
const records = createComponentImplementation({ name: "Records", schema }, ({ props }) => (
  <Report data={props.data} act={useContext(Actions)} notify={props.notify} />
));
function renderInlines(inlines: NoteInline[]) {
  return inlines.map((part, i) => {
    if (part.kind === "code") return <code key={i}>{part.value}</code>;
    if (part.kind === "strong") return <strong key={i}>{part.value}</strong>;
    return part.value;
  });
}

const note = createComponentImplementation({ name: "Note", schema }, ({ props }) => {
  if (!props.text.trim()) {
    return <section className="card note empty-note">Empty note</section>;
  }
  const nodes = parseNote(props.text);
  return (
    <section className="card note">
      {nodes.map((node, i) => {
        if (node.kind === "heading") {
          return node.level === 2 ? (
            <h2 key={i}>{renderInlines(node.inlines)}</h2>
          ) : (
            <h3 key={i}>{renderInlines(node.inlines)}</h3>
          );
        }
        if (node.kind === "list") {
          return (
            <ul key={i}>
              {node.items.map((item, j) => (
                <li key={j}>{renderInlines(item)}</li>
              ))}
            </ul>
          );
        }
        if (node.kind === "callout") {
          return (
            <div key={i} className="note-callout">
              {renderInlines(node.inlines)}
            </div>
          );
        }
        return <p key={i}>{renderInlines(node.inlines)}</p>;
      })}
    </section>
  );
});
const catalog = new Catalog(
  "urn:agent-core:console:v1",
  "1.0",
  [column, summary, layers, table, note, records],
  [],
);

type SurfaceMessage = NonNullable<View["surface"]>;
function process(message: SurfaceMessage) {
  const processor = new MessageProcessor([catalog]);
  processor.processMessages(message);
  const surface = processor.model.surfacesMap.get(message.createSurface.surfaceId);
  if (!surface) throw new Error("Invalid workbench surface");
  return { processor, surface };
}

export function Surface({
  message,
  act,
  placement,
  editMode,
}: {
  message: SurfaceMessage;
  act: Action;
  placement?: Placement;
  editMode?: SurfaceEditMode;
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
    const { surfaceId, dataModel } = message.createSurface;
    if (active.current?.surface.id === surfaceId) {
      // Preserve focus and scroll while the bound data changes.
      active.current.processor.processMessages({
        version: "1.0",
        updateDataModel: { surfaceId, path: "/", value: dataModel },
      });
      return;
    }
    active.current?.processor.dispose();
    active.current = process(message);
    setSurface(active.current.surface);
  }, [message]);
  const activeEditMode =
    editMode && surface && surface.id === message.createSurface.surfaceId
      ? editMode
      : editMode
        ? { ...editMode, focusKey: null }
        : undefined;
  return (
    <Actions value={act}>
      <EditMode value={activeEditMode}>
        <Target value={placement?.surfaceId === surface?.id ? placement : undefined}>
          <div ref={containerRef}>
            {surface && <A2uiSurface key={surface.id} surface={surface} />}
          </div>
        </Target>
      </EditMode>
    </Actions>
  );
}
