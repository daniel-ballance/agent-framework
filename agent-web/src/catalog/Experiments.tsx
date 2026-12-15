import { GALLERY } from "./gallery";
import { useContext } from "react";
import { createComponentImplementation } from "@a2ui/react";
import { AgentLevel, blockProps } from "./shared";
import { useBusy, useShared } from "./state";
import { call } from "../lib/console";
import type { Experiment, Turn } from "../lib/trials";
import "../styles/experiments.css";

const topics = [
  [
    "Two ways to ask",
    "Do the form and the assistant make the same request?",
    "Choose an owner for payroll. Prepare the change yourself, then ask the assistant to do the same.",
  ],
  [
    "Permissions",
    "What changes when you give the assistant more access?",
    "Try “Give this to Jo” with different permissions. The setting only applies here.",
  ],
  [
    "Approval",
    "When does the owner actually change?",
    "Prepare an assignment, then decide whether to keep it. Check the saved owner after each step.",
  ],
  [
    "Memory",
    "What does “this” mean after you switch records?",
    "The first question is about payroll. Choose what to select before the second question.",
  ],
  [
    "Competing edits",
    "What if someone else gets there first?",
    "Prepare a change for Jo. Then let a coworker assign Sam before you try to approve your older draft.",
  ],
  [
    "Lost reply",
    "Did the change stick?",
    "Approve a change and interrupt the reply. The console will look up the result before you try again.",
  ],
] as const;

function Evidence({ turn, context = false }: { turn: Turn; context?: boolean }) {
  return (
    <div className="experiment-evidence">
      <h3>{turn.selection.selected ?? "Nothing selected"}</h3>
      <strong>“{turn.request}”</strong>
      <p>{turn.answer.replaceAll("**", "")}</p>
      <details>
        <summary>{context ? "What the assistant received" : "See the calls"}</summary>
        {context && (
          <>
            <h3>Instructions and current record</h3>
            <pre>{turn.instructions}</pre>
            {turn.history && (
              <>
                <h3>Earlier messages and tool results</h3>
                <pre>{turn.history}</pre>
              </>
            )}
          </>
        )}
        <h3>Calls made</h3>
        <pre>{turn.calls.length ? JSON.stringify(turn.calls, null, 2) : "No tool called"}</pre>
      </details>
    </div>
  );
}

function Finish({ result }: { result: Experiment }) {
  const outcome = result.outcome;
  if (!outcome) return null;
  const { owner, version, receipts, error, activity } = outcome;
  return (
    <div className="experiment-evidence">
      <h3>Saved owner</h3>
      <strong>
        {owner} · Version {version}
      </strong>
      <p>
        {outcome.result === "cancelled"
          ? "You cancelled. The owner stayed the same."
          : outcome.result === null
            ? "The older draft was rejected. Read the latest record before making another change."
            : error
              ? "The save succeeded. The console found your approval by its request ID. No retry was needed."
              : "Your approval saved the assignment."}
      </p>
      <details>
        <summary>Check the saved result</summary>
        <p>
          {receipts} decision recorded · Your request is{" "}
          {outcome.result ?? "absent from the saved decisions"}.
        </p>
        <pre>{result.proposal?.operation}</pre>
        {error && <p>{error}</p>}
        <ol>
          {activity.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ol>
      </details>
    </div>
  );
}

function Lesson({ index }: { index: number }) {
  const limit = useContext(AgentLevel);
  const [level, setLevel] = useShared("Experiments", "level", Math.min(1, limit));
  const [owner, setOwner] = useShared("Experiments", "owner", "Jo");
  const [selected, setSelected] = useShared("Experiments", "selected", "INC003");
  const [manual, setManual] = useShared(
    "Experiments",
    "manual",
    undefined as Experiment | undefined,
  );
  const [result, setResult] = useShared(
    "Experiments",
    "result",
    undefined as Experiment | undefined,
  );
  const [runs, setRuns] = useShared("Experiments", "runs", {} as Record<number, Experiment>);
  const [busy, work] = useBusy();
  const [error, setError] = useShared("Experiments", "problem", "");
  const topic = topics[index]!;
  const [announcement, setAnnouncement] = useShared("Experiments", "outcome", "");
  const allowed = limit >= 2;
  const proposal = result?.proposal;
  const run = (mode: string, decision?: string) => work(() => attempt(mode, decision));
  async function attempt(mode: string, decision?: string) {
    setError("");
    try {
      const { experiment } = await call(GALLERY.Experiments.actions.run, {
        mode,
        owner,
        selected: selected || null,
        level: index === 1 ? level : Math.min(limit, 2),
        ...(decision ? { proposal, decision } : {}),
      });
      if (!experiment) throw new Error();
      setAnnouncement(
        experiment.outcome
          ? `Saved owner is ${experiment.outcome.owner}.`
          : experiment.proposal
            ? `Draft prepared for ${experiment.proposal.after}. No change saved.`
            : (experiment.turns.at(-1)?.answer ?? "The assistant is off."),
      );
      if (index === 0 && mode === "manual") setManual(experiment);
      else if (index === 1) setRuns({ ...runs, [level]: experiment });
      else setResult(experiment);
    } catch {
      setError("The exercise couldn’t finish. Check the connection and try again.");
    }
  }
  const manualCall = manual?.manual;
  const chatCall = result?.turns[0]?.calls[0];
  const same =
    manualCall &&
    chatCall &&
    manualCall.tool === chatCall.tool &&
    ["record", "field", "value"].every(
      (key) => manualCall.arguments[key] === chatCall.arguments[key],
    );
  const staged = index === 2 || index >= 4;
  const unavailable = limit === 0 && (index === 1 || index === 3);
  return (
    <section className="experiment-body" aria-busy={busy}>
      <h2>{topic[1]}</h2>
      <p>{topic[2]}</p>
      {index !== 3 && (
        <div className="experiment-strip">
          <b>INC001 · Payroll export failed</b>
          {!result?.outcome && <span>Saved owner · Unassigned</span>}
        </div>
      )}
      {unavailable ? (
        <p>The assistant is off. Try Approval using the form.</p>
      ) : (
        <>
          {index === 0 && (
            <>
              <div className="experiment-controls">
                <label>
                  New owner
                  <select
                    value={owner}
                    disabled={busy}
                    onChange={(e) => {
                      setOwner(e.target.value);
                      setManual(undefined);
                      setResult(undefined);
                    }}
                  >
                    <option>Jo</option>
                    <option>Sam</option>
                  </select>
                </label>
                <footer className="panel-actions">
                  <button type="button" disabled={busy} onClick={() => void run("manual")}>
                    Review from form
                  </button>
                  {allowed && (
                    <button type="button" disabled={busy} onClick={() => void run("ask")}>
                      Ask “Give this to {owner}”
                    </button>
                  )}
                </footer>
              </div>
              {!allowed && <p>Drafting through chat needs level 2. You can still use the form.</p>}
              <div className="experiment-pair">
                {manualCall && (
                  <div className="experiment-evidence">
                    <h3>Your form</h3>
                    <strong>Draft for {manual.proposal?.after}</strong>
                    <details>
                      <summary>See the form call</summary>
                      <pre>{JSON.stringify(manualCall, null, 2)}</pre>
                    </details>
                  </div>
                )}
                {chatCall && (
                  <div className="experiment-evidence">
                    <h3>Assistant</h3>
                    <strong>Draft for {proposal?.after}</strong>
                    <details>
                      <summary>See the assistant call</summary>
                      <pre>{JSON.stringify(chatCall, null, 2)}</pre>
                    </details>
                  </div>
                )}
              </div>
              {same && (
                <p>
                  Both used the same tool with the same values. Each draft has its own ID. Neither
                  has changed the owner.
                </p>
              )}
            </>
          )}
          {index === 1 && (
            <>
              <div className="experiment-controls">
                <label>
                  Assistant access
                  <select
                    disabled={busy}
                    value={level}
                    onChange={(e) => setLevel(Number(e.target.value))}
                  >
                    <option value={0}>0 · Off</option>
                    <option value={1}>1 · Read only</option>
                    {allowed && <option value={2}>2 · Draft changes</option>}
                    {limit >= 3 && <option value={3}>3 · Build views elsewhere</option>}
                  </select>
                </label>
                <footer className="panel-actions">
                  <button type="button" disabled={busy} onClick={() => void run("ask")}>
                    Ask “Give this to Jo”
                  </button>
                </footer>
              </div>
              {!allowed && <p>This console allows read access only.</p>}
              {Object.entries(runs).map(([n, r]) => (
                <div key={n}>
                  <h3>Level {n}</h3>
                  {n === "0" && (
                    <p>
                      The assistant is off. No message reached a model. You can still use the form.
                    </p>
                  )}
                  {r.turns.map((t) => (
                    <Evidence key={t.request} turn={t} />
                  ))}
                </div>
              ))}
              {runs[3] && (
                <p>
                  Level 3 adds tools elsewhere. Inside the lab, the assistant still needs your
                  approval.
                </p>
              )}
            </>
          )}
          {index === 3 && (
            <>
              <div className="experiment-controls">
                <label>
                  Second selection
                  <select
                    disabled={busy}
                    value={selected}
                    onChange={(e) => {
                      setSelected(e.target.value);
                      setResult(undefined);
                    }}
                  >
                    <option value="INC001">Keep payroll</option>
                    <option value="INC003">Switch to invoices</option>
                    <option value="">Clear selection</option>
                  </select>
                </label>
                <footer className="panel-actions">
                  <button type="button" disabled={busy} onClick={() => void run("memory")}>
                    Run both questions
                  </button>
                </footer>
              </div>
              <div className="experiment-pair">
                {result?.turns.map((t) => (
                  <Evidence key={t.request} turn={t} context />
                ))}
              </div>
              {result && (
                <p>
                  The earlier messages stay in the conversation. The current selection tells the
                  assistant which incident you mean now.
                </p>
              )}
            </>
          )}
          {staged && (
            <>
              {!proposal && (
                <footer className="panel-actions">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void run(allowed ? "ask" : "manual")}
                  >
                    {allowed ? "Ask for a draft" : "Prepare from form"}
                  </button>
                </footer>
              )}
              {proposal && (
                <div className="experiment-evidence">
                  <h3>{result?.outcome ? "Original draft" : "Waiting for you · Unsaved"}</h3>
                  <strong>
                    {proposal.title} · Owner {proposal.before} → {proposal.after}
                  </strong>
                  <small>Based on version {proposal.version}</small>
                  {!result?.outcome && (
                    <footer className="panel-actions">
                      <button
                        className="primary"
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void run(
                            "decide",
                            index === 4 ? "conflict" : index === 5 ? "interrupt" : "approve",
                          )
                        }
                      >
                        {index === 4
                          ? "Let Sam take it, then try approval"
                          : index === 5
                            ? "Approve and interrupt reply"
                            : "Approve assignment"}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void run("decide", "cancel")}
                      >
                        Cancel draft
                      </button>
                    </footer>
                  )}
                </div>
              )}
              {result?.outcome && (
                <>
                  <Finish result={result} />
                  <footer className="panel-actions">
                    <button type="button" onClick={() => setResult(undefined)}>
                      Start again
                    </button>
                  </footer>
                </>
              )}
            </>
          )}
        </>
      )}
      <span className="experiment-status" role="status">
        {busy ? "Running exercise…" : announcement}
      </span>
      {error && <p role="alert">{error}</p>}
    </section>
  );
}

function Experiments() {
  const [index, setIndex] = useShared("Experiments", "lesson", 0);
  return (
    <div className="experiments">
      <p>
        {useContext(AgentLevel) === 0
          ? "The assistant is off. Try the form, approval and recovery exercises."
          : "These exercises use a local, scripted assistant and fresh sample records."}{" "}
        Your queue stays as it is.
      </p>
      <div className="experiment-layout">
        <div role="group" aria-label="Choose an experiment" className="experiment-list">
          {topics.map(([name], i) => (
            <button key={name} type="button" aria-pressed={i === index} onClick={() => setIndex(i)}>
              <span>{i + 1}</span>
              {name}
            </button>
          ))}
        </div>
        <Lesson index={index} key={index} />
      </div>
    </div>
  );
}
export const experiments = createComponentImplementation(
  { name: "Experiments", schema: blockProps },
  () => <Experiments />,
);
