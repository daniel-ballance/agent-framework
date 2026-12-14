import { useContext, useEffect, useId, useRef, useState } from "react";
import { ApplicationContext } from "../ApplicationContext";
import { createComponentImplementation } from "@a2ui/react";
import { Pencil } from "lucide-react";
import { z } from "zod";
import { formBinding, operations, type Operation } from "../lib/operations";
import type { Action, Block } from "../lib/console";
import { Actions, blockProps, RecordFocus } from "./shared";

/**
 * Records: a named table. When the table is live (it carries a revision) and a
 * tool on the server is bound to its dataset, each row gains an action whose
 * dialog is built from that tool's JSON Schema. See lib/operations.ts.
 */

const reportSchema = z.object({
  title: z.string(),
  columns: z.array(z.string()),
  rows: z.array(z.array(z.string())),
  dataset: z.string().optional(),
  // Present only on a page. Preview cards are snapshots and offer no actions.
  revision: z.number().nullish(),
});
type Edit = {
  operation: Operation;
  revision: number;
  values: Record<string, string>;
};
type Actions = { act: Action; notify: Block["notify"] };

function OperationForm({
  edit,
  act,
  notify,
  close,
}: Actions & {
  edit: Edit;
  close: (receipt?: string) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const { operation, revision, values } = edit;
  const { key, columns } = formBinding(operation);
  const { properties, required } = operation.inputSchema;
  const target = values[columns[key]!]!;
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog
      className="operation"
      ref={ref}
      aria-labelledby={id}
      onCancel={(e) => {
        if (saving) e.preventDefault();
      }}
      onClose={(e) => close(e.currentTarget.returnValue)}
    >
      <form
        method="post"
        aria-labelledby={id}
        onSubmit={async (e) => {
          e.preventDefault();
          if (saving) return;
          const data = new FormData(e.currentTarget);
          // The revision from when the dialog opened: a newer change wins.
          const args: Record<string, unknown> = { revision, [key]: target };
          const changed = [];
          for (const [name, value] of data) {
            args[name] = properties[name]?.type === "integer" ? Number(value) : value;
            const column = columns[name]!;
            if (value !== values[column]) changed.push(column + " → " + value);
          }
          if (!changed.length) {
            setError("Choose at least one different value.");
            return;
          }
          setSaving(true);
          if (await act(operation.name, args, notify)) {
            ref.current?.close(target + " · " + changed.join(", "));
          } else {
            setError(
              "Couldn’t save changes. Close and reopen the form to check the latest values.",
            );
          }
          setSaving(false);
        }}
      >
        <h2 id={id}>
          {operation.title} · {target}
        </h2>
        <p>{operation.description}</p>
        {Object.entries(properties).map(([name, field]) => {
          if (name === "revision" || name === key) return null;
          const column = columns[name]!;
          const control = {
            name,
            id: id + name,
            defaultValue: values[column],
            required: required.includes(name),
            "aria-describedby": field.description ? id + name + "-hint" : undefined,
          };
          return (
            <div key={name}>
              <label htmlFor={control.id}>
                {column}
                {control.required && <small>Required</small>}
              </label>
              {field.enum ? (
                <select {...control}>
                  {field.enum.map((value) => (
                    <option key={value}>{value}</option>
                  ))}
                </select>
              ) : (
                <input
                  {...control}
                  type={field.type === "integer" ? "number" : "text"}
                  min={field.minimum}
                  max={field.maximum}
                />
              )}
              {field.description && (
                <small id={control["aria-describedby"]}>{field.description}</small>
              )}
            </div>
          );
        })}
        {error && <p role="alert">{error}</p>}
        <footer>
          <button type="button" disabled={saving} onClick={() => ref.current?.close()}>
            Cancel
          </button>
          <button className="primary" type="submit" disabled={saving}>
            {saving ? "Saving…" : "Save changes"}
          </button>
        </footer>
      </form>
    </dialog>
  );
}

export function Report({ data, act, notify }: Actions & { data: unknown }) {
  const { title, columns, rows, dataset, revision } = reportSchema.parse(data);
  const application = useContext(ApplicationContext);
  const shared = useContext(RecordFocus);
  const panel = application?.view.application;
  const focus =
    application && application.view.agentEnabled && panel?.dataset && panel.dataset === dataset
      ? {
          record: application.selected ? { dataset, key: application.selected } : undefined,
          select: (row: { key: string }) => application.select(row.key),
        }
      : shared;
  const caption = useId();
  const [available, setAvailable] = useState<Operation[]>([]);
  const [edit, setEdit] = useState<Edit>();
  const [receipt, setReceipt] = useState("");
  const [failed, setFailed] = useState(false);
  const live = revision != null;
  useEffect(() => {
    if (!dataset || !live) return;
    let disposed = false;
    void operations().then(
      (forms) => {
        if (!disposed) setAvailable(forms.get(dataset) ?? []);
      },
      () => {
        if (!disposed) setFailed(true);
      },
    );
    return () => {
      disposed = true;
    };
  }, [dataset, live]);
  const operation = available[0];
  const binding = operation && formBinding(operation);
  useEffect(() => setReceipt(""), [revision]);
  function actionButton(op: Operation, values: Record<string, string>) {
    const spec = formBinding(op);
    const target = values[spec.columns[spec.key]!];
    if (!target || revision == null) return null;
    return (
      <button
        key={op.name}
        type="button"
        aria-label={op.title + " · " + target}
        onClick={() => {
          setReceipt("");
          setEdit({ operation: op, revision, values });
        }}
      >
        <Pencil /> {op.title}
      </button>
    );
  }
  return (
    <>
      <section className="card grid report">
        <h2 id={caption}>
          {title}
          <small>{rows.length} records</small>
        </h2>
        <p role="status">{failed ? "Couldn’t load record actions. Refresh to retry." : receipt}</p>
        <div className="table-scroll" role="region" aria-labelledby={caption} tabIndex={0}>
          <table aria-labelledby={caption}>
            <thead>
              <tr>
                {columns.map((name) => (
                  <th scope="col" key={name}>
                    {name}
                  </th>
                ))}
                {operation && (
                  <th scope="col" className="operation-column">
                    Action
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const values = Object.fromEntries(columns.map((name, i) => [name, row[i]!]));
                const target = binding && values[binding.columns[binding.key]!];
                return (
                  <tr key={target ?? JSON.stringify(row)}>
                    <th scope="row">
                      {live &&
                      dataset &&
                      row[0] &&
                      focus &&
                      (!panel || Object.hasOwn(panel.targets, row[0])) ? (
                        <button
                          type="button"
                          className="row-focus"
                          aria-pressed={
                            focus.record?.dataset === dataset && focus.record.key === row[0]
                          }
                          title="Select for the assistant"
                          onClick={() => focus.select({ dataset, key: row[0]! })}
                        >
                          {row[0]}
                        </button>
                      ) : (
                        row[0]
                      )}
                    </th>
                    {row.slice(1).map((cell, i) => (
                      <td key={i} data-label={columns[i + 1]}>
                        {cell}
                      </td>
                    ))}
                    {operation && target && live && (
                      <td className="operation-column" data-label="Action">
                        {actionButton(operation, values)}
                        {available.length > 1 && (
                          <details>
                            <summary>More actions</summary>
                            {available.slice(1).map((op) => actionButton(op, values))}
                          </details>
                        )}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
      {edit && (
        <OperationForm
          edit={edit}
          act={act}
          notify={notify}
          close={(message) => {
            setEdit(undefined);
            if (message) setReceipt(message);
          }}
        />
      )}
    </>
  );
}

export const records = createComponentImplementation(
  { name: "Records", schema: blockProps },
  ({ props }) => <Report data={props.data} act={useContext(Actions)} notify={props.notify} />,
);
