import { CreateSurfaceMessageSchema } from "@a2ui/web_core/v1_0";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { z } from "zod";

const components = ["Summary", "Layers", "StackTable", "Note", "Records"] as const;
const block = z
  .object({
    component: z.enum(components),
    notify: z.enum(["stage", "wake"]),
    text: z.string(),
    dataset: z.string().nullish(),
    layer: z.enum(["All", "Protocols", "Python", "Web"]).nullish(),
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
export const previewSchema = z.object({
  kind: z.literal("inline"),
  block,
  selected: z.string().nullable(),
  surface: CreateSurfaceMessageSchema,
});
export type Preview = z.infer<typeof previewSchema>;
const activitySchema = z.object({
  seq: z.number().int(),
  actor: z.enum(["person", "assistant"]),
  at: z.string(),
  text: z.string(),
});
export const viewSchema = z.object({
  revision: z.number().int(),
  group: groupSchema.nullable(),
  groups: z.array(z.string()),
  archived: z.array(z.string()).optional(),
  pageContext: z
    .object({
      layout: z.string(),
      layer: z.string(),
      selected: z.string().nullable(),
      filters: z.record(z.string()),
    })
    .nullish(),
  ongoingId: z.string(),
  datasets: z.array(z.string()),
  sections: z.record(z.array(z.string())),
  builtIns: z.record(z.array(z.string())),
  destinations: z.record(z.array(z.string())).default({}),
  locked: z.boolean(),
  agentEnabled: z.boolean(),
  agentLabel: z.string().nullish(),
  recent: z.array(activitySchema),
  page: z.number().int(),
  surface: CreateSurfaceMessageSchema.nullable(),
});
export type View = z.infer<typeof viewSchema>;

export function formatLocation(view: View): string {
  const { group } = view;
  if (!group) return "Conversations";
  if (group.pages.length === 1) return group.title;
  return `${group.title} › ${group.pages[view.page]?.title ?? ""}`;
}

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
export function blockLabel(item: Block): string {
  if (item.component === "StackTable") return "Technology catalog";
  if (item.component === "Layers") return "Stack layers";
  if (item.component === "Records" && item.dataset) return item.dataset;
  return item.component;
}

export function uniqueWorkbenchTitle(
  base: string,
  view: Pick<View, "groups" | "archived">,
): string {
  const taken = new Set([
    ...view.groups,
    ...(view.archived ?? []),
    "Inventory",
    "Asset Inventory & Visibility",
  ]);
  const clean = base.trim().slice(0, 64) || "Untitled workbench";
  if (!taken.has(clean)) return clean;
  for (let n = 2; n < 1000; n++) {
    const suffix = ` ${n}`;
    const candidate = clean.slice(0, 64 - suffix.length).trimEnd() + suffix;
    if (!taken.has(candidate)) return candidate;
  }
  return clean.slice(0, 56) + " " + Date.now().toString().slice(-6);
}

export const operationNames = [
  "update_demo_status",
  "update_eval_scenario",
  "update_sync_demo",
] as const;

export type Action = (
  name:
    | (typeof operationNames)[number]
    | "filter_stack"
    | "select_technology"
    | "open_page"
    | "archive_group"
    | "restore_group"
    | "delete_group"
    | "save_group"
    | "add_component"
    | "new_topic",
  args: Record<string, unknown>,
  notify?: Block["notify"],
) => Promise<boolean>;

let connection: Promise<Client> | undefined;
async function connect() {
  const client = new Client(
    { name: "agent-web", version: "0.1.0" },
    { versionNegotiation: { mode: "auto" } },
  );
  await client.connect(new StreamableHTTPClientTransport(new URL("/mcp/", location.origin)));
  return client;
}

export function getClient() {
  connection ??= connect().catch((error) => {
    connection = undefined;
    throw error;
  });
  return connection;
}

export async function request(
  name:
    | Parameters<Action>[0]
    | "start_conversation"
    | "fork_conversation"
    | "rename_conversation"
    | "update_preview"
    | "read_console"
    | "list_conversations"
    | "read_conversation",
  args: Record<string, unknown> = {},
): Promise<unknown> {
  const client = await getClient();
  const result = await client.callTool({ name, arguments: args });
  if (result.isError) {
    const error = Array.isArray(result.content) ? result.content[0] : undefined;
    const raw = error?.type === "text" ? error.text : "Console operation failed";
    throw new Error(raw.replace(/^Error calling tool '[^']+':\s*/, ""));
  }
  return result.structuredContent;
}

export async function call(
  name: Parameters<Action>[0] | "read_console" = "read_console",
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
