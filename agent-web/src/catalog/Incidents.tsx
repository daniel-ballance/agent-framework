import { GALLERY } from "./gallery";
import { Experience } from "../Modes";
import { task } from "../Study";
import { useContext } from "react";
import { createComponentImplementation } from "@a2ui/react";
import { z } from "zod";
import { LabContext, filterSummary } from "../LabContext";
import { Decision, Notes, SaveQueue } from "../IncidentCard";
import { request } from "../lib/console";
import {
  querySchema,
  reviewSchema,
  matches,
  incident,
  owners,
  statuses,
  priorities,
  type Incident,
  type Proposal,
  type Query,
} from "../lib/incidents";
import { blockProps } from "./shared";
import { useBusy, useShared } from "./state";
import "../styles/incidents.css";

export const dataSchema = z.object({
  rows: z.array(incident),
  query: querySchema,
  live: z.boolean(),
});

function Update({ row }: { row: Incident }) {
  const [field, setField] = useShared("Incidents", "field", "owner" as Proposal["field"]);
  const [proposal, setProposal] = useShared(
    "Incidents",
    "proposal",
    undefined as Proposal | undefined,
  );
  const [draft, setDraft] = useShared("Incidents", "draft", "");
  const [busy, work] = useBusy();
  const [issue, setIssue] = useShared("Incidents", "problem", "");
  const values: readonly string[] = field === "owner" ? owners : statuses;
  const current = field === "note" ? undefined : row[field];
  const choices = values.filter((v) => v !== current);
  // A choice that the record has since taken falls back to the first one left.
  const entered = field === "note" || choices.includes(draft) ? draft : (choices[0] ?? "");
  if (proposal) return <Decision proposal={proposal} onDone={() => setProposal(undefined)} />;
  return (
    <form
      className="lab-update"
      onSubmit={async (e) => {
        e.preventDefault();
        const value = entered.trim();
        if (!value) {
          setIssue("Enter a work note.");
          return;
        }
        setIssue("");
        await work(async () => {
          try {
            const review = reviewSchema.parse(
              await request(GALLERY.Incidents.actions.propose, { record: row.id, field, value }),
            );
            setProposal(review.proposal);
            setDraft("");
          } catch {
            setIssue("Couldn’t prepare the change. Check the current value and try again.");
          }
        });
      }}
    >
      <label>
        Update
        <select
          disabled={busy}
          value={field}
          onChange={(e) => {
            setIssue("");
            setDraft("");
            setField(e.target.value as Proposal["field"]);
          }}
        >
          <option value="owner">Owner</option>
          <option value="status">Status</option>
          <option value="note">Work note</option>
        </select>
      </label>
      {field === "note" ? (
        <label>
          Work note
          <textarea
            required
            name="value"
            rows={2}
            maxLength={500}
            value={entered}
            onChange={(e) => setDraft(e.target.value)}
          />
        </label>
      ) : (
        <label>
          {field === "owner" ? "New owner" : "New status"}
          <select name="value" value={entered} onChange={(e) => setDraft(e.target.value)}>
            {choices.map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </label>
      )}
      {issue && <p role="alert">{issue}</p>}
      <footer className="panel-actions">
        <button type="submit" disabled={busy}>
          Review change
        </button>
      </footer>
    </form>
  );
}

function Filters({ query, update }: { query: Query; update: (q: Query) => void }) {
  function pick(label: string, key: "priority" | "status" | "owner", values: readonly string[]) {
    return (
      <label>
        {label}
        <select
          value={query[key] ?? ""}
          onChange={(e) => update({ ...query, [key]: e.target.value || null })}
        >
          <option value="">All</option>
          {values.map((v) => (
            <option key={v}>{v}</option>
          ))}
        </select>
      </label>
    );
  }
  return (
    <div className="lab-filters">
      <label>
        Find incident
        <input
          type="search"
          maxLength={80}
          placeholder="ID or title"
          value={query.search}
          onChange={(e) => update({ ...query, search: e.target.value })}
        />
      </label>
      {pick("Priority", "priority", priorities)}
      {pick("Owner", "owner", owners)}
      {pick("Status", "status", statuses)}
      <label>
        Sort by
        <select
          value={query.sort}
          onChange={(e) => update({ ...query, sort: e.target.value as Query["sort"] })}
        >
          <option value="priority">Priority</option>
          <option value="due">Due time</option>
        </select>
      </label>
    </div>
  );
}

function Queue({ data }: { data: unknown }) {
  const model = dataSchema.parse(data);
  const mode = useContext(Experience);
  const lab = useContext(LabContext);
  const live = model.live && lab?.view.desk ? lab : null;
  const [reset, setReset] = useShared("Incidents", "confirmingReset", false);
  const query = live?.selection.query ?? model.query;
  const rows = matches(model.rows, query);
  const row = model.rows.find((r) => r.id === live?.selection.selected);
  const latest =
    live &&
    Object.values(live.view.desk?.receipts ?? {}).find(
      (r) => (r.undone_revision ?? r.revision) === live.view.revision,
    );
  const isExample = live?.view.group?.title === "Incident lab";
  return (
    <div className="lab">
      {live && isExample && (
        <div className="lab-intro">
          <h2>Get payroll back on track</h2>
          <p>
            {live.view.study
              ? task
              : "The bank needs a file by 11:00. Find out what happened, choose an owner and save the remaining urgent work for the next shift."}
          </p>
          <small>Practice data · 10:00</small>
        </div>
      )}
      <div className="lab-layout">
        <section className="card lab-queue">
          <h2>Incident queue</h2>
          {live ? (
            <Filters query={query} update={(q) => live.update({ query: q })} />
          ) : (
            <p>{filterSummary(query)}</p>
          )}
          <small aria-live="polite">
            {rows.length} of {model.rows.length}
          </small>
          <div className="ticket-list">
            {rows.map((r) => (
              <button
                type="button"
                key={r.id}
                className="ticket"
                disabled={!live}
                aria-pressed={row?.id === r.id}
                onClick={(e) => {
                  live?.update({ selected: r.id });
                  const root = e.currentTarget.closest(".lab");
                  if (root && root.clientWidth > 0 && root.clientWidth < 780) {
                    requestAnimationFrame(() => {
                      const detail = root.querySelector<HTMLElement>(".lab-detail");
                      detail?.focus({ preventScroll: true });
                      detail?.scrollIntoView({ block: "start" });
                    });
                  }
                }}
              >
                <span className={"priority " + r.priority}>{r.priority}</span>
                <span>
                  <b>{r.title}</b>
                  <small>
                    {r.id} · {r.status}
                  </small>
                </span>
                <span>
                  {r.owner}
                  <small>Due {r.due}</small>
                </span>
              </button>
            ))}
            {!rows.length && <p>No incidents match these filters.</p>}
          </div>
          {live && reset && (
            <p>
              Restore all four sample incidents? Changes and added notes will be cleared for
              everyone. Saved views and history will stay.
            </p>
          )}
          {live && (
            <footer className="panel-actions">
              {reset ? (
                <>
                  <button
                    type="button"
                    onClick={async () => {
                      if (await live.act(GALLERY.Incidents.actions.reset, {})) {
                        live.update({ selected: null, query: live.preset });
                        setReset(false);
                      }
                    }}
                  >
                    Restore samples
                  </button>
                  <button type="button" onClick={() => setReset(false)}>
                    Cancel
                  </button>
                </>
              ) : (
                <>
                  <SaveQueue key={JSON.stringify(query)} query={query} />
                  <button
                    type="button"
                    onClick={() => live.update({ query: querySchema.parse({}) })}
                  >
                    Clear filters
                  </button>
                  {isExample && (
                    <button type="button" onClick={() => setReset(true)}>
                      Reset example
                    </button>
                  )}
                </>
              )}
            </footer>
          )}
        </section>
        {live && (
          <section
            className="card lab-detail"
            id="incident-details"
            tabIndex={-1}
            aria-label="Incident details"
          >
            {row ? (
              <>
                <h2>{row.title}</h2>
                <p className="lab-meta">
                  <span className={"priority " + row.priority}>{row.priority}</span>
                  <span>
                    {row.id} · Due {row.due}
                  </span>
                </p>
                <p aria-live="polite">
                  {row.status} · {row.owner === "Unassigned" ? "No owner" : "Owner · " + row.owner}
                </p>
                {!rows.some((r) => r.id === row.id) && <small>Outside the current filter</small>}
                {latest?.proposal.record === row.id && (
                  <p role="status" className="outcome">
                    {live.view.recent.at(-1)?.text}
                  </p>
                )}
                <h3>Work notes</h3>
                <Notes row={row} />
                <Update key={row.id} row={row} />
                <footer className="panel-actions">
                  {live.view.agentEnabled && (
                    <button type="button" onClick={live.ask}>
                      Ask about this incident
                    </button>
                  )}
                  <button type="button" onClick={() => live.update({ selected: null })}>
                    Clear selection
                  </button>
                </footer>
              </>
            ) : (
              <>
                <h2>Select an incident</h2>
                <p>
                  Open a row to read its notes{live.view.agentEnabled ? ", ask a question" : ""} or
                  review an update.
                </p>
                {isExample && mode !== "Use it" && !live.view.study && (
                  <>
                    <h3>What to watch for</h3>
                    <p>
                      {live.view.agentEnabled
                        ? "Your selection tells the assistant what “this” means. "
                        : "You can finish this exercise with the assistant off. "}
                      Check the owner before and after confirming a change.
                    </p>
                    <footer className="panel-actions">
                      <button
                        type="button"
                        onClick={() =>
                          void live.act(GALLERY.Incidents.actions.open, {
                            title: "Incident lab",
                            page: 1,
                          })
                        }
                      >
                        How it works
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void live.act(GALLERY.Incidents.actions.open, {
                            title: "Incident lab",
                            page: 2,
                          })
                        }
                      >
                        Try six experiments
                      </button>
                    </footer>
                  </>
                )}
              </>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
export const incidents = createComponentImplementation(
  { name: "Incidents", schema: blockProps },
  ({ props }) => <Queue data={props.data} />,
);
