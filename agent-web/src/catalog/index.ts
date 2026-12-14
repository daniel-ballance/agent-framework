/**
 * The catalog: every block type this app can render, and nothing else.
 *
 * The server names these components in its A2UI surface (CATALOG_ID matches
 * agent_core.surface.CATALOG). A name that is not registered here does not
 * render. To add a block type: add it to the `component` enum in
 * lib/console.ts, then TypeScript will ask for a renderer in `renderers` below
 * and an entry in gallery.ts.
 */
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

export const CATALOG_ID = "urn:agent-core:console:v1";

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
