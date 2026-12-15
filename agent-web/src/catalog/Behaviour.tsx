import { GALLERY } from "./gallery";
import { createComponentImplementation } from "@a2ui/react";
import { useContext, useEffect, useState } from "react";
import { z } from "zod";
import { call } from "../lib/console";
import { ApplicationContext } from "../ApplicationContext";
import { blockProps } from "./shared";
import "../styles/practice.css";

const step = z.object({ selected: z.string(), prompt: z.string(), expect: z.string() });
const report = z.object({
  model: z.string(),
  instructions: z.string(),
  at: z.string(),
  error: z.string().nullable(),
  turns: z.array(
    z.object({
      step,
      answer: z.string(),
      outcome: z.string(),
      calls: z.array(z.object({ tool: z.string(), arguments: z.record(z.unknown()) })),
      before: z.number(),
      after: z.number(),
      problems: z.array(z.string()),
      words: z.number(),
      review: z.array(z.string()),
    }),
  ),
});
const lab = z.object({
  names: z.array(z.string()),
  scene: z.object({ name: z.string(), app: z.string(), steps: z.array(step) }),
  reports: z.array(report),
});
type Report = z.infer<typeof report>;

function Transcript({ trace }: { trace: Report }) {
  return (
    <>
      {trace.error && (
        <p role="alert">
          This run stopped ({trace.error}). Incomplete conversations need another run.
        </p>
      )}
      {trace.instructions && (
        <details>
          <summary>Instructions for this run</summary>
          <p>{trace.instructions}</p>
        </details>
      )}
      <ol className="practice-list">
        {trace.turns.map((t, i) => (
          <li key={i}>
            <h3>
              Turn {i + 1} · {t.step.selected} selected
            </h3>
            <strong>{t.step.prompt}</strong>
            <blockquote>{t.answer.replaceAll("**", "")}</blockquote>
            <p>
              <strong>Saved state</strong> · {t.outcome}
            </p>
            <p>
              <strong>Expected</strong> · {t.step.expect}
            </p>
            {t.problems.length ? (
              t.problems.map((p) => (
                <p key={p} className="attention">
                  {p}
                </p>
              ))
            ) : (
              <p className="confirmed">Checks passed</p>
            )}
            <details>
              <summary>
                {t.calls.length} tool calls · revision {t.before} → {t.after} · {t.words} words
              </summary>
              <pre>{JSON.stringify(t.calls, null, 2)}</pre>
            </details>
            {t.review.map((flag) => (
              <p key={flag} className="attention">
                {flag}
              </p>
            ))}
          </li>
        ))}
      </ol>
    </>
  );
}

function Lab() {
  const [scene, setScene] = useState(0);
  const [selection, setSelection] = useState(0);
  const [run, setRun] = useState(0);
  const [data, setData] = useState<z.infer<typeof lab>>();
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(true);
  useEffect(() => {
    let stopped = false;
    async function load() {
      try {
        const response = await call(GALLERY.Behaviour.actions.replay, { scene, play: run > 0 });
        if (!stopped) setData(lab.parse(response.behaviour));
      } catch {
        if (!stopped) setError(true);
      } finally {
        if (!stopped) setBusy(false);
      }
    }
    void load();
    return () => {
      stopped = true;
    };
  }, [scene, run]);
  function reset() {
    setBusy(true);
    setSelection(0);
    setError(false);
  }
  const trace = data?.reports[selection];
  return (
    <div className="practice">
      <p>
        Check how the assistant handles a change of mind. Each conversation uses fresh fictional
        records and real tools. The local replay uses a script. Saved model runs come from the same
        exercise.
      </p>
      <section className="practice-box">
        <div className="practice-actions">
          {data && (
            <label>
              Conversation
              <select
                value={scene}
                disabled={busy}
                onChange={(e) => {
                  reset();
                  setScene(Number(e.currentTarget.value));
                  setRun(0);
                }}
              >
                {data.names.map((name, i) => (
                  <option key={name} value={i}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
        {busy ? (
          <progress aria-label="Loading conversation" />
        ) : error ? (
          <p role="alert">Couldn’t load the conversation. Try again.</p>
        ) : (
          data && (
            <>
              <h2>
                {data.scene.app === "access" ? "Access review" : "Incident lab"} ·{" "}
                {data.scene.steps.length} turns
              </h2>
              {trace ? (
                <>
                  <label>
                    Recorded run
                    <select
                      value={selection}
                      onChange={(e) => setSelection(Number(e.currentTarget.value))}
                    >
                      {data.reports.map((r, i) => (
                        <option value={i} key={r.at}>
                          {r.model === "demo" ? "Local script" : r.model} ·{" "}
                          {new Date(r.at).toLocaleString()}
                        </option>
                      ))}
                    </select>
                  </label>
                  <Transcript trace={trace} />
                </>
              ) : (
                <ol>
                  {data.scene.steps.map((s) => (
                    <li key={s.prompt}>{s.prompt}</li>
                  ))}
                </ol>
              )}
            </>
          )
        )}
        <details>
          <summary>How to compare models</summary>
          <p>
            Run <code>make behaviour MODELS="claude:sonnet"</code> with a configured provider and
            reopen this page. The command sends fictional prompts and records to that provider and
            may use your plan allowance. The page only reads saved results.
          </p>
          <p>
            The checks look at calls, saved state and wording. Read the answers yourself. A passing
            score can still hide a confusing reply.
          </p>
        </details>
        <footer className="panel-actions">
          <button
            disabled={busy}
            onClick={() => {
              reset();
              setRun(run + 1);
            }}
          >
            Run local replay
          </button>
        </footer>
      </section>
    </div>
  );
}
function Behaviour() {
  const context = useContext(ApplicationContext);
  return context ? <Lab /> : <p>Open the Agent behaviour lab to replay a conversation.</p>;
}
export const behaviour = createComponentImplementation(
  { name: "Behaviour", schema: blockProps },
  () => <Behaviour />,
);
