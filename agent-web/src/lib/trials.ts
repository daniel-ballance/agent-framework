import { z } from "zod";
import { proposal, querySchema } from "./incidents";

const toolCall = z.object({ tool: z.string(), arguments: z.record(z.unknown()) });
const turn = z.object({
  request: z.string(),
  selection: z.object({ selected: z.string().nullable(), query: querySchema }),
  answer: z.string(),
  instructions: z.string(),
  history: z.string(),
  calls: z.array(toolCall),
  drafts: z.array(proposal),
});
export const experimentSchema = z.object({
  turns: z.array(turn),
  manual: toolCall.nullable(),
  proposal: proposal.nullable(),
  outcome: z
    .object({
      owner: z.string(),
      version: z.number(),
      result: z.string().nullable(),
      error: z.string().nullable(),
      receipts: z.number(),
      activity: z.array(z.string()),
    })
    .nullable(),
});
export type Experiment = z.infer<typeof experimentSchema>;
export type Turn = z.infer<typeof turn>;
