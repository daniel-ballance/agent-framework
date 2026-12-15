import { useSyncExternalStore } from "react";
import { ChevronUp } from "lucide-react";
import { clearWire, readWire, subscribeWire, type WireEntry } from "./lib/wire";
import "./styles/wire.css";

const clock = new Intl.DateTimeFormat(undefined, {
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

// The revision is bookkeeping every write carries; the log shows it separately.
function shownArgs(args: Record<string, unknown>) {
  const { revision: _revision, ...rest } = args;
  return JSON.stringify(rest);
}

function Call({ entry }: { entry: WireEntry }) {
  return (
    <>
      <span className={"wire-caller caller-" + entry.caller}>{entry.caller}</span>
      {entry.via === "code_mode" && <span className="wire-via">via Code Mode</span>}
      <code className="wire-call">
        <b>{entry.tool}</b>
        {shownArgs(entry.args)}
      </code>
      <span className="wire-result">
        {entry.error
          ? "failed: " + entry.error
          : [
              entry.revision === undefined ? null : "revision " + entry.revision,
              entry.ms === undefined ? "local call" : entry.ms + " ms",
              entry.speculative ? "speculative" : null,
            ]
              .filter(Boolean)
              .join(" · ")}
      </span>
    </>
  );
}

/**
 * The strip along the bottom of the app: the tool calls behind what just
 * happened. It reads lib/wire.ts, which the MCP client and the agent stream
 * both write to, so a click and an agent action show up as the same thing.
 */
export function WireLog() {
  const { entries, polls } = useSyncExternalStore(subscribeWire, readWire);
  const latest = entries[0];
  return (
    <details className="wire">
      <summary>
        <span className="wire-title">Wire</span>
        <span className="wire-latest" role="status">
          {latest ? (
            <Call entry={latest} />
          ) : (
            <span className="wire-hint">
              Click something or ask the agent. Each action appears here as the MCP tool call it
              made.
            </span>
          )}
        </span>
        <span className="wire-count">
          {entries.length} {entries.length === 1 ? "call" : "calls"} · {polls} polls
        </span>
        <ChevronUp aria-hidden="true" className="wire-chevron" />
      </summary>
      <section className="wire-body">
        <p className="wire-about">
          Every line is one <code>tools/call</code> on the same MCP server. Yours travel over HTTP
          to <code>/mcp/</code>; the agent&apos;s run in process during its turn (including nested
          calls marked <code>via Code Mode</code>). Workspace edits carry the revision last seen.
          The server refuses stale edits. Background reads are counted as polls and left out.
        </p>
        <ol aria-label="Recent tool calls">
          {entries.map((entry) => (
            <li key={entry.id} className={entry.error ? "wire-failed" : undefined}>
              <time dateTime={new Date(entry.at).toISOString()}>{clock.format(entry.at)}</time>
              <Call entry={entry} />
            </li>
          ))}
        </ol>
        <footer className="panel-actions wire-actions">
          <button type="button" disabled={!entries.length} onClick={clearWire}>
            Clear
          </button>
        </footer>
      </section>
    </details>
  );
}
