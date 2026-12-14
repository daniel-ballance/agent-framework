import { z } from "zod";

const finding = z.object({
  contract: z.object({
    id: z.string(),
    supplier: z.string(),
    annual: z.number(),
    owner: z.string().nullable(),
    renewal: z.string(),
    notice: z.number(),
    version: z.number(),
    number: z.number().nullable(),
  }),
  deadline: z.string(),
  due: z.boolean(),
  exception: z.string().nullable(),
  evidence: z.string(),
});
const draft = z.object({
  item: finding,
  text: z.string(),
  result: z.union([z.number(), z.enum(["unknown", "draft", "unsent", "changed"])]),
});
export const purchasing = z.object({
  page: z.object({
    query: z.string(),
    offset: z.number(),
    more: z.boolean(),
    loaded: z.boolean(),
    items: z.array(finding),
  }),
  book: z.object({
    job: z.string().nullable(),
    drafts: z.record(draft),
    previous: z.array(draft),
    message: z.string(),
    fault: z.string(),
    buyer: z.boolean(),
  }),
});
export const investigation = z.object({
  job: z.string(),
  mode: z.enum(["investigate", "delegate", "exceptions"]),
  status: z.enum(["running", "ready", "failed"]),
  pages: z.number(),
  checked: z.number(),
  findings: z.array(finding),
  suggestions: z.record(z.string()),
  error: z.string().nullable(),
});
export type Purchasing = z.infer<typeof purchasing>;
export type Finding = z.infer<typeof finding>;
export type Progress = z.infer<typeof investigation>;
export function dateLabel(date: string) {
  return new Date(date + "T00:00:00Z").toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}
export function versions(items: Finding[]) {
  return Object.fromEntries(items.map(({ contract: c }) => [c.id, c.version]));
}
export function available(item: Finding, book: Purchasing["book"]) {
  const draft = book.drafts[item.contract.id];
  return (
    item.due &&
    !item.exception &&
    (!draft ||
      ((draft.result === "changed" || typeof draft.result === "number") &&
        draft.item.contract.version !== item.contract.version))
  );
}
