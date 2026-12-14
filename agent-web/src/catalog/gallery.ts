import type { Block } from "../lib/console";

type Entry = {
  title: string;
  description: string;
  /** Which thumbnail sketch BlockGallery.tsx draws. */
  thumb: "tiles" | "bars" | "table" | "cards" | "steps" | "stairs" | "lines";
};

/** What the block gallery shows for each component. One entry per block type. */
export const GALLERY: Record<Block["component"], Entry> = {
  Summary: {
    title: "Summary",
    description: "Counts for the stack under the current filter.",
    thumb: "tiles",
  },
  Layers: {
    title: "Stack layers",
    description: "A bar per layer. Clicking one filters the page.",
    thumb: "bars",
  },
  StackTable: {
    title: "Technology catalog",
    description: "The stack as a table, with details for the selected row.",
    thumb: "table",
  },
  Records: {
    title: "Records",
    description: "A named table, with row actions where a tool offers them.",
    thumb: "table",
  },
  Bets: {
    title: "Bets",
    description: "One decision record, or the whole ledger.",
    thumb: "cards",
  },
  Flow: {
    title: "Flow",
    description: "A step-by-step diagram that names the code involved.",
    thumb: "steps",
  },
  Ladder: {
    title: "Levels",
    description: "The four levels of agent involvement, or one of them.",
    thumb: "stairs",
  },
  Note: {
    title: "Note",
    description: "Prose with headings, lists, callouts and code.",
    thumb: "lines",
  },
  Experiments: {
    title: "Experiments",
    description: "Try six ways people and assistants work together on a sample incident.",
    thumb: "steps",
  },
  Procurement: {
    title: "Procurement",
    description: "Review renewal deadlines and prepare approval requests.",
    thumb: "table",
  },
  Behaviour: {
    title: "Agent behaviour lab",
    description: "Replay messy conversations and check what actually changed.",
    thumb: "steps",
  },
  Access: {
    title: "Access review",
    description: "Check who has access and practice a contractor’s departure.",
    thumb: "table",
  },
  Incidents: {
    title: "Incident queue",
    description: "Practice reviewing an assistant’s proposed changes to sample incidents.",
    thumb: "table",
  },
  Automations: {
    title: "Automations",
    description: "Scheduled checks, what matches now and how the last run went.",
    thumb: "cards",
  },
};

/** The name shown for a block in edit chrome, previews and notices. */
export function blockLabel(item: Block): string {
  return item.dataset ?? GALLERY[item.component].title;
}
