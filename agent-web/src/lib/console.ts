import { experimentSchema } from "./trials";
import { tabHeaders } from "./tab";
import { deskSchema, querySchema } from "./incidents";
/**
 * The client's whole contract with the server.
 *
 * Schemas: Zod mirrors of the Pydantic models in `src/agent_core`. Every MCP
 * result and AG-UI state event is parsed here before React sees it, so a
 * change on the Python side that the client has not followed fails in tests.
 *
 * Transport: one MCP client and one `request` function for every tool.
 */
import { CreateSurfaceMessageSchema } from "@a2ui/web_core/v1_0";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { z } from "zod";
import { recordCall } from "./wire";

// Mirrors agent_core.definitions. `layer` and `dataset` are open strings: the
// legal values arrive in the snapshot (`layers`, `sources`), not in this file.
const block = z
  .object({
    component: z.enum([
      "Summary",
      "Layers",
      "StackTable",
      "Records",
      "Bets",
      "Flow",
      "Ladder",
      "Note",
      "Automations",
      "Incidents",
      "Experiments",
      "Access",
      "Procurement",
      "Behaviour",
    ]),
    notify: z.enum(["stage", "wake"]),
    text: z.string(),
    dataset: z.string().nullish(),
    query: querySchema.nullish(),
    layer: z.string().nullish(),
  })
  .strict();
const page = z.object({ title: z.string(), blocks: z.array(block) }).strict();
export const groupSchema = z
  .object({
    version: z.literal(1),
    title: z.string(),
    pages: z.array(page).nonempty(),
  })
  .strict();
export type Group = z.infer<typeof groupSchema>;
export type Block = z.infer<typeof block>;

// Mirrors agent_core.surface.Preview.
export const previewSchema = z.object({
  kind: z.literal("inline"),
  createdAt: z.string().optional(),
  block,
  selected: z.string().nullable(),
  surface: CreateSurfaceMessageSchema,
});
export type Preview = z.infer<typeof previewSchema>;

// Mirrors agent_core.surface.Snapshot.
export const viewSchema = z.object({
  application: z
    .object({
      key: z.string(),
      title: z.string(),
      role: z.string(),
      data: z.unknown(),
      targets: z.record(z.string()),
      dataset: z.string().nullish(),
      selected: z.string().nullable(),
      questions: z.array(z.string()),
      reach: z.string(),
      privateChat: z.boolean(),
    })
    .nullish(),
  examples: z
    .array(
      z.object({
        title: z.string(),
        label: z.string(),
        task: z.string().optional(),
        detail: z.string().optional(),
        lesson: z.string().optional(),
        icon: z.string().optional(),
      }),
    )
    .optional(),
  experiment: experimentSchema.nullish(),
  implementation: z.object({ instructions: z.string(), schemas: z.record(z.unknown()) }).nullish(),
  behaviour: z.unknown().optional(),
  investigation: z.unknown().optional(),
  study: z.enum(["ready", "working", "feedback", "done"]).nullish(),
  revision: z.number().int(),
  // Counts automation checks and runs. They change what an Automations block
  // shows without changing the workspace, so the revision stays where it was.
  automationsVersion: z.number().int(),
  // How much the agent may do here, 0 to 3 (agent_core.levels).
  level: z.object({ number: z.number().int(), name: z.string() }),
  agentEnabled: z.boolean(),
  agentLabel: z.string().nullish(),
  // Requests an empty conversation suggests; the server sends the ones this level can honour.
  starters: z.array(z.object({ label: z.string(), prompt: z.string() })),
  groups: z.array(z.string()),
  builtIns: z.record(z.array(z.string())),
  sections: z.array(z.object({ title: z.string(), icon: z.string(), groups: z.array(z.string()) })),
  destinations: z.record(z.array(z.string())).default({}),
  archived: z.array(z.string()).optional(),
  sources: z.record(z.array(z.string())),
  layers: z.array(z.string()),
  group: groupSchema.nullable(),
  page: z.number().int(),
  locked: z.boolean(),
  pageContext: z
    .object({
      layout: z.string(),
      layer: z.string(),
      selected: z.string().nullable(),
      filters: z.record(z.string()),
    })
    .nullish(),
  surface: CreateSurfaceMessageSchema.nullable(),
  desk: deskSchema.nullish(),
  pendingChecks: z
    .array(
      z.object({
        summary: z.string(),
        automation: z.object({ title: z.string(), prompt: z.string() }).passthrough(),
      }),
    )
    .optional(),
  ongoingId: z.string(),
  recent: z.array(
    z.object({
      seq: z.number().int(),
      actor: z.enum(["person", "agent"]),
      elsewhere: z.boolean().optional(),
      at: z.string(),
      text: z.string(),
    }),
  ),
});
export type View = z.infer<typeof viewSchema>;

export function formatLocation(view: View): string {
  const { group } = view;
  if (!group) return "Conversations";
  if (group.pages.length === 1) return group.title;
  return `${group.title} › ${group.pages[view.page]?.title ?? ""}`;
}

/** What the agent will be told about the current view (Workspace.location_summary). */
export function formatContext(view: View): string {
  const parts = [formatLocation(view)];
  if (view.group && view.pageContext) {
    const { layer, filters, selected } = view.pageContext;
    if (layer && layer !== "All") {
      parts.push(layer);
    } else if (filters) {
      const scoped = [...new Set(Object.values(filters).filter((p) => p && p !== "All"))];
      if (scoped.length) parts.push(scoped.join(", "));
    }
    if (selected) parts.push(`${selected} selected`);
  }
  return parts.join(" · ");
}

export function uniqueWorkbenchTitle(
  base: string,
  view: Pick<View, "groups" | "archived">,
): string {
  const taken = new Set([...view.groups, ...(view.archived ?? [])]);
  const clean = base.trim().slice(0, 64) || "Untitled workbench";
  if (!taken.has(clean)) return clean;
  for (let n = 2; n < 1000; n++) {
    const suffix = ` ${n}`;
    const candidate = clean.slice(0, 64 - suffix.length).trimEnd() + suffix;
    if (!taken.has(candidate)) return candidate;
  }
  return clean.slice(0, 56) + " " + Date.now().toString().slice(-6);
}

/** Tools that change the workspace and answer with a snapshot. */
type WorkspaceTool =
  | "open_page"
  | "save_group"
  | "add_component"
  | "archive_group"
  | "restore_group"
  | "delete_group"
  | "new_topic"
  | "filter_stack"
  | "select_technology"
  | "save_automation"
  | "delete_automation"
  | "run_automation_now";
type ConversationTool =
  | "start_conversation"
  | "fork_conversation"
  | "rename_conversation"
  | "update_preview"
  | "list_conversations"
  | "read_conversation";

/**
 * How a block or shell control changes the workspace. The current revision is
 * added for the caller. Form tools are discovered at runtime (operations.ts),
 * so any tool name is accepted; the union keeps the known ones checked.
 */
export type Action = (
  name: WorkspaceTool | (string & {}),
  args: Record<string, unknown>,
  notify?: Block["notify"],
) => Promise<boolean>;

let connection: Promise<Client> | undefined;
async function connect() {
  const client = new Client(
    { name: "agent-web", version: "0.1.0" },
    { versionNegotiation: { mode: "auto" } },
  );
  await client.connect(
    new StreamableHTTPClientTransport(new URL("/mcp/", location.origin), {
      requestInit: { headers: tabHeaders },
    }),
  );
  return client;
}

export function getClient() {
  connection ??= connect().catch((error) => {
    connection = undefined;
    throw error;
  });
  return connection;
}

/** Call any MCP tool. Returns its structured content or throws its message. */
export async function request(
  name: Parameters<Action>[0] | ConversationTool | "read_console",
  args: Record<string, unknown> = {},
): Promise<unknown> {
  const started = performance.now();
  const client = await getClient();
  const result = await client.callTool({ name, arguments: args });
  const ms = Math.round(performance.now() - started);
  const entry = { caller: "you" as const, tool: name, args, ms };
  if (result.isError) {
    const error = Array.isArray(result.content) ? result.content[0] : undefined;
    const raw = error?.type === "text" ? error.text : "Console operation failed";
    const message = raw.replace(/^Error calling tool '[^']+':\s*/, "");
    recordCall({ ...entry, error: message });
    throw new Error(message);
  }
  const revision = (result.structuredContent as { revision?: unknown } | undefined)?.revision;
  recordCall({ ...entry, revision: typeof revision === "number" ? revision : undefined });
  return result.structuredContent;
}

/** Call a tool that answers with a snapshot, and validate it. */
export async function call(
  name: Parameters<Action>[0] = "read_console",
  args: Record<string, unknown> = {},
) {
  return viewSchema.parse(await request(name, args));
}

export async function changePreview(
  thread_id: string,
  call_id: string,
  layer: Block["layer"],
  selected: string | null,
  reset = false,
) {
  return previewSchema.parse(
    await request("update_preview", { thread_id, call_id, layer, selected, reset }),
  );
}
