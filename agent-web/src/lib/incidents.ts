import { z } from "zod";
import { GALLERY } from "../catalog/gallery";
import { limits } from "./limits";

export const priorities = ["P1", "P2", "P3"] as const;
export const owners = ["Unassigned", "Jo", "Sam"] as const;
export const statuses = ["Open", "In progress", "Resolved"] as const;
export const querySchema = z
  .object({
    priority: z.enum(priorities).nullable().default(null),
    owner: z.enum(owners).nullable().default(null),
    status: z.enum(statuses).nullable().default(null),
    search: z
      .string()
      .refine((text) => Array.from(text).length <= limits.search)
      .default(""),
    sort: z.enum(["priority", "due"]).default("priority"),
  })
  .strict();
export type Query = z.infer<typeof querySchema>;
export type Selection = { selected: string | null; query: Query };
export const incident = z.object({
  id: z.string(),
  title: z.string(),
  due: z.string(),
  owner: z.enum(owners),
  status: z.enum(statuses),
  priority: z.enum(priorities),
  version: z.number().int(),
  notes: z.array(z.object({ author: z.string(), time: z.string(), text: z.string() })),
});
export type Incident = z.infer<typeof incident>;
export const proposal = z.object({
  operation: z.string().uuid(),
  record: z.string(),
  title: z.string(),
  field: z.enum(["owner", "status", "note"]),
  version: z.number().int(),
  before: z.string(),
  after: z.string(),
});
export type Proposal = z.infer<typeof proposal>;
export const reviewSchema = z.object({ kind: z.literal("proposal"), proposal });
export const cardSchema = z.discriminatedUnion("kind", [
  reviewSchema,
  z.object({ kind: z.literal("detail"), row: incident, at: z.string() }),
  z.object({
    kind: z.literal("results"),
    rows: z.array(incident),
    query: querySchema,
    at: z.string(),
  }),
]);
export type Card = z.infer<typeof cardSchema>;
const receipt = z.object({
  proposal,
  result: z.enum(["cancelled", "applied", "undone"]),
  at: z.string(),
  undone_at: z.string().nullish(),
  undone_revision: z.number().nullish(),
  version: z.number(),
  revision: z.number(),
});
export const deskSchema = z.object({ rows: z.array(incident), receipts: z.record(receipt) });

/**
 * A decision carries an operation ID, so it can commit before its reply is
 * lost. This is the receipt that call should have left, or nothing for a call
 * that cannot be reconciled.
 */
export function expectedReceipt(
  name: string,
  args: Record<string, unknown>,
): { operation: unknown; result: z.infer<typeof receipt>["result"] } | undefined {
  const { decide, undo } = GALLERY.Incidents.actions;
  if (name === undo) return { operation: args.operation, result: "undone" };
  if (name === decide)
    return {
      operation: (args.proposal as { operation?: unknown } | undefined)?.operation,
      result: args.confirm ? "applied" : "cancelled",
    };
  return undefined;
}
export function matches(rows: Incident[], query: Query) {
  return rows
    .filter(
      (r) =>
        (!query.priority || r.priority === query.priority) &&
        (!query.owner || r.owner === query.owner) &&
        (!query.status || r.status === query.status) &&
        (r.id + " " + r.title).toLowerCase().includes(query.search.trim().toLowerCase()),
    )
    .sort((a, b) => a[query.sort].localeCompare(b[query.sort]) || a.due.localeCompare(b.due));
}
export function queryTitle(q: Query) {
  return [q.owner, q.priority === "P1" ? "urgent" : q.priority, q.status, q.search, "incidents"]
    .filter(Boolean)
    .join(" ")
    .replace(/^./, (c) => c.toUpperCase());
}
