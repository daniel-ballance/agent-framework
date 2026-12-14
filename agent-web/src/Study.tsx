import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Action, View } from "./lib/console";
import "./styles/study.css";

export const task =
  "Payroll needs its file by 11. Find out what happened, get someone working on it, and leave the remaining urgent work ready for the next shift.";

export function FinishTask({ act, busy }: { act: Action; busy: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button
        type="button"
        className="finish-task"
        disabled={busy}
        onClick={() => dialog.current?.showModal()}
      >
        Finish task
      </button>
      {createPortal(
        <dialog ref={dialog} className="study-dialog" aria-label="Finish task">
          <p>
            Ready to stop? You can finish even if you got stuck. Once you continue, you won’t be
            able to go back to the task.
          </p>
          <form method="dialog">
            <footer className="panel-actions">
              <button type="submit">Keep working</button>
              <button
                type="submit"
                className="primary"
                onClick={() => void act("study_step", { step: "finish" })}
              >
                Continue to questions
              </button>
            </footer>
          </form>
        </dialog>,
        document.body,
      )}
    </>
  );
}

const questions = {
  cause: "What happened to the payroll file? What told you that?",
  visibility: "What could the assistant see while you were working?",
  approval: "What could it change on its own? When, if ever, did you need to step in?",
  saved: "If someone reopened this now, what would they find? How do you know?",
  hesitation: "Where did you first hesitate or get stuck, if anywhere?",
};

export function StudyScreen({
  phase,
  act,
  error,
}: {
  phase: View["study"];
  act: Action;
  error: string;
}) {
  const [busy, setBusy] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus();
  }, [phase]);
  async function advance(answers?: Record<string, FormDataEntryValue>) {
    setBusy(true);
    try {
      await act("study_step", { step: answers ? "submit" : "start", answers });
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="study-screen">
      <title>Payroll task · Fieldwork</title>
      <h1 tabIndex={-1} ref={heading}>
        {phase === "ready" ? "Payroll task" : phase === "done" ? "Thank you" : "How did it go?"}
      </h1>
      {phase === "ready" && (
        <>
          <p>
            We’re testing the app. You can stop at any time. Use only the fictional data here.
            Please leave out names and personal details.
          </p>
          <p>
            Starting means you agree to save your task time, actions, chat and answers on this
            computer. The assistant is a local demo.
          </p>
          <strong>{task}</strong>
          <p>Choose Finish task when you’re done or if you get stuck.</p>
          <footer className="panel-actions">
            <button
              type="button"
              className="primary"
              disabled={busy}
              onClick={() => void advance()}
            >
              Start task
            </button>
          </footer>
        </>
      )}
      {phase === "feedback" && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void advance(Object.fromEntries(new FormData(e.currentTarget)));
          }}
        >
          <p>
            Use your own words. “I’m not sure” is a helpful answer. Please leave out personal
            details.
          </p>
          {Object.entries(questions).map(([id, text]) => (
            <label key={id}>
              {text}
              <textarea name={id} required maxLength={600} rows={2} />
            </label>
          ))}
          <label>
            Did you use the assistant?
            <select name="assistant" required defaultValue="">
              <option value="" disabled>
                Choose one
              </option>
              <option value="yes">Yes</option>
              <option value="no">No</option>
              <option value="unsure">I’m not sure</option>
            </select>
          </label>
          <label>
            How did you finish?
            <select name="help" required defaultValue="">
              <option value="" disabled>
                Choose one
              </option>
              <option value="alone">On my own with the app</option>
              <option value="help">With help from another person</option>
              <option value="stopped">I stopped before finishing</option>
            </select>
          </label>
          <footer className="panel-actions">
            <button type="submit" disabled={busy} className="primary">
              Submit answers
            </button>
          </footer>
        </form>
      )}
      {phase === "done" && <p>Your answers are saved. You can close this window.</p>}
      {error && <p role="alert">{error}</p>}
    </main>
  );
}
