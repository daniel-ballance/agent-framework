import type { HttpAgent } from "@ag-ui/client";
import { v4 } from "uuid";
import { previewSchema, viewSchema, type Preview, type View } from "./console";
import { recordCall } from "./wire";

export type ChatLine =
  | { id: string; role: "You" | "Agent"; text: string }
  | { id: string; role: "Preview"; preview: Preview };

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
  for (const message of messages) {
    if (message.role === "assistant") {
      for (const tool of message.toolCalls ?? []) {
        if (tool.function.name === "render_inline") previews.add(tool.id);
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
  },
  changes: Record<string, Preview> = {},
  title?: string,
) {
  const previews = Object.entries(changes)
    .slice(-12)
    .map(([callId, { block, selected }]) => ({ callId, block, selected }));
  const parsed = new Map<string, Preview>();
  agent.setState({
    revision,
    ...(previews.length ? { previews } : {}),
    ...(title ? { title } : {}),
  });
  agent.addMessage({ id: v4(), role: "user", content: text });
  handlers.setLines(transcript(agent.messages, parsed));
  let finished = false;
  let failure: string | undefined;
  await agent.runAgent(
    {},
    {
      onMessagesChanged({ messages }) {
        handlers.setLines(transcript(messages, parsed));
      },
      onStateSnapshotEvent({ event }) {
        handlers.accept(viewSchema.parse(event.snapshot));
      },
      // The agent's tool calls go in the same log as the browser's (wire.ts).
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
