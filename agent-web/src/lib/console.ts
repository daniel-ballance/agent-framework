import { CreateSurfaceMessageSchema } from "@a2ui/web_core/v1_0";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { z } from "zod";

export const components = ["Summary", "Platforms", "EndpointTable", "Note"] as const;
const block = z
  .object({
    component: z.enum(components),
    notify: z.enum(["stage", "wake"]),
    text: z.string(),
    platform: z.enum(["All", "Windows", "macOS", "Linux"]).nullish(),
  })
  .strict();
const page = z.object({ title: z.string(), blocks: z.array(block).nonempty() }).strict();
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
export const viewSchema = z.object({
  revision: z.number().int(),
  group: groupSchema.nullable(),
  groups: z.array(z.string()),
  destinations: z.record(z.array(z.string())).default({}),
  locked: z.boolean(),
  agentEnabled: z.boolean(),
  agentLabel: z.string().nullish(),
  recent: z.array(z.string()),
  page: z.number().int(),
  surface: CreateSurfaceMessageSchema.nullable(),
});
export type View = z.infer<typeof viewSchema>;
export type Action = (
  name: "filter_endpoints" | "select_endpoint" | "open_page" | "save_group" | "add_component",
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

async function request(
  name: Parameters<Action>[0] | "render_inline" | "read_console",
  args: Record<string, unknown> = {},
): Promise<unknown> {
  connection ??= connect().catch((error) => {
    connection = undefined;
    throw error;
  });
  const client = await connection;
  const result = await client.callTool({ name, arguments: args });
  if (result.isError) {
    const error = Array.isArray(result.content) ? result.content[0] : undefined;
    throw new Error(error?.type === "text" ? error.text : "Console operation failed");
  }
  return result.structuredContent;
}

export async function call(
  name: Parameters<Action>[0] | "read_console" = "read_console",
  args: Record<string, unknown> = {},
) {
  return viewSchema.parse(await request(name, args));
}

export async function renderInline(block: Block, selected: string | null) {
  return previewSchema.parse(await request("render_inline", { block, selected }));
}
