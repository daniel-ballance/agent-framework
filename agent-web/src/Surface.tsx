import {
  createContext,
  type ReactNode,
  useContext,
  useId,
  useEffect,
  useRef,
  useState,
} from "react";
import { A2uiSurface, createComponentImplementation } from "@a2ui/react";
import { Catalog, CommonSchemas, MessageProcessor } from "@a2ui/web_core/v1_0";
import { z } from "zod";
import { Monitor, CircleCheck, CircleDashed } from "lucide-react";
import { Report } from "./Report";
import type { Action, View } from "./lib/console";

const Actions = createContext<Action>(async () => false);
const inventory = z.object({
  rows: z.array(
    z.object({ name: z.string(), platform: z.string(), status: z.string(), team: z.string() }),
  ),
  selected: z.string().nullable(),
  online: z.number(),
  platform: z.string(),
  counts: z.record(z.number()),
});
const schema = z.object({
  data: CommonSchemas.DynamicValue,
  notify: z.enum(["wake", "stage"]),
  text: z.string(),
  scope: z.number().int().optional(),
});
export type Placement = { surfaceId: string; index: number; message: string };
const Target = createContext<Placement | undefined>(undefined);

function BlockSlot({ index, children }: { index: number; children: ReactNode }) {
  const placement = useContext(Target);
  const ref = useRef<HTMLDivElement>(null);
  const active = placement?.index === index;
  useEffect(() => {
    if (!active) return;
    const node = ref.current;
    node?.focus({ preventScroll: true });
    node?.scrollIntoView({ block: "start", behavior: "instant" });
  }, [active, placement]);
  return (
    <div ref={ref} className="block-slot" tabIndex={-1} data-revealed={active || undefined}>
      {active && (
        <div role="status" className="placement">
          {placement.message}
        </div>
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
  const { rows, online, platform } = inventory.parse(props.data);
  return (
    <>
      {platform !== "All" && <small className="scope-label">{platform} endpoints</small>}
      <section className="metrics">
        <div>
          <Monitor />
          Endpoints<strong>{rows.length}</strong>
        </div>
        <div>
          <CircleCheck color="#00876b" />
          Online<strong>{online}</strong>
        </div>
        <div>
          <CircleDashed color="#c87918" />
          Offline<strong>{rows.length - online}</strong>
        </div>
      </section>
    </>
  );
});
const platforms = createComponentImplementation({ name: "Platforms", schema }, ({ props }) => {
  const scope = props.scope === undefined ? {} : { scope: props.scope };
  const { counts, platform } = inventory.parse(props.data);
  const act = useContext(Actions);
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  return (
    <section className="card">
      <h2>
        Operating systems{" "}
        <small>{platform === "All" ? "All endpoints" : platform + " selected"}</small>
      </h2>
      <div className="platforms">
        {Object.entries(counts).map(([name, count]) => (
          <button
            key={name}
            aria-pressed={name === platform}
            onClick={() =>
              void act(
                "filter_endpoints",
                { ...scope, platform: platform === name ? "All" : name },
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
const table = createComponentImplementation({ name: "EndpointTable", schema }, ({ props }) => {
  const captionId = useId();
  const scope = props.scope === undefined ? {} : { scope: props.scope };
  const { rows, selected, platform } = inventory.parse(props.data);
  const act = useContext(Actions);
  return (
    <section className="card grid">
      <h2>
        Endpoints <small role="status">{rows.length} results</small>
        <select
          aria-label="Operating system"
          value={platform}
          onChange={(e) =>
            void act("filter_endpoints", { ...scope, platform: e.target.value }, props.notify)
          }
        >
          {["All", "Windows", "macOS", "Linux"].map((os) => (
            <option key={os} value={os}>
              {os === "All" ? "All platforms" : os}
            </option>
          ))}
        </select>
      </h2>
      <div className="table-scroll" role="region" tabIndex={0} aria-labelledby={captionId}>
        <table>
          <caption className="sr-only" id={captionId}>
            {platform} endpoints by device
          </caption>
          <thead>
            <tr>
              <th scope="col">Device</th>
              <th scope="col">Platform</th>
              <th scope="col">Team</th>
              <th scope="col">Status</th>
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
                        "select_endpoint",
                        { ...scope, name: row.name === selected ? null : row.name },
                        props.notify,
                      )
                    }
                  >
                    {row.name}
                  </button>
                </th>
                <td>{row.platform}</td>
                <td>{row.team}</td>
                <td>
                  <span className={row.status}>{row.status}</span>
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
const note = createComponentImplementation({ name: "Note", schema }, ({ props }) => (
  <section className="card note">{props.text}</section>
));
const catalog = new Catalog(
  "urn:agent-core:console:v1",
  "1.0",
  [column, summary, platforms, table, note, records],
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
}: {
  message: SurfaceMessage;
  act: Action;
  placement?: Placement;
}) {
  const active = useRef<ReturnType<typeof process> | null>(null);
  const [surface, setSurface] = useState<ReturnType<typeof process>["surface"]>();
  useEffect(
    () => () => {
      active.current?.processor.dispose();
      active.current = null;
    },
    [],
  );
  useEffect(() => {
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
  return (
    <Actions value={act}>
      <Target value={placement?.surfaceId === surface?.id ? placement : undefined}>
        {surface && <A2uiSurface key={surface.id} surface={surface} />}
      </Target>
    </Actions>
  );
}
