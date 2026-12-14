import { useSyncExternalStore } from "react";
import { Activity, ChevronUp } from "lucide-react";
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
      <code className="wire-call">
        <b>{entry.tool}</b>
        {shownArgs(entry.args)}
      </code>
      <span className="wire-result">
        {entry.error
          ? "refused: " + entry.error
          : [
              entry.revision === undefined ? null : "revision " + entry.revision,
              entry.ms === undefined ? "in process" : entry.ms + " ms",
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
        <span className="wire-title">
          <Activity aria-hidden="true" />
          Wire
        </span>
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
      <div className="wire-body">
        <div className="wire-about">
          <p>
            Every line is one <code>tools/call</code> on the same MCP server. Yours travel over HTTP
            to <code>/mcp/</code>; the agent&apos;s run in process during its turn. Both pass the
            revision they last saw, and the server refuses a stale one. Background reads are counted
            as polls and left out.
          </p>
          <button type="button" disabled={!entries.length} onClick={clearWire}>
            Clear
          </button>
        </div>
        <ol aria-label="Recent tool calls">
          {entries.map((entry) => (
            <li key={entry.id} className={entry.error ? "wire-failed" : undefined}>
              <time dateTime={new Date(entry.at).toISOString()}>{clock.format(entry.at)}</time>
              <Call entry={entry} />
            </li>
          ))}
        </ol>
      </div>
    </details>
  );
}
