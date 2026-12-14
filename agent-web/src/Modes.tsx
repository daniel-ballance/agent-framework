import { createContext, useState } from "react";
import { CalendarClock, ClipboardCheck, FileSearch, ArrowRight } from "lucide-react";
import { call, type View } from "./lib/console";
import { PRODUCT } from "./lib/product";
import "./styles/modes.css";

const modes = ["Use it", "Understand it", "Build it"] as const;
type Mode = (typeof modes)[number];
export const Experience = createContext<Mode>("Understand it");

export function useMode() {
  const [mode, setMode] = useState<Mode>(() => {
    try {
      const saved = localStorage.getItem("fieldwork.mode");
      return (
        modes.find((m) => m === saved) ??
        (localStorage.getItem("fieldwork.builder") === "on" ? "Build it" : "Use it")
      );
    } catch {
      return "Use it";
    }
  });
  function choose(next: Mode) {
    setMode(next);
    try {
      localStorage.setItem("fieldwork.mode", next);
    } catch {
      /* The current tab still works without storage. */
    }
  }
  return { mode, choose };
}

export function ModeSwitch({
  mode,
  choose,
  disabled,
}: {
  mode: Mode;
  choose: (next: Mode) => void;
  disabled: boolean;
}) {
  return (
    <div className="modes" role="group" aria-label="How to explore">
      {modes.map((m) => (
        <button
          type="button"
          key={m}
          disabled={disabled}
          aria-pressed={m === mode}
          onClick={() => choose(m)}
        >
          {m}
        </button>
      ))}
      <select
        aria-label="How to explore"
        disabled={disabled}
        value={mode}
        onChange={(e) => choose(e.currentTarget.value as Mode)}
      >
        {modes.map((m) => (
          <option key={m}>{m}</option>
        ))}
      </select>
    </div>
  );
}

type Open = (title: string, page?: number) => void;
const icons: Record<string, typeof FileSearch> = {
  calendar: CalendarClock,
  clipboard: ClipboardCheck,
};
export function TaskHome({ view, open }: { view: View; open: Open }) {
  return (
    <main className="task-home">
      <div>
        <p className="task-intro">{PRODUCT.name} · Practice workspace</p>
        <h1 id="content" tabIndex={-1}>
          What would you like to try?
        </h1>
        <p>
          Work with fictional records{view.agentEnabled ? " on your own or with the assistant" : ""}
          . Nothing here affects a real account.
        </p>
        <div className="task-choices">
          {view.examples?.map(({ title, label, task, icon, detail }) => {
            const Icon = (icon && icons[icon]) || FileSearch;
            return (
              <section key={title}>
                <Icon aria-hidden="true" />
                <h2>{task ?? title}</h2>
                {detail && <p>{detail}</p>}
                <button type="button" onClick={() => open(title, 0)}>
                  {label}
                  <ArrowRight aria-hidden="true" />
                </button>
              </section>
            );
          })}
        </div>
        <p>
          Choose <strong>Understand it</strong> to follow a decision or <strong>Build it</strong> to
          see how to adapt the app.
        </p>
      </div>
    </main>
  );
}

function Inspector() {
  const [info, setInfo] = useState<View["implementation"]>();
  const [error, setError] = useState(false);
  async function load() {
    setError(false);
    try {
      setInfo((await call("describe_application")).implementation);
    } catch {
      setError(true);
    }
  }
  return (
    <details
      onToggle={(e) => {
        if (e.currentTarget.open) void load();
      }}
    >
      <summary>Assistant instructions and tool schemas</summary>
      {error ? (
        <p role="alert">Couldn’t read tools. Reopen to retry.</p>
      ) : info ? (
        <>
          <p>{info.instructions}</p>
          {Object.entries(info.schemas).map(([name, schema]) => (
            <details key={name}>
              <summary>
                <code>{name}</code>
              </summary>
              <pre>{JSON.stringify(schema, null, 2)}</pre>
            </details>
          ))}
          {Object.keys(info.schemas).length === 0 && <p>The assistant has no tools here.</p>}
        </>
      ) : (
        <p>Reading tools…</p>
      )}
    </details>
  );
}

export function LessonStrip({ view, mode, open }: { view: View; mode: Mode; open: Open }) {
  if (mode === "Use it" || view.study) return null;
  const choice = view.examples?.find((e) => e.title === view.group?.title);
  if (!choice && view.group?.title !== "The Bets") return null;
  if (view.page !== 0) return null;
  return (
    <section className="lesson-strip" aria-label="Explore this example">
      <div>
        <strong>{mode === "Build it" ? "Developer view" : "Follow a decision"}</strong>
        <p>
          {choice
            ? choice.lesson || choice.detail
            : "Try a sample task, then replay how the assistant handled a correction or a change of selection."}
        </p>
      </div>
      <div className="lesson-actions">
        <button type="button" onClick={() => open("Agent behaviour lab", 0)}>
          Replay conversations
        </button>
        {mode === "Build it" && (
          <button type="button" onClick={() => open("Procurement", 2)}>
            Adapter workshop
          </button>
        )}
      </div>
      {mode === "Build it" && choice && (
        <Inspector key={view.application?.role + "-" + view.revision} />
      )}
    </section>
  );
}
