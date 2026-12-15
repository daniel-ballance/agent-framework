import { z } from "zod";
import { accessSchema } from "../lib/access";
import { purchasing } from "../lib/procurement";
/**
 * The catalog: every block type this app can render, and nothing else.
 *
 * Register each block here and in the gallery. `make export-catalog` gives
 * Python the resulting A2UI catalog, including the layout from Surface.tsx.
 */
import type { Block } from "../lib/console";
import { blockNames, GALLERY } from "./gallery";
import { automations, watches } from "./Automations";
import { experiments } from "./Experiments";
import { procurement } from "./Procurement";
import { behaviour } from "./Behaviour";
import { access } from "./Access";
import { incidents, dataSchema } from "./Incidents";
import { bets, ledger } from "./Bets";
import { flowBlock, flow } from "./Flow";
import { ladderBlock, ladder } from "./Ladder";
import { note } from "./Note";
import { records, reportSchema } from "./Records";
import { layers, stackTable, summary, stack } from "./Stack";

// A detached or role-redacted panel intentionally carries no live data.
const unavailable = z.object({ available: z.literal(false) }).strict();
export const renderers = {
  Summary: { renderer: summary, data: stack },
  Layers: { renderer: layers, data: stack },
  StackTable: { renderer: stackTable, data: stack },
  Records: { renderer: records, data: reportSchema },
  Bets: { renderer: bets, data: ledger },
  Flow: { renderer: flowBlock, data: flow },
  Ladder: { renderer: ladderBlock, data: ladder },
  Note: { renderer: note, data: null },
  Automations: { renderer: automations, data: watches },
  Access: { renderer: access, data: accessSchema.or(unavailable) },
  Procurement: { renderer: procurement, data: purchasing.or(unavailable) },
  Behaviour: { renderer: behaviour, data: null },
  Incidents: { renderer: incidents, data: dataSchema },
  Experiments: { renderer: experiments, data: null },
} satisfies Record<Block["component"], { renderer: unknown; data: z.ZodTypeAny | null }>;

export const components = blockNames.map((name) => {
  const { renderer } = renderers[name];
  if (renderer.name !== name) throw new Error(`Expected ${name}, registered ${renderer.name}`);
  return { ...renderer, metadata: { extensions: { fieldwork: GALLERY[name] } } };
});
