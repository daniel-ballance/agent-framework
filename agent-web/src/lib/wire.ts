/**
 * A log of the tool calls this tab made and the ones it saw the agent make.
 *
 * It exists to make the central claim visible: a click and an agent action are
 * the same MCP tool call. `request` in console.ts records the browser's calls;
 * `runTurn` in conversation.ts records the agent's as they stream past.
 */

import type { ToolName } from "./console";

export type WireEntry = {
  id: number;
  at: number;
  caller: "you" | "agent";
  tool: string;
  args: Record<string, unknown>;
  /** Round-trip time. Agent calls run on the server, so they have none. */
  ms?: number;
  /** The revision the call produced, when it returned a snapshot. */
  revision?: number;
  error?: string;
  /** Present when the agent invoked this MCP tool inside a Monty Code Mode snippet. */
  via?: "code_mode";
  /** True when Code Mode adopted a speculative read launched while streaming. */
  speculative?: boolean;
};

export type WireLog = { entries: readonly WireEntry[]; polls: number };

const LIMIT = 40;
// Reads fire on timers. Counting them keeps the log about actions.
const POLLS: ReadonlySet<string> = new Set<ToolName>([
  "read_console",
  "read_conversation",
  "list_conversations",
]);
const listeners = new Set<() => void>();
let log: WireLog = { entries: [], polls: 0 };
let nextId = 1;

export function recordCall(entry: Omit<WireEntry, "id" | "at">) {
  log =
    !entry.error && POLLS.has(entry.tool)
      ? { ...log, polls: log.polls + 1 }
      : {
          ...log,
          entries: [{ ...entry, id: nextId++, at: Date.now() }, ...log.entries].slice(0, LIMIT),
        };
  for (const notify of listeners) notify();
}

export function readWire(): WireLog {
  return log;
}

export function subscribeWire(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function clearWire() {
  log = { entries: [], polls: 0 };
  for (const notify of listeners) notify();
}
