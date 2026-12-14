import { cardSchema, type Selection, type Card } from "./incidents";
import type { HttpAgent } from "@ag-ui/client";
import { v4 } from "uuid";
import { previewSchema, viewSchema, type Preview, type View } from "./console";
import { recordCall } from "./wire";

export type Target = { key: string; role: string; selected: string | null };
export type RecordRef = { dataset: string; key: string };
export type ChatLine =
  | { id: string; role: "You" | "Agent"; text: string; automatic?: boolean; card?: Card }
  | { id: string; role: "Preview"; text?: never; preview: Preview };

type WireMessage = {
  id: string;
  role: string;
  content?: unknown;
  toolCalls?: { id: string; function: { name: string } }[] | null;
  toolCallId?: string;
};
export function transcript(
  messages: readonly WireMessage[],
  parsed: Map<string, Preview>,
): ChatLine[] {
  const lines: ChatLine[] = [];
  const previews = new Set<string>();
  const cards = new Set<string>();
  for (const message of messages) {
    if (message.role === "assistant") {
      for (const tool of message.toolCalls ?? []) {
        if (["find_incidents", "inspect_incident", "propose_incident"].includes(tool.function.name))
          cards.add(tool.id);
        if (tool.function.name === "render_inline") previews.add(tool.id);
      }
    }
    if (
      message.role === "tool" &&
      message.toolCallId &&
      cards.delete(message.toolCallId) &&
      typeof message.content === "string"
    ) {
      try {
        const card = cardSchema.parse(JSON.parse(message.content));
        lines.push({ id: message.toolCallId, role: "Agent", text: "", card });
      } catch {
        lines.push({
          id: message.toolCallId,
          role: "Agent",
          text: "I couldn’t prepare that result. Check the incident details.",
        });
      }
    }
    if (
      message.role === "tool" &&
      typeof message.content === "string" &&
      message.toolCallId &&
      previews.delete(message.toolCallId)
    ) {
      try {
        // Agent text deltas replay the transcript. Reuse completed tool results.
        const preview =
          parsed.get(message.content) ?? previewSchema.parse(JSON.parse(message.content));
        parsed.set(message.content, preview);
        lines.push({ id: message.toolCallId, role: "Preview", preview });
      } catch {
        lines.push({
          id: message.toolCallId,
          role: "Agent",
          text: "This preview couldn’t be displayed.",
        });
      }
    }
    if (message.role !== "assistant" && message.role !== "user") continue;
    if (typeof message.content === "string" && message.content) {
      lines.push({
        id: message.id,
        role: message.role === "assistant" ? "Agent" : "You",
        text: message.content,
      });
    }
  }
  return lines;
}

export async function runTurn(
  agent: HttpAgent,
  text: string,
  revision: number,
  handlers: {
    accept: (view: View) => void;
    setLines: (lines: ChatLine[]) => void;
    setProgress?: (text: string) => void;
  },
  changes: Record<string, Preview> = {},
  title?: string,
  context?: {
    application?: Target;
    record?: RecordRef;
    incident?: Selection;
    explain?: boolean;
    builder?: boolean;
  },
) {
  const previews = Object.entries(changes)
    .slice(-12)
    .map(([callId, { block, selected }]) => ({ callId, block, selected }));
  const parsed = new Map<string, Preview>();
  agent.setState({
    ...context,
    revision,
    ...(previews.length ? { previews } : {}),
    ...(title ? { title } : {}),
  });
  agent.addMessage({ id: v4(), role: "user", content: text });
  function show(messages: readonly WireMessage[]) {
    const lines = transcript(messages, parsed);
    if (context?.explain) for (const line of lines) if (line.role === "You") line.automatic = true;
    handlers.setLines(lines);
  }
  show(agent.messages);
  let finished = false;
  let failure: string | undefined;
  await agent.runAgent(
    {},
    {
      onMessagesChanged({ messages }) {
        show(messages);
      },
      onStateSnapshotEvent({ event }) {
        handlers.accept(viewSchema.parse(event.snapshot));
      },
      // The agent's tool calls go in the same log as the browser's (wire.ts).
      onToolCallStartEvent({ event }) {
        const messages: Record<string, string> = {
          inspect_access: "Checking current access…",
          request_access_change: "Sending the request for review…",
          find_incidents: "Looking for matching incidents…",
          inspect_incident: "Reading the work notes…",
          propose_incident: "Preparing a change for review…",
          read_console: "Checking the current page…",
          render_inline: "Preparing a preview…",
          save_automation: "Preparing a check for review…",
        };
        handlers.setProgress?.(messages[event.toolCallName] ?? "Checking the result…");
      },
      onToolCallEndEvent({ toolCallName, toolCallArgs }) {
        recordCall({ caller: "agent", tool: toolCallName, args: toolCallArgs });
      },
      onRunErrorEvent({ event }) {
        failure = event.message;
      },
      onRunFinishedEvent({ outcome }) {
        finished = outcome === "success";
      },
    },
  );
  if (failure || !finished) throw new Error(failure || "Incomplete agent response");
}
