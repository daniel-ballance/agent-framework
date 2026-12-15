import { useContext, useEffect, useId, useRef } from "react";
import { ApplicationContext } from "../ApplicationContext";
import { createComponentImplementation } from "@a2ui/react";
import { z } from "zod";
import { formBinding, operations, type Operation } from "../lib/operations";
import type { Action, Block } from "../lib/console";
import { Actions, blockProps, RecordFocus } from "./shared";
import { useBusy, useLoaded, useShared } from "./state";

/**
 * Records: a named table. When the table is live (it carries a revision) and a
 * tool on the server is bound to its dataset, each row gains an action whose
 * dialog is built from that tool's JSON Schema. See lib/operations.ts.
 */

export const reportSchema = z.object({
  title: z.string(),
  columns: z.array(z.string()),
  rows: z.array(z.array(z.string())),
  dataset: z.string().optional(),
  // Present only on a page. Preview cards are snapshots and offer no actions.
  revision: z.number().nullish(),
});
type Editing = { tool: string; revision: number; values: Record<string, string> };
type Edit = Editing & { operation: Operation };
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
  const [saving, save] = useBusy();
  const [error, setError] = useShared("Records", "problem", null as string | null);
  const { operation, revision, values } = edit;
  const { key, columns } = formBinding(operation);
  const { properties, required } = operation.inputSchema;
  const target = values[columns[key]!]!;
  const fields = Object.entries(properties).filter(([name]) => name !== "revision" && name !== key);
  const [draft, setDraft] = useShared("Records", "draft", () =>
    Object.fromEntries(
      fields.map(([name, field]) => {
        const start = values[columns[name]!] ?? "";
        // A select shows its first option when the row holds another value.
        return [name, field.enum && !field.enum.includes(start) ? (field.enum[0] ?? "") : start];
      }),
    ),
  );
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
          const changed: string[] = [];
          for (const [name, value] of data) {
            args[name] = properties[name]?.type === "integer" ? Number(value) : value;
            const column = columns[name]!;
            if (value !== values[column]) changed.push(column + " → " + value);
          }
          if (!changed.length) {
            setError("Choose at least one different value.");
            return;
          }
          await save(async () => {
            if (await act(operation.name, args, notify)) {
              ref.current?.close(target + " · " + changed.join(", "));
            } else {
              setError(
                "Couldn’t save changes. Close and reopen the form to check the latest values.",
              );
            }
          });
        }}
      >
        <h1 id={id}>
          {operation.title} · {target}
        </h1>
        <p>{operation.description}</p>
        {fields.map(([name, field]) => {
          const column = columns[name]!;
          const control = {
            name,
            id: id + name,
            required: required.includes(name),
            "aria-describedby": field.description ? id + name + "-hint" : undefined,
          };
          const value = draft[name] ?? "";
          const change = (next: string) => setDraft({ ...draft, [name]: next });
          return (
            <div key={name}>
              <label htmlFor={control.id}>
                {column}
                {control.required && <small>Required</small>}
              </label>
              {field.enum ? (
                <select {...control} value={value} onChange={(e) => change(e.target.value)}>
                  {field.enum.map((value) => (
                    <option key={value}>{value}</option>
                  ))}
                </select>
              ) : (
                <input
                  {...control}
                  value={value}
                  onChange={(e) => change(e.target.value)}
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
  const [editing, setEditing] = useShared("Records", "editing", null as Editing | null);
  const [receipt, setReceipt] = useShared("Records", "receipt", null as string | null);
  const live = revision != null;
  const forms = useLoaded(dataset && live ? dataset : null, async () =>
    dataset ? ((await operations()).get(dataset) ?? []) : [],
  );
  const available = forms.value ?? [];
  const failed = forms.failed;
  const operation = available[0];
  const binding = operation && formBinding(operation);
  const opened = available.find((op) => op.name === editing?.tool);
  const edit: Edit | null = editing && opened ? { ...editing, operation: opened } : null;
  useEffect(() => setReceipt(null), [revision, setReceipt]);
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
          setReceipt(null);
          setEditing({ tool: op.name, revision, values });
        }}
      >
        {op.title}
      </button>
    );
  }
  return (
    <>
      <section className="card grid report">
        <h2 id={caption}>{title}</h2>
        <small>{rows.length} records</small>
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
            setEditing(null);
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
