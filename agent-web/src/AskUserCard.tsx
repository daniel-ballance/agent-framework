import { useId, useState, type FormEvent } from "react";
import type { AskUserQuestion, PendingAnswer } from "./lib/conversation";

type Props = {
  callId: string;
  questions: AskUserQuestion[];
  disabled?: boolean;
  onSubmit: (answer: PendingAnswer) => Promise<void>;
};

export function AskUserCard({ callId, questions, disabled = false, onSubmit }: Props) {
  const baseId = useId();
  const [selected, setSelected] = useState<Record<string, string[]>>({});
  const [custom, setCustom] = useState<Record<string, string>>({});
  const [error, setError] = useState("");

  function toggle(header: string, label: string, multiSelect: boolean) {
    setError("");
    setCustom((prev) => (prev[header] ? { ...prev, [header]: "" } : prev));
    setSelected((prev) => {
      const current = prev[header] ?? [];
      if (!multiSelect) return { ...prev, [header]: [label] };
      const next = current.includes(label)
        ? current.filter((item) => item !== label)
        : [...current, label];
      return { ...prev, [header]: next };
    });
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (disabled) return;
    const answers = questions.map((question) => {
      const typed = (custom[question.header] ?? "").trim();
      if (typed) {
        return { header: question.header, selected: [], customAnswer: typed };
      }
      return { header: question.header, selected: selected[question.header] ?? [] };
    });
    const missing = answers.find((item) => !item.customAnswer && item.selected.length === 0);
    if (missing) {
      setError(`Choose an option or enter an answer for "${missing.header}".`);
      return;
    }
    setError("");
    await onSubmit({ callId, answers });
  }

  return (
    <form
      className="ask-user-card"
      aria-labelledby={`${baseId}-heading`}
      onSubmit={(event) => void handleSubmit(event)}
      noValidate
    >
      <p id={`${baseId}-heading`} className="ask-user-heading">
        Agent needs your input
      </p>
      {questions.map((question, qIndex) => {
        const groupName = `${baseId}-q-${qIndex}`;
        const picked = selected[question.header] ?? [];
        const customValue = custom[question.header] ?? "";
        const customId = `${groupName}-other`;
        return (
          <fieldset key={question.header} className="ask-user-group" disabled={disabled}>
            <legend>
              <span className="ask-user-header">{question.header}</span> — {question.question}
            </legend>
            <div className="ask-user-options">
              {question.options.map((option, oIndex) => {
                const inputId = `${groupName}-opt-${oIndex}`;
                const descId = option.description ? `${inputId}-desc` : undefined;
                const checked = !customValue && picked.includes(option.label);
                return (
                  <div key={option.label} className="ask-user-option">
                    <input
                      id={inputId}
                      type={question.multiSelect ? "checkbox" : "radio"}
                      name={groupName}
                      value={option.label}
                      checked={checked}
                      aria-describedby={descId}
                      onChange={() => toggle(question.header, option.label, question.multiSelect)}
                    />
                    <label htmlFor={inputId}>
                      <span>{option.label}</span>
                      {option.description && (
                        <small id={descId} className="ask-user-desc">
                          {option.description}
                        </small>
                      )}
                    </label>
                  </div>
                );
              })}
            </div>
            <div className="ask-user-custom">
              <label htmlFor={customId}>Other answer (optional)</label>
              <input
                id={customId}
                type="text"
                name={`${groupName}-custom`}
                maxLength={1000}
                value={customValue}
                onChange={(event) => {
                  const value = event.target.value;
                  setError("");
                  setCustom((prev) => ({ ...prev, [question.header]: value }));
                  if (value.trim()) {
                    setSelected((prev) => ({ ...prev, [question.header]: [] }));
                  }
                }}
              />
            </div>
          </fieldset>
        );
      })}
      {error && (
        <p role="alert" className="ask-user-error">
          {error}
        </p>
      )}
      <footer className="panel-actions ask-user-actions">
        <button type="submit" disabled={disabled}>
          Send answer
        </button>
        <button
          type="button"
          disabled={disabled}
          onClick={() => void onSubmit({ callId, answers: [], cancelled: true })}
        >
          Skip
        </button>
      </footer>
    </form>
  );
}
