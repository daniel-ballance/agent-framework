import { GALLERY } from "./gallery";
import { createComponentImplementation } from "@a2ui/react";
import { useContext, useEffect, useState, type ContextType } from "react";
import { ApplicationContext } from "../ApplicationContext";
import { Experience } from "../Modes";
import { call, type Action } from "../lib/console";
import {
  available,
  dateLabel,
  investigation,
  purchasing,
  versions,
  type Progress,
  type Purchasing,
  type Finding,
} from "../lib/procurement";
import { blockProps } from "./shared";
import "../styles/practice.css";

type App = NonNullable<ContextType<typeof ApplicationContext>>;
type Controls = { book: Purchasing["book"]; act: Action; busy: boolean };

function Help({ item, book, act, busy, app }: Controls & { item: Finding; app: App }) {
  const row = item.contract;
  const draft = book.drafts[row.id];
  const received = typeof draft?.result === "number" && draft.item.contract.version === row.version;
  return (
    <article className="purchase-detail">
      <h3>{row.supplier}</h3>
      <p>
        {row.owner ?? "No owner"} · ${row.annual.toLocaleString("en-US")} per year
      </p>
      <dl>
        <div>
          <dt>Renews</dt>
          <dd>{dateLabel(row.renewal)}</dd>
        </div>
        <div>
          <dt>Give notice by</dt>
          <dd>{dateLabel(item.deadline)}</dd>
        </div>
      </dl>
      <details>
        <summary>Why this date?</summary>
        <p>
          Count back {row.notice} days from {dateLabel(row.renewal)}. Miss that deadline and the
          agreement may renew automatically.
        </p>
      </details>
      <div>
        <strong>
          {received ? "Awaiting approval" : item.due ? "Decision due soon" : "Notice period"}
        </strong>
        <p>{received ? `Receipt #${draft?.result} · Review the request below.` : item.evidence}</p>
        {item.due && item.exception && <p className="attention">{item.exception}</p>}
        {draft && !received && <p>See the request below for its latest status.</p>}
      </div>
      {(available(item, book) || app.view.agentEnabled) && (
        <footer className="panel-actions">
          {available(item, book) && (
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void act(GALLERY.Procurement.actions.prepare, { versions: versions([item]) })
              }
            >
              Prepare request
            </button>
          )}
          {app.view.agentEnabled && (
            <button
              type="button"
              onClick={() => {
                app.select(row.id);
                app.ask();
              }}
            >
              Ask about this contract
            </button>
          )}
        </footer>
      )}
    </article>
  );
}

function Search({ page, app, ...controls }: Controls & { page: Purchasing["page"]; app: App }) {
  const [query, setQuery] = useState(page.query);
  const item = page.items.find((f) => f.contract.id === app.selected) ?? page.items[0];
  const { selected, select } = app;
  const current = item?.contract.id ?? null;
  useEffect(() => {
    if (selected !== current) select(current);
  }, [selected, current, select]);
  function find(query: string, offset: number) {
    void controls.act(GALLERY.Procurement.actions.browse, { query, offset });
  }
  return (
    <section className="practice-box">
      <h2>Find a contract</h2>
      <form
        className="practice-actions"
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          find(query, 0);
        }}
      >
        <label>
          Supplier, owner or contract ID
          <input
            type="search"
            maxLength={100}
            value={query}
            onChange={(e) => setQuery(e.currentTarget.value)}
            placeholder="All contracts"
          />
        </label>
        <footer className="panel-actions">
          <button disabled={controls.busy} type="submit">
            {page.loaded ? "Search" : "Find contracts"}
          </button>
          {page.loaded && (
            <button
              type="button"
              disabled={controls.busy}
              onClick={() => find(page.query, page.offset)}
            >
              Refresh list
            </button>
          )}
        </footer>
      </form>
      {page.loaded && !item && (
        <p role="status">No matches. Clear your search to see all contracts.</p>
      )}
      {item && (
        <div className="purchase-grid">
          <div className="purchase-list">
            <h3>
              Page {page.offset / 3 + 1} {page.query && " · " + page.query}
            </h3>
            {page.items.map((f) => (
              <button
                type="button"
                key={f.contract.id}
                aria-pressed={current === f.contract.id}
                onClick={() => app.select(f.contract.id)}
              >
                <strong>{f.contract.supplier}</strong>
                <span>
                  {f.contract.id} ·{" "}
                  {f.contract.number ||
                  (typeof controls.book.drafts[f.contract.id]?.result === "number" &&
                    controls.book.drafts[f.contract.id]?.item.contract.version ===
                      f.contract.version)
                    ? "Requested"
                    : f.due
                      ? f.exception
                        ? "Needs help"
                        : "Due soon"
                      : "Later"}
                </span>
              </button>
            ))}
            <footer className="panel-actions">
              <button
                type="button"
                disabled={controls.busy || !page.offset}
                onClick={() => find(page.query, page.offset - 3)}
              >
                Previous
              </button>
              <button
                type="button"
                disabled={controls.busy || !page.more}
                onClick={() => find(page.query, page.offset + 3)}
              >
                Next
              </button>
            </footer>
          </div>
          <Help key={current} {...controls} item={item} app={app} />
        </div>
      )}
    </section>
  );
}

function Results({ progress, book, act, busy }: Controls & { progress: Progress }) {
  const [exclude, setExclude] = useState<string[]>([]);
  const filter = progress.mode === "exceptions";
  const findings = progress.findings.filter((f) => !filter || f.exception);
  const together = progress.mode === "delegate";
  const routine = progress.findings.filter(
    (f) => available(f, book) && progress.suggestions[f.contract.id],
  );
  const eligible = findings.filter((f) => available(f, book));
  const chosen = eligible.filter((f) => !exclude.includes(f.contract.id));
  return (
    <>
      <p role="status">
        <strong>
          {progress.checked} contracts checked across {progress.pages} pages.
        </strong>{" "}
        {filter
          ? `${findings.length} need your help. Routine drafts are set aside for review.`
          : `${findings.length} upcoming decisions.`}
      </p>
      {together && (
        <p>Step 2 of 3 · Check the suggested requests. You’ll review the drafts before sending.</p>
      )}
      <ul className="practice-list">
        {findings.map((f) => {
          const row = f.contract;
          const title = (
            <>
              <strong>{row.supplier}</strong> · ${row.annual.toLocaleString("en-US")} ·{" "}
              {dateLabel(f.deadline)}
            </>
          );
          return (
            <li key={row.id}>
              {together && available(f, book) ? (
                <label>
                  <input
                    type="checkbox"
                    checked={!exclude.includes(row.id)}
                    onChange={(e) =>
                      setExclude(
                        e.target.checked
                          ? exclude.filter((k) => k !== row.id)
                          : [...exclude, row.id],
                      )
                    }
                  />{" "}
                  {title}
                </label>
              ) : (
                <div>{title}</div>
              )}
              <p className={f.exception ? "attention" : ""}>{f.exception ?? f.evidence}</p>
              {book.drafts[row.id] && <p>See request below</p>}
              {!together && (
                <footer className="panel-actions">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void act(GALLERY.Procurement.actions.browse, { query: row.id, offset: 0 })
                    }
                  >
                    View {row.id}
                  </button>
                </footer>
              )}
            </li>
          );
        })}
      </ul>
      {filter && routine.length > 0 && (
        <details>
          <summary>Routine drafts ({routine.length})</summary>
          <p>Nothing has been sent. These suggestions are saved with the report.</p>
          <ul>
            {routine.map((f) => (
              <li key={f.contract.id}>{progress.suggestions[f.contract.id]}</li>
            ))}
          </ul>
          <footer className="panel-actions">
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void act(GALLERY.Procurement.actions.prepare, { versions: versions(routine) })
              }
            >
              Keep routine drafts
            </button>
          </footer>
        </details>
      )}
      {together && eligible.length === 0 && (
        <p>
          {Object.values(book.drafts).some((d) => d.result === "draft")
            ? "Step 3 of 3 · Review the drafts below and decide whether to send."
            : "No more drafts to prepare from this review."}
        </p>
      )}
      {together && eligible.length > 0 && (
        <footer className="panel-actions">
          <button
            type="button"
            disabled={busy || !chosen.length}
            onClick={() =>
              void act(GALLERY.Procurement.actions.prepare, { versions: versions(chosen) })
            }
          >
            Prepare selected ({chosen.length})
          </button>
        </footer>
      )}
    </>
  );
}

function Review(controls: Controls) {
  const {
    book: { job },
    act,
    busy,
  } = controls;
  const [progress, setProgress] = useState<Progress>();
  const [error, setError] = useState("");
  useEffect(() => {
    if (!job) return;
    let stopped = false;
    let timer: number | undefined;
    async function read() {
      try {
        const value = investigation.parse(
          (await call(GALLERY.Procurement.actions.progress)).investigation,
        );
        if (stopped || value.job !== job) return;
        setProgress(value);
        if (value.status === "running") timer = window.setTimeout(() => void read(), 500);
      } catch {
        if (!stopped) setError("Couldn’t retrieve the review. Start a new one.");
      }
    }
    void read();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [job]);
  const running = !!job && !error && (!progress || progress.status === "running");
  return (
    <section className="practice-box">
      <h2>Check every supplier</h2>
      <p>
        Review together to choose drafts, investigate in the background for a report, or see just
        the exceptions. Each check replaces the previous report.
      </p>
      <footer className="panel-actions" role="group" aria-label="Start a check">
        {(
          [
            ["delegate", "Review together"],
            ["investigate", "Investigate"],
            ["exceptions", "Exceptions only"],
          ] as const
        ).map(([mode, label]) => (
          <button
            type="button"
            key={mode}
            disabled={busy || running}
            aria-pressed={mode === progress?.mode}
            onClick={() => void act(GALLERY.Procurement.actions.review, { mode })}
          >
            {label}
          </button>
        ))}
      </footer>
      {running && (
        <div>
          <progress aria-label="Checking contracts" /> Step 1 · {progress?.checked ?? 0} checked.
          You can leave and return.
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      {progress?.status === "failed" && <p role="alert">{progress.error} No requests were sent.</p>}
      {progress?.status === "ready" && <Results {...controls} progress={progress} />}
    </section>
  );
}

function Requests({ book, act, busy }: Controls) {
  const drafts = [...Object.values(book.drafts), ...book.previous];
  if (!drafts.length) return null;
  const unknown = drafts.some((d) => d.result === "unknown");
  const unsent = drafts.filter((d) => d.result === "draft" || d.result === "unsent").length;
  const send = (action: string) => void act(GALLERY.Procurement.actions.decide, { action });
  const outcomes = {
    draft: "Draft · not sent",
    unsent: "Not received · safe to retry",
    unknown: "No confirmation · check receipts",
    changed: "Price or terms changed · refresh and prepare again",
  };
  return (
    <section className="practice-box">
      <h2>Review requests</h2>
      <p>Sending asks Purchasing for approval. It won’t renew the contracts.</p>
      <ul className="practice-list">
        {drafts.map((d) => (
          <li key={d.item.contract.id + "-" + d.item.contract.version}>
            <p>{d.text}</p>
            <strong className={typeof d.result === "number" ? "confirmed" : "attention"}>
              {typeof d.result === "number"
                ? `Receipt #${d.result} · awaiting approval`
                : outcomes[d.result]}
            </strong>
          </li>
        ))}
      </ul>
      <footer className="panel-actions">
        {unknown ? (
          <button type="button" disabled={busy} onClick={() => send("check")}>
            Check receipts
          </button>
        ) : (
          unsent > 0 && (
            <button type="button" className="primary" disabled={busy} onClick={() => send("send")}>
              Send for approval ({unsent})
            </button>
          )
        )}
        {!unknown && drafts.some((d) => typeof d.result === "string") && (
          <button type="button" disabled={busy} onClick={() => send("discard")}>
            Discard unsent drafts
          </button>
        )}
      </footer>
    </section>
  );
}

function Simulator({ book, busy, act, selected }: Controls & { selected: string | null }) {
  return (
    <section className="practice-box">
      <details>
        <summary>Practice a service problem</summary>
        <p>
          Changes affect every buyer in this exercise. Last exercise setting · {book.fault}. Buyer
          access is {book.buyer ? "enabled" : "suspended"}.
        </p>
        <p>
          Try interrupting a batch. Purchasing will save the first request and disconnect. Check
          receipts to find out which requests still need sending.
        </p>
        <details>
          <summary>Start over</summary>
          <p>
            This restores all eight fictional contracts and clears every buyer’s drafts, receipts
            and current review.
          </p>
          <footer className="panel-actions">
            <button
              type="button"
              disabled={busy}
              onClick={() => void act(GALLERY.Procurement.actions.simulate, { mode: "reset" })}
            >
              Reset practice contracts
            </button>
          </footer>
        </details>
        <footer className="panel-actions">
          {[
            ["slow", "Slow searches"],
            ["limit", "Limit next call"],
            ["offline", "Go offline"],
            ["normal", "Restore service"],
            ["edit", "Change selected price"],
            [book.buyer ? "deny" : "allow", book.buyer ? "Suspend buyer" : "Restore buyer"],
            ["interrupt", "Interrupt next batch"],
          ].map(([mode, title]) => (
            <button
              type="button"
              key={mode}
              disabled={busy || (mode === "edit" && !selected)}
              onClick={() =>
                void act(GALLERY.Procurement.actions.simulate, { mode, contract: selected })
              }
            >
              {title}
            </button>
          ))}
        </footer>
      </details>
    </section>
  );
}

function Workspace({ data, app }: { data: Purchasing; app: App }) {
  const [busy, setBusy] = useState(false);
  const mode = useContext(Experience);
  const { page, book } = data;
  const act: Action = async (name, args) => {
    if (busy) return false;
    setBusy(true);
    try {
      return await app.act(name, args);
    } finally {
      setBusy(false);
    }
  };
  const controls = { book, act, busy };
  return (
    <div className="practice">
      <div className="practice-intro">
        <h2>Which contracts need a decision?</h2>
        <p>
          Today is 1 April 2027. Find notice deadlines in the next 30 days. Start with Aster Hosting
          or check every supplier.
        </p>
      </div>
      <Search key={page.query} {...controls} page={page} app={app} />
      <Review key={book.job} {...controls} />
      <div role="status">{busy ? "Working with Purchasing…" : book.message}</div>
      <Requests {...controls} />
      {mode !== "Use it" && <Simulator {...controls} selected={app.selected} />}
    </div>
  );
}

function Procurement({ data }: { data: unknown }) {
  const app = useContext(ApplicationContext);
  const parsed = purchasing.safeParse(data);
  if (!app || !parsed.success) return <p>Open Procurement to work with contracts.</p>;
  return <Workspace data={parsed.data} app={app} />;
}
export const procurement = createComponentImplementation(
  { name: "Procurement", schema: blockProps },
  ({ props }) => <Procurement data={props.data} />,
);
