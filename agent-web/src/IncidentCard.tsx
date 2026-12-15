import { GALLERY } from "./catalog/gallery";
import { useContext } from "react";
import { useBusy, useShared } from "./catalog/state";
import { LabContext, filterSummary } from "./LabContext";
import { request, uniqueWorkbenchTitle } from "./lib/console";
import {
  cardSchema,
  queryTitle,
  type Query,
  type Proposal,
  type Card,
  type Incident,
} from "./lib/incidents";

function timestamp(at: string) {
  return (
    <time dateTime={at}>
      {new Date(at).toLocaleTimeString([], {
        hour: "numeric",
        minute: "2-digit",
        second: "2-digit",
      })}
    </time>
  );
}

export function SaveQueue({ query }: { query: Query }) {
  const lab = useContext(LabContext);
  const [busy, work] = useBusy();
  const [saved, setSaved] = useShared("Incidents", "saved", "");
  if (!lab) return null;
  const { view, act } = lab;
  const pinned =
    !view.locked &&
    view.group?.pages[view.page]?.blocks.some(
      (b) => b.component === "Incidents" && JSON.stringify(b.query) === JSON.stringify(query),
    );
  if (pinned) return <small role="status">Saved view · {view.group?.title}</small>;
  const name = uniqueWorkbenchTitle(queryTitle(query), view);
  async function save() {
    await work(async () => {
      if (
        await act(GALLERY.Incidents.actions.save, {
          group: {
            version: 1,
            title: name,
            pages: [{ title: "Queue", blocks: [{ component: "Incidents", query }] }],
          },
        })
      ) {
        setSaved(name);
        lab?.reveal();
      }
    });
  }
  return saved && view.groups.includes(saved) ? (
    <span role="status">Saved as {saved}</span>
  ) : (
    <button type="button" title={"Save " + name} disabled={busy} onClick={() => void save()}>
      Save this view
    </button>
  );
}

export function Notes({ row }: { row: Incident }) {
  return (
    <ol className="work-notes">
      {row.notes.map((note, i) => (
        <li key={i}>
          <small>
            {note.author} · {note.time}
          </small>
          <p>{note.text}</p>
        </li>
      ))}
    </ol>
  );
}

export function Decision({ proposal: p, onDone }: { proposal: Proposal; onDone?: () => void }) {
  const lab = useContext(LabContext);
  const [busy, work] = useBusy();
  const [uncertain, setUncertain] = useShared("Incidents", "uncertain", false);
  const desk = lab?.view.desk;
  if (!lab || !desk) return null;
  const receipt = desk.receipts[p.operation];
  const row = desk.rows.find((r) => r.id === p.record);
  const stale = row?.version !== (receipt?.version ?? p.version);
  const verb = p.field === "owner" ? "Assign" : p.field === "status" ? "Change status" : "Add note";
  const { act, refresh } = lab;
  async function decide(confirm: boolean, undo = false) {
    await work(async () => {
      const ok = undo
        ? await act(GALLERY.Incidents.actions.undo, { operation: p.operation })
        : await act(GALLERY.Incidents.actions.decide, { proposal: p, confirm });
      setUncertain(!ok);
    });
  }
  const outcome =
    receipt?.result === "cancelled"
      ? "Cancelled. No change made."
      : receipt?.result === "undone"
        ? "Undone. Restored " + p.before + "."
        : p.field === "note"
          ? "Note saved."
          : p.field === "owner" && !stale && p.after !== "Unassigned"
            ? p.after + " now owns " + p.record + "."
            : "Saved " + p.field + " as " + p.after + ".";
  return (
    <section className="lab-card" aria-label={"Review " + p.record}>
      {!onDone && (
        <strong>
          {p.record} · {p.title}
        </strong>
      )}
      <p className="diff">
        {p.field === "note" ? "Work note" : p.field === "owner" ? "Owner" : "Status"}{" "}
        <span>
          {p.before && <>{p.before} → </>}
          <b>{p.after}</b>
        </span>
      </p>
      {receipt ? (
        <p className="outcome" role="status">
          {outcome}{" "}
          {lab.recovered === p.operation &&
            "The reply was interrupted. I checked the saved result."}{" "}
          <small>{timestamp(receipt.undone_at ?? receipt.at)}</small>
        </p>
      ) : (
        !stale && (
          <p>{p.field === "note" ? "This note can’t be undone." : "Waiting for your approval."}</p>
        )
      )}
      {stale && (
        <p role="status">
          This incident has changed. {row?.owner} · {row?.status}.{" "}
          {receipt ? "" : "Review it before requesting another change."}
        </p>
      )}
      {uncertain && !receipt && !stale && (
        <p role="status">I couldn’t verify the result. Check the incident before trying again.</p>
      )}
      <footer className="panel-actions">
        {!receipt &&
          !stale &&
          (uncertain ? (
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                await refresh();
                setUncertain(false);
              }}
            >
              Check result
            </button>
          ) : (
            <>
              <button
                type="button"
                className="primary"
                disabled={busy}
                onClick={() => void decide(true)}
              >
                {verb}
              </button>
              <button type="button" disabled={busy} onClick={() => void decide(false)}>
                Cancel
              </button>
            </>
          ))}
        {receipt?.result === "applied" && !stale && p.field !== "note" && (
          <button type="button" disabled={busy} onClick={() => void decide(false, true)}>
            Undo
          </button>
        )}
        {onDone ? (
          (receipt || stale) && (
            <button type="button" onClick={onDone}>
              Done
            </button>
          )
        ) : (
          <button
            type="button"
            onClick={() => {
              lab.update({ selected: p.record });
              lab.reveal();
            }}
          >
            {stale ? "Review latest" : "Open incident"}
          </button>
        )}
      </footer>
    </section>
  );
}

export function IncidentCard({ original }: { original: Card }) {
  const lab = useContext(LabContext);
  // The transcript already holds the original. Only a refresh is news.
  const [refreshed, setResult] = useShared("Incidents", "card", null as Card | null);
  const result = refreshed ?? original;
  const [issue, setIssue] = useShared("Incidents", "problem", "");
  const [busy, work] = useBusy();
  if (!lab) return null;
  if (!lab.view.desk)
    return (
      <section className="lab-card" aria-label="Incident result">
        <strong>
          {original.kind === "results"
            ? queryTitle(original.query)
            : original.kind === "proposal"
              ? original.proposal.record + " · " + original.proposal.title
              : original.row.title}
        </strong>
        <footer className="panel-actions">
          <button
            type="button"
            onClick={() =>
              void lab.act(GALLERY.Incidents.actions.open, { title: "Incident lab", page: 0 })
            }
          >
            Open incident lab
          </button>
        </footer>
      </section>
    );
  if (result.kind === "proposal") return <Decision proposal={result.proposal} />;
  const rows = result.kind === "results" ? result.rows : [result.row];
  async function refresh() {
    setIssue("");
    await work(async () => {
      try {
        if (result.kind === "proposal") return;
        const data =
          result.kind === "results"
            ? await request(GALLERY.Incidents.actions.find, { query: result.query })
            : await request(GALLERY.Incidents.actions.inspect, { record: result.row.id });
        setResult(cardSchema.parse(data));
      } catch {
        setIssue("Couldn’t refresh. The previous result is still here.");
      }
    });
  }
  return (
    <section className="lab-card" aria-label="Incident result">
      <strong>
        {result.kind === "results"
          ? rows.length === 1
            ? "1 match"
            : rows.length + " matches"
          : "Evidence"}
      </strong>
      {result.kind === "results" && <p>{filterSummary(result.query)}</p>}
      {rows.map((r) => (
        <button
          className="result-row"
          type="button"
          key={r.id}
          onClick={() => {
            lab.update({ selected: r.id });
            lab.reveal();
          }}
        >
          {r.id} · {r.title}
          <small>
            {r.priority} · {r.owner} · Due {r.due}
          </small>
        </button>
      ))}
      {result.kind === "detail" ? (
        <details>
          <summary>Show {result.row.notes.length} work notes</summary>
          <Notes row={result.row} />
        </details>
      ) : (
        <small>Saved views look up matching records each time you open them.</small>
      )}
      <small>As of {timestamp(result.at)}</small>
      {issue && <p role="alert">{issue}</p>}
      <footer className="panel-actions">
        {result.kind === "results" && (
          <SaveQueue key={JSON.stringify(result.query)} query={result.query} />
        )}
        <button type="button" onClick={() => void refresh()} disabled={busy}>
          Refresh
        </button>
      </footer>
    </section>
  );
}
