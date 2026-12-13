import type { AgentSubscriberParams, HttpAgent } from "@ag-ui/client";
import { v4 } from "uuid";
import { viewSchema, type View } from "./console";

export type ChatLine = { id: string; role: "You" | "Agent" | "Tool"; text: string };

function transcript(messages: AgentSubscriberParams["messages"]): ChatLine[] {
  const lines: ChatLine[] = [];
  for (const message of messages) {
    if (message.role !== "assistant" && message.role !== "user") continue;
    if (typeof message.content === "string" && message.content) {
      lines.push({
        id: message.id,
        role: message.role === "assistant" ? "Agent" : "You",
        text: message.content,
      });
    }
    if (message.role === "assistant") {
      for (const tool of message.toolCalls ?? []) {
        lines.push({ id: tool.id, role: "Tool", text: tool.function.name });
      }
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
    setError: (error: string) => void;
  },
) {
  agent.setState({ revision });
  agent.addMessage({ id: v4(), role: "user", content: text });
  handlers.setLines(transcript(agent.messages));
  await agent.runAgent(
    {},
    {
      onMessagesChanged({ messages }) {
        handlers.setLines(transcript(messages));
      },
      onStateSnapshotEvent({ event }) {
        handlers.accept(viewSchema.parse(event.snapshot));
      },
      onRunErrorEvent({ event }) {
        handlers.setError(event.message);
      },
    },
  );
}
