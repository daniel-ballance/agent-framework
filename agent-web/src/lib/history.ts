import { z } from "zod";
import { request, previewSchema } from "./console";
import { transcript } from "./conversation";

const entry = z.object({
  id: z.string(),
  title: z.string(),
  updated: z.string(),
  source: z.string().nullable(),
  mode: z.enum(["Console", "Chat"]),
});
export type Entry = z.infer<typeof entry>;

export async function listConversations() {
  return z.object({ conversations: z.array(entry) }).parse(await request("list_conversations"))
    .conversations;
}

const message = z.object({
  id: z.string(),
  role: z.enum(["assistant", "user", "tool"]),
  content: z.string().nullish(),
  toolCalls: z
    .array(z.object({ id: z.string(), function: z.object({ name: z.string() }) }))
    .optional(),
  toolCallId: z.string().optional(),
});
export async function readConversation(id: string, version?: string | null) {
  const result = z
    .object({
      title: z.string(),
      version: z.string().nullable(),
      messages: z.array(message).nullable(),
      changes: z.record(previewSchema),
    })
    .parse(await request("read_conversation", { thread_id: id, version }));
  return { ...result, lines: result.messages && transcript(result.messages, new Map()) };
}
