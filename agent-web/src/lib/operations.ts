/**
 * Row forms discovered from the server.
 *
 * Any MCP tool whose metadata carries an `agent-core/form` binding becomes a
 * row action on the Records block showing that dataset. Nothing here names a
 * tool: add one in Python (agent_core/forms.py) and it appears.
 */
import { z } from "zod";
import { getClient } from "./console";

const FORM_META = "agent-core/form";
const field = z.object({
  type: z.enum(["string", "integer"]),
  enum: z.array(z.string()).optional(),
  description: z.string().optional(),
  minimum: z.number().optional(),
  maximum: z.number().optional(),
});
const operation = z.object({
  name: z.string().min(1).brand<"McpForm">(),
  title: z.string(),
  description: z.string(),
  inputSchema: z.object({
    properties: z.record(field),
    required: z.array(z.string()),
  }),
  _meta: z.object({
    [FORM_META]: z.object({
      dataset: z.string(),
      key: z.string(),
      columns: z.record(z.string()),
    }),
  }),
});
export type Operation = z.infer<typeof operation>;
export const formBinding = (form: Operation) => form._meta[FORM_META];

async function discover() {
  const client = await getClient();
  const forms = new Map<string, Operation[]>();
  let cursor: string | undefined;
  do {
    const page = await client.listTools({ cursor });
    for (const tool of page.tools) {
      if (!tool._meta || !(FORM_META in tool._meta)) continue;
      const form = operation.parse(tool);
      const key = formBinding(form).dataset;
      forms.set(key, [...(forms.get(key) ?? []), form]);
    }
    cursor = page.nextCursor;
  } while (cursor);
  return forms;
}

let pending: ReturnType<typeof discover> | undefined;
/** Form tools by dataset name, fetched once per page load. */
export function operations() {
  pending ??= discover().catch((error) => {
    pending = undefined;
    throw error;
  });
  return pending;
}
