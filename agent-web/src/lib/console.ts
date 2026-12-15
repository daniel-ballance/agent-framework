import { type snapshot, tools } from "../../../src/agent_core/contract.json";
import type { Operation } from "./operations";
import { limits } from "./limits";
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
import {
  blockNames,
  blockSettings,
  primitiveNames,
  type PrimitiveName,
  CATALOG_ID,
} from "../catalog/gallery";
import { recordCall } from "./wire";

// Mirrors agent_core.definitions. `layer` and `dataset` are open strings: the
// legal values arrive in the snapshot (`layers`, `sources`), not in this file.
export type Primitive = { component: PrimitiveName; text: string; children?: Primitive[] | null };

function childrenAt(
  depth: number,
): z.ZodType<Primitive[] | null | undefined, z.ZodTypeDef, unknown> {
  if (!depth) return z.array(z.never()).max(0).nullish();
  return z
    .array(
      z
        .object({
          component: z.enum(primitiveNames),
          text: z.string().default(""),
          children: childrenAt(depth - 1),
        })
        .strict()
        .refine((item) => !item.text || blockSettings(item.component).includes("text"))
        .refine(acceptsChildren),
    )
    .max(limits.blocks)
    .nullish();
}

function acceptsChildren(item: {
  component: (typeof blockNames)[number];
  children?: Primitive[] | null;
}) {
  return item.children == null || blockSettings(item.component).includes("children");
}

export function withinBudget(item: { text: string; children?: Primitive[] | null }) {
  let count = 0;
  let size = 0;
  function visit(node: typeof item): boolean {
    size += Array.from(node.text).length;
    return ++count <= 32 && size <= limits.note && (node.children ?? []).every(visit);
  }
  return visit(item);
}

const block = z
  .object({
    component: z.enum(blockNames),
    children: childrenAt(4),
    notify: z.enum(["stage", "wake"]).default("stage"),
    text: z.string().default(""),
    dataset: z.string().nullish(),
    query: querySchema.nullish(),
    layer: z.string().nullish(),
  })
  .strict()
  .refine(acceptsChildren)
  .refine((item) => !item.text || blockSettings(item.component).includes("text"))
  .refine(withinBudget);
const title = z
  .string()
  .trim()
  .min(1)
  .refine((value) => Array.from(value).length <= limits.title);
const page = z.object({ title, blocks: z.array(block).max(limits.blocks).default([]) }).strict();
export const groupSchema = z
  .object({
    version: z.literal(1).default(1),
    title,
    pages: z.array(page).nonempty().max(limits.pages),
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
  home: z.string(),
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
} satisfies Record<keyof typeof snapshot, z.ZodTypeAny>);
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
  const clean = Array.from(base.trim()).slice(0, limits.title).join("") || "Untitled workbench";
  if (!taken.has(clean)) return clean;
  for (let n = 2; n < 1000; n++) {
    const suffix = ` ${n}`;
    const candidate =
      Array.from(clean)
        .slice(0, limits.title - suffix.length)
        .join("")
        .trimEnd() + suffix;
    if (!taken.has(candidate)) return candidate;
  }
  return (
    Array.from(clean)
      .slice(0, limits.title - 8)
      .join("") +
    " " +
    Date.now().toString().slice(-6)
  );
}

/** A snapshot has a fresh A2UI identity. Local selections follow the page layout. */
export function layoutKey(message?: View["surface"]) {
  const create = message?.createSurface;
  if (!create) return undefined;
  const metadata = z
    .object({ layout: z.string() })
    .safeParse(create.metadata?.extensions?.fieldwork);
  return metadata.success ? metadata.data.layout : create.surfaceId;
}

const A2UI = "org.a2ui/ui";
const capabilities = { rendererCapabilities: { "1.0": { supportedCatalogIds: [CATALOG_ID] } } };
const envelopes = z.object({ messages: z.tuple([CreateSurfaceMessageSchema]) });

/** A tool registered when this build was made. Generated from the server. */
export type ToolName = keyof typeof tools;
type WithFlag<Flag extends string> = {
  [Name in ToolName]: Flag extends keyof (typeof tools)[Name] ? Name : never;
}[ToolName];

const flags: Record<string, Record<string, boolean | string>> = tools;

/**
 * Whether a call edits or retires the open place instead of leaving it. The
 * tool says so in its own metadata (`in_place` in agent_core/protocols.py).
 */
export function editsInPlace(name: string, args: Record<string, unknown>) {
  const rule = flags[name]?.inPlace;
  return typeof rule === "string" ? Boolean(args[rule]) : rule === true;
}

/** Whether a tool's result is drawn as a card in the chat (the `card` tag). */
export function drawsCard(name: string) {
  return flags[name]?.card === true;
}

// Only a validated MCP form can introduce a name absent from this build.
type FormTool = Operation["name"];
export type Action = (
  name: WithFlag<"revision"> | FormTool,
  args: Record<string, unknown>,
  notify?: Block["notify"],
) => Promise<boolean>;

let connection: Promise<Client> | undefined;
async function connect() {
  const client = new Client(
    { name: "agent-web", version: "0.1.0" },
    {
      versionNegotiation: { mode: "auto" },
      extensions: [
        {
          id: A2UI,
          setup(ctx) {
            ctx.capability(capabilities);
          },
        },
      ],
    },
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
  name: ToolName | FormTool,
  args: Record<string, unknown> = {},
): Promise<unknown> {
  const started = performance.now();
  const entry = { caller: "you" as const, tool: name, args };
  const elapsed = () => Math.round(performance.now() - started);
  try {
    const client = await getClient();
    const result = await client.callTool({ name, arguments: args, _meta: { a2ui: capabilities } });
    if (result.isError) {
      const error = Array.isArray(result.content) ? result.content[0] : undefined;
      const raw = error?.type === "text" ? error.text : "Console operation failed";
      throw new Error(raw.replace(/^Error calling tool '[^']+':\s*/, ""));
    }
    const payload = z.record(z.unknown()).parse(result.structuredContent);
    const ui = result._meta?.[A2UI];
    if (ui !== undefined) payload.surface = envelopes.parse(ui).messages[0];
    recordCall({
      ...entry,
      ms: elapsed(),
      revision: typeof payload.revision === "number" ? payload.revision : undefined,
    });
    return payload;
  } catch (error) {
    const message = error instanceof Error ? error.message : "Console operation failed";
    recordCall({ ...entry, ms: elapsed(), error: message });
    throw error;
  }
}

/** Call a tool that answers with a snapshot, and validate it. */
export async function call(
  name: WithFlag<"snapshot"> | FormTool = "read_console",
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
