import { GALLERY } from "../catalog/gallery";
import { cardSchema, type Selection, type Card } from "./incidents";
import type { HttpAgent } from "@ag-ui/client";
import { v4 } from "uuid";
import { previewSchema, viewSchema, type Preview, type ToolName, type View } from "./console";
import { recordCall, type WireEntry } from "./wire";

export type Target = { key: string; role: string; selected: string | null };
export type RecordRef = { dataset: string; key: string };
export type ChatLine =
  | { id: string; role: "You" | "Agent"; text: string; automatic?: boolean; card?: Card }
  | { id: string; role: "Preview"; text?: never; preview: Preview };

const incidents = GALLERY.Incidents.actions;
const cardTools = new Set<string>([incidents.find, incidents.inspect, incidents.propose]);
const previewTool: ToolName = "render_inline";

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
        if (cardTools.has(tool.function.name)) cards.add(tool.id);
        if (tool.function.name === previewTool) previews.add(tool.id);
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
  const pending = new Map<string, Pick<WireEntry, "tool" | "args">>();
  try {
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
          const messages: Partial<Record<ToolName, string>> = {
            inspect_access: "Checking current access…",
            [GALLERY.Access.actions.requestChange]: "Sending the request for review…",
            [incidents.find]: "Looking for matching incidents…",
            [incidents.inspect]: "Reading the work notes…",
            [incidents.propose]: "Preparing a change for review…",
            read_console: "Checking the current page…",
            render_inline: "Preparing a preview…",
            [GALLERY.Automations.actions.save]: "Preparing a check for review…",
          };
          handlers.setProgress?.(
            messages[event.toolCallName as ToolName] ?? "Checking the result…",
          );
        },
        onToolCallEndEvent({ event, toolCallName, toolCallArgs }) {
          pending.set(event.toolCallId, { tool: toolCallName, args: toolCallArgs });
        },
        onToolCallResultEvent({ event }) {
          const call = pending.get(event.toolCallId);
          if (!call) return;
          pending.delete(event.toolCallId);
          const content =
            typeof event.content === "string"
              ? event.content
              : event.content.map((part) => (part.type === "text" ? part.text : "")).join("");
          recordCall({ caller: "agent", ...call, ...toolOutcome(content) });
        },
        onRunErrorEvent({ event }) {
          failure = event.message;
        },
        onRunFinishedEvent({ outcome }) {
          finished = outcome === "success";
        },
      },
    );
  } finally {
    for (const call of pending.values()) {
      recordCall({ caller: "agent", ...call, error: "No result received" });
    }
  }
  if (failure || !finished) throw new Error(failure || "Incomplete agent response");
}

// Fieldwork tools return JSON objects. Pydantic AI sends a retry or refusal
// as text in TOOL_CALL_RESULT, even when the overall run recovers.
function toolOutcome(content: string): Pick<WireEntry, "revision" | "error"> {
  try {
    const value: unknown = JSON.parse(content);
    if (value && typeof value === "object" && !Array.isArray(value)) {
      return "revision" in value && typeof value.revision === "number"
        ? { revision: value.revision }
        : {};
    }
  } catch {
    // Retain the diagnostic without exposing the tool adapter's prefix.
  }
  return { error: content.replace(/^Error calling tool '[^']+':\s*/, "") || "Empty result" };
}
