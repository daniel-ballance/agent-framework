import { useContext, useEffect, useId, useRef, useState } from "react";
import { createComponentImplementation } from "@a2ui/react";
import { MessageSquareText, Play, Power, Trash2 } from "lucide-react";
import { z } from "zod";
import type { Action } from "../lib/console";
import { Actions, AgentLevel, blockProps, OpenThread } from "./shared";

/** Mirrors agent_core.automation_log.Run. */
const run = z.object({
  cause: z.enum(["condition", "manual"]),
  status: z.enum(["running", "succeeded", "failed", "interrupted"]),
  started: z.string(),
  keys: z.array(z.string()),
  thread: z.string().nullable(),
  error: z.string().nullable(),
});
/** Mirrors agent_core.surface.Watch. The definition is kept whole, to save it back. */
const watch = z.object({
  automation: z
    .object({
      title: z.string(),
      prompt: z.string(),
      enabled: z.boolean(),
      awaiting_approval: z.boolean(),
    })
    .passthrough(),
  summary: z.string(),
  matching: z.array(z.string()),
  status: z
    .object({
      checked: z.string().nullable(),
      next_check: z.string().nullable(),
      stopped: z.boolean(),
      last: run.nullable(),
    })
    .nullable(),
});
const watches = z.object({
  automations: z.array(watch),
  // Present only on a page. Preview cards are snapshots and offer no actions.
  revision: z.number().nullish(),
});
type Watch = z.infer<typeof watch>;

const clock = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
const when = (value: string) => clock.format(new Date(value));

const OUTCOME = {
  running: "Running now",
  succeeded: "Reported",
  failed: "Failed",
  interrupted: "Interrupted",
} as const;

function state(item: Watch) {
  const { automation, status } = item;
  if (automation.awaiting_approval) return { tone: "ask", label: "Waiting for you" };
  if (!automation.enabled) return { tone: "off", label: "Off" };
  if (status?.stopped) return { tone: "stopped", label: "Stopped after failures" };
  return { tone: "on", label: "On" };
}

/** Asks before a delete. Escape, Cancel or a click outside closes it. */
function ConfirmDelete({
  title,
  cancel,
  confirm,
}: {
  title: string;
  cancel: () => void;
  confirm: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      className="confirm-delete"
      aria-labelledby={id}
      {...({ closedby: "any" } as Record<string, string>)}
      onClose={cancel}
    >
      <h1 id={id}>Delete this automation?</h1>
      <p>“{title}” will stop checking. Reports it already wrote stay in Conversations.</p>
      <footer>
        <button type="button" autoFocus onClick={() => ref.current?.close()}>
          Cancel
        </button>
        <button type="button" className="danger" onClick={confirm}>
          Delete
        </button>
      </footer>
    </dialog>
  );
}

function Item({ item, act, live }: { item: Watch; act: Action; live: boolean }) {
  const { automation, matching, status } = item;
  const level = useContext(AgentLevel);
  const openThread = useContext(OpenThread);
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const last = status?.last;
  const { tone, label } = state(item);
  const running = last?.status === "running";

  async function call(name: Parameters<Action>[0], args: Record<string, unknown>) {
    setBusy(true);
    await act(name, args);
    setBusy(false);
  }
  const save = (enabled: boolean) =>
    call("save_automation", {
      automation: { ...automation, enabled, awaiting_approval: false },
      replace: automation.title,
    });

  return (
    <li>
      <article className={"automation is-" + tone} aria-busy={busy}>
        <header>
          <h3>{automation.title}</h3>
          <span className="automation-state">{label}</span>
        </header>
        <p className="automation-summary">{item.summary}</p>
        <blockquote>{automation.prompt}</blockquote>
        <dl>
          <div>
            <dt>Matching now</dt>
            <dd>
              {matching.length
                ? matching.length + " · " + matching.slice(0, 4).join(", ")
                : "Nothing"}
              {matching.length > 4 && " and " + (matching.length - 4) + " more"}
            </dd>
          </div>
          <div>
            <dt>Last run</dt>
            <dd>
              {last
                ? `${OUTCOME[last.status]} · ${when(last.started)} · ${
                    last.cause === "manual" ? "asked for" : last.keys.join(", ")
                  }`
                : "Never"}
            </dd>
          </div>
          {automation.enabled && status?.next_check && !status.stopped && (
            <div>
              <dt>Next check</dt>
              <dd>{when(status.next_check)}</dd>
            </div>
          )}
        </dl>
        {last?.error && <p className="automation-error">{last.error}</p>}
        {automation.awaiting_approval && (
          <p className="automation-ask">
            The agent wrote this and asked for it to be switched on. It stays off until you allow
            it.
          </p>
        )}
        {status?.stopped && automation.enabled && (
          <p className="automation-ask">
            Three runs failed in a row, so the schedule stopped. Run it now, or switch it off and
            on, to start it again.
          </p>
        )}
        <footer>
          {live && (
            <>
              <button
                type="button"
                className={automation.enabled ? undefined : "primary"}
                disabled={busy}
                onClick={() => void save(!automation.enabled)}
              >
                <Power aria-hidden="true" />
                {automation.awaiting_approval
                  ? "Allow and switch on"
                  : automation.enabled
                    ? "Switch off"
                    : "Switch on"}
              </button>
              <button
                type="button"
                // With no agent there is nothing to run (Level 0).
                disabled={busy || running || level === 0}
                onClick={() => void call("run_automation_now", { title: automation.title })}
              >
                <Play aria-hidden="true" />
                Run now
              </button>
              <button
                type="button"
                className="automation-delete"
                disabled={busy}
                aria-label={"Delete " + automation.title}
                onClick={() => setDeleting(true)}
              >
                <Trash2 aria-hidden="true" />
                Delete
              </button>
            </>
          )}
          {last?.thread && openThread && (
            <button
              type="button"
              onClick={() => openThread(last.thread!, "Automation · " + automation.title)}
            >
              <MessageSquareText aria-hidden="true" />
              Read the report
            </button>
          )}
        </footer>
        {deleting && (
          <ConfirmDelete
            title={automation.title}
            cancel={() => setDeleting(false)}
            confirm={() => void call("delete_automation", { title: automation.title })}
          />
        )}
      </article>
    </li>
  );
}

/**
 * Every automation: what it watches, what matches now and how its last run
 * went. The controls call the same tools the agent has. Switching one on is
 * the exception: only a person's save does that (Workspace.keep_automation).
 */
export const automations = createComponentImplementation(
  { name: "Automations", schema: blockProps },
  ({ props }) => {
    const { automations: items, revision } = watches.parse(props.data);
    const act = useContext(Actions);
    return (
      <section className="card automations">
        <h2>
          Automations <small>{items.filter((item) => item.automation.enabled).length} on</small>
        </h2>
        {items.length ? (
          <ul>
            {items.map((item) => (
              <Item key={item.automation.title} item={item} act={act} live={revision != null} />
            ))}
          </ul>
        ) : (
          <p className="automation-summary">
            None yet. Ask the agent to watch a table and report when rows match.
          </p>
        )}
      </section>
    );
  },
);
