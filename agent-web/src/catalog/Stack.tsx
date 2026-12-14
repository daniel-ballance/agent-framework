import { useContext, useId } from "react";
import { createComponentImplementation } from "@a2ui/react";
import { z } from "zod";
import { CircleCheck, Layers as LayersIcon, Wrench } from "lucide-react";
import { Actions, blockProps } from "./shared";

/**
 * Summary, Layers and StackTable: three views of one collection.
 *
 * All three bind to the same model (agent_core.domain.stack.stack_model). A
 * pinned block carries `scope`, which the tools use to filter that block alone.
 */
const stack = z.object({
  rows: z.array(
    z.object({
      name: z.string(),
      layer: z.string(),
      role: z.string(),
      stage: z.string(),
      // Preview cards saved in older conversations carry rows without these.
      why: z.string().default(""),
      where: z.string().default(""),
    }),
  ),
  selected: z.string().nullable(),
  runtime: z.number(),
  layer: z.string(),
  counts: z.record(z.number()),
});

export const summary = createComponentImplementation(
  { name: "Summary", schema: blockProps },
  ({ props }) => {
    const { rows, runtime, layer } = stack.parse(props.data);
    return (
      <>
        {layer !== "All" && <small className="scope-label">{layer} stack</small>}
        <section className="metrics">
          <div>
            <LayersIcon aria-hidden="true" />
            Technologies<strong>{rows.length}</strong>
          </div>
          <div className="metric-runtime">
            <CircleCheck aria-hidden="true" />
            Runtime<strong>{runtime}</strong>
          </div>
          <div className="metric-tooling">
            <Wrench aria-hidden="true" />
            Tooling<strong>{rows.length - runtime}</strong>
          </div>
        </section>
      </>
    );
  },
);

export const layers = createComponentImplementation(
  { name: "Layers", schema: blockProps },
  ({ props }) => {
    const scope = props.scope === undefined ? {} : { scope: props.scope };
    const { counts, layer } = stack.parse(props.data);
    const act = useContext(Actions);
    const total = Object.values(counts).reduce((a, b) => a + b, 0);
    return (
      <section className="card">
        <h2>
          Stack layers <small>{layer === "All" ? "All technologies" : layer + " selected"}</small>
        </h2>
        <div className="layer-bars">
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
  },
);

export const stackTable = createComponentImplementation(
  { name: "StackTable", schema: blockProps },
  ({ props }) => {
    const captionId = useId();
    const scope = props.scope === undefined ? {} : { scope: props.scope };
    const { rows, selected, layer, counts } = stack.parse(props.data);
    const act = useContext(Actions);
    const detail = rows.find((row) => row.name === selected);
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
            {["All", ...Object.keys(counts)].map((item) => (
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
                    <span className={"stage stage-" + row.stage.toLowerCase()}>{row.stage}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {detail && (
          <aside className="stack-detail" aria-label={detail.name + " details"}>
            <strong>{detail.name}</strong>
            {detail.why && <p>{detail.why}</p>}
            {detail.where && <code>{detail.where}</code>}
          </aside>
        )}
      </section>
    );
  },
);
