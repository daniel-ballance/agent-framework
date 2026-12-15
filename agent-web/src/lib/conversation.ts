import { GALLERY } from "../catalog/gallery";
import { cardSchema, type Selection, type Card } from "./incidents";
import type { HttpAgent } from "@ag-ui/client";
import { v4 } from "uuid";
import { z } from "zod";
import {
  drawsCard,
  previewSchema,
  viewSchema,
  type Preview,
  type ToolName,
  type View,
} from "./console";
import { pageState } from "./shared";
import { recordCall, type WireEntry } from "./wire";

export type Target = { key: string; role: string; selected: string | null };
export type RecordRef = { dataset: string; key: string };

const questionOptionSchema = z.object({
  label: z.string(),
  description: z.string().nullable().optional(),
});

const askUserQuestionSchema = z.object({
  header: z.string(),
  question: z.string(),
  options: z.array(questionOptionSchema).min(2),
  multi_select: z.boolean().optional(),
  multiSelect: z.boolean().optional(),
});

const askUserArgsSchema = z.object({
  questions: z.array(askUserQuestionSchema).min(1),
});

export type AskUserQuestion = {
  header: string;
  question: string;
  options: { label: string; description?: string | null }[];
  multiSelect: boolean;
};

export type PendingAnswer = {
  callId: string;
  answers: { header: string; selected: string[]; customAnswer?: string | null }[];
  cancelled?: boolean;
};

export type ChatLine =
  | { id: string; role: "You" | "Agent"; text: string; automatic?: boolean; card?: Card }
  | { id: string; role: "Preview"; text?: never; preview: Preview }
  | { id: string; role: "Question"; text?: never; questions: AskUserQuestion[] };

const ASK_USER_TOOL = "ask_user_question";
const RUN_CODE_TOOL = "run_code";

const codeModeCallSchema = z.object({
  tool: z.string(),
  args: z.record(z.string(), z.unknown()).default({}),
  revision: z.number().int().nullable().optional(),
  error: z.string().nullable().optional(),
  speculative: z.boolean().optional(),
});

const codeModeProgressSchema = z.object({
  tool: z.string(),
  speculative: z.boolean().optional(),
});

const incidents = GALLERY.Incidents.actions;

function progressLabel(toolName: string): string {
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
  return messages[toolName as ToolName] ?? "Checking the result…";
}

type WireMessage = {
  id: string;
  role: string;
  content?: unknown;
  toolCalls?: { id: string; function: { name: string; arguments?: string } }[] | null;
  toolCallId?: string;
};

function parseAskUserQuestions(raw: string | undefined): AskUserQuestion[] | null {
  if (!raw) return null;
  try {
    const parsed = askUserArgsSchema.safeParse(JSON.parse(raw));
    if (!parsed.success) return null;
    return parsed.data.questions.map((q) => ({
      header: q.header,
      question: q.question,
      options: q.options,
      multiSelect: Boolean(q.multi_select ?? q.multiSelect),
    }));
  } catch {
    return null;
  }
}

export function transcript(
  messages: readonly WireMessage[],
  parsed: Map<string, Preview>,
): ChatLine[] {
  const lines: ChatLine[] = [];
  const cards = new Set<string>();
  const answered = new Set<string>();
  for (const message of messages) {
    if (message.role === "tool" && message.toolCallId) {
      answered.add(message.toolCallId);
    }
  }
  for (const message of messages) {
    if (message.role === "assistant") {
      // The server tags the tools whose results are drawn. No name is listed here.
      for (const tool of message.toolCalls ?? []) {
        if (drawsCard(tool.function.name)) {
          cards.add(tool.id);
        } else if (tool.function.name === ASK_USER_TOOL && !answered.has(tool.id)) {
          const questions = parseAskUserQuestions(tool.function.arguments);
          if (questions) lines.push({ id: tool.id, role: "Question", questions });
        }
      }
    }
    if (
      message.role === "tool" &&
      typeof message.content === "string" &&
      message.toolCallId &&
      cards.delete(message.toolCallId)
    ) {
      const id = message.toolCallId;
      try {
        // Agent text deltas replay the transcript. Reuse completed tool results.
        const known = parsed.get(message.content);
        const value: unknown = known ?? JSON.parse(message.content);
        // A result that carries a surface is a preview. The rest are record cards.
        if (value && typeof value === "object" && "surface" in value) {
          const preview = known ?? previewSchema.parse(value);
          parsed.set(message.content, preview);
          lines.push({ id, role: "Preview", preview });
        } else {
          lines.push({ id, role: "Agent", text: "", card: cardSchema.parse(value) });
        }
      } catch {
        lines.push({ id, role: "Agent", text: "This result couldn’t be displayed." });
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
    answer?: PendingAnswer;
  },
) {
  const previews = Object.entries(changes)
    .slice(-12)
    .map(([callId, { block, selected }]) => ({ callId, block, selected }));
  const parsed = new Map<string, Preview>();
  // What the blocks hold that no tool has saved (catalog/state.ts).
  const shared = pageState.entries();
  agent.setState({
    ...context,
    revision,
    ...(shared.length ? { shared } : {}),
    ...(previews.length ? { previews } : {}),
    ...(title ? { title } : {}),
  });
  if (text) {
    agent.addMessage({ id: v4(), role: "user", content: text });
  }
  function show(messages: readonly WireMessage[]) {
    const lines = transcript(messages, parsed);
    if (context?.explain) for (const line of lines) if (line.role === "You") line.automatic = true;
    handlers.setLines(lines);
  }
  show(agent.messages);
  let finished = false;
  let failure: string | undefined;
  const pending = new Map<string, Pick<WireEntry, "tool" | "args">>();
  let surfacedCodeMode = 0;
  let pendingRunCodeError: (Pick<WireEntry, "tool" | "args"> & { error: string }) | null = null;
  function flushRunCodeError() {
    if (pendingRunCodeError && surfacedCodeMode === 0) {
      recordCall({ caller: "agent", ...pendingRunCodeError, via: "code_mode" });
    }
    pendingRunCodeError = null;
  }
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
          if (event.toolCallName === RUN_CODE_TOOL) {
            flushRunCodeError();
            surfacedCodeMode = 0;
            handlers.setProgress?.("Running via Code Mode…");
            return;
          }
          if (event.toolCallName === ASK_USER_TOOL) {
            handlers.setProgress?.("Preparing a question…");
            return;
          }
          handlers.setProgress?.(progressLabel(event.toolCallName));
        },
        onToolCallEndEvent({ event, toolCallName, toolCallArgs }) {
          if (toolCallName === ASK_USER_TOOL) return;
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
          if (call.tool === RUN_CODE_TOOL) {
            const outcome = toolOutcome(content);
            if (outcome.error && surfacedCodeMode === 0) {
              pendingRunCodeError = { ...call, error: outcome.error };
            }
            return;
          }
          recordCall({ caller: "agent", ...call, ...toolOutcome(content) });
        },
        onCustomEvent({ event }) {
          if (event.name === "code_mode_call") {
            const parsedCall = codeModeCallSchema.safeParse(event.value);
            if (!parsedCall.success) return;
            surfacedCodeMode++;
            pendingRunCodeError = null;
            const { tool, args, revision: rev, error, speculative } = parsedCall.data;
            recordCall({
              caller: "agent",
              tool,
              args,
              ...(rev != null ? { revision: rev } : {}),
              ...(error ? { error } : {}),
              via: "code_mode",
              ...(speculative ? { speculative } : {}),
            });
          } else if (event.name === "code_mode_progress") {
            const parsedProgress = codeModeProgressSchema.safeParse(event.value);
            if (!parsedProgress.success) return;
            handlers.setProgress?.(`${progressLabel(parsedProgress.data.tool)} (via Code Mode)`);
          }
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
    flushRunCodeError();
    for (const call of pending.values()) {
      if (call.tool === RUN_CODE_TOOL && surfacedCodeMode > 0) continue;
      recordCall({
        caller: "agent",
        ...call,
        error: "No result received",
        ...(call.tool === RUN_CODE_TOOL ? { via: "code_mode" as const } : {}),
      });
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
