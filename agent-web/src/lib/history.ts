import { z } from "zod";
import { request, previewSchema } from "./console";
import { transcript } from "./conversation";

const entry = z.object({
  id: z.string(),
  title: z.string(),
  updated: z.string(),
  source: z.string().nullable(),
});
export type Entry = z.infer<typeof entry>;

const topicSummary = z.object({
  id: z.string(),
  title: z.string(),
  updated: z.string(),
  version: z.string().default(""),
});
export type TopicSummary = z.infer<typeof topicSummary>;

export async function listConversations() {
  return z.object({ conversations: z.array(entry) }).parse(await request("list_conversations"))
    .conversations;
}

export async function startConversation(title?: string) {
  return entry.parse(await request("start_conversation", title ? { title } : {}));
}

export async function forkConversation(threadId?: string, expectedVersion?: string | null) {
  return entry.parse(
    await request("fork_conversation", {
      ...(threadId ? { thread_id: threadId } : {}),
      ...(expectedVersion ? { expected_version: expectedVersion } : {}),
    }),
  );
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
      content_version: z.string().nullish(),
      messages: z.array(message).nullable(),
      changes: z.record(previewSchema),
      earlier: z.array(topicSummary).default([]),
      exists: z.boolean().default(true),
    })
    .parse(await request("read_conversation", { thread_id: id, version }));
  return {
    ...result,
    contentVersion: result.content_version ?? null,
    lines: result.messages && transcript(result.messages, new Map()),
  };
}
