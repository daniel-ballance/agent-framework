import { z } from "zod";
import { getClient, operationNames } from "./console";

const field = z.object({
  type: z.enum(["string", "integer"]),
  enum: z.array(z.string()).optional(),
  description: z.string().optional(),
  minimum: z.number().optional(),
  maximum: z.number().optional(),
});
const operation = z.object({
  name: z.enum(operationNames),
  title: z.string(),
  description: z.string(),
  inputSchema: z.object({
    properties: z.record(field),
    required: z.array(z.string()),
  }),
  _meta: z.object({
    "agent-core/form": z.object({
      dataset: z.string(),
      key: z.string(),
      columns: z.record(z.string()),
    }),
  }),
});
export type Operation = z.infer<typeof operation>;

async function discover() {
  const client = await getClient();
  const forms = new Map<string, Operation>();
  let cursor: string | undefined;
  do {
    const page = await client.listTools({ cursor });
    for (const tool of page.tools) {
      if (!operationNames.some((name) => name === tool.name)) continue;
      const form = operation.parse(tool);
      forms.set(form._meta["agent-core/form"].dataset, form);
    }
    cursor = page.nextCursor;
  } while (cursor);
  return forms;
}

let pending: ReturnType<typeof discover> | undefined;
export function operations() {
  pending ??= discover().catch((error) => {
    pending = undefined;
    throw error;
  });
  return pending;
}
