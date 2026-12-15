/** Run make generate-contract after changing Block. The renderer and
 * gallery maps are checked against the resulting component names. */
export { catalog as CATALOG_ID } from "../../../src/agent_core/contract.json";
import type { Block } from "../lib/console";
import { automations } from "./Automations";
import { experiments } from "./Experiments";
import { procurement } from "./Procurement";
import { behaviour } from "./Behaviour";
import { access } from "./Access";
import { incidents } from "./Incidents";
import { bets } from "./Bets";
import { flowBlock } from "./Flow";
import { ladderBlock } from "./Ladder";
import { note } from "./Note";
import { records } from "./Records";
import { layers, stackTable, summary } from "./Stack";

const renderers = {
  Summary: summary,
  Layers: layers,
  StackTable: stackTable,
  Records: records,
  Bets: bets,
  Flow: flowBlock,
  Ladder: ladderBlock,
  Note: note,
  Automations: automations,
  Access: access,
  Procurement: procurement,
  Behaviour: behaviour,
  Incidents: incidents,
  Experiments: experiments,
} satisfies Record<Block["component"], unknown>;

export const components = Object.values(renderers);
