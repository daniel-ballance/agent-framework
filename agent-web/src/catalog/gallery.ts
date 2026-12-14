import type { Block } from "../lib/console";

type Entry = {
  title: string;
  description: string;
};

/** What the block gallery shows for each component. One entry per block type. */
export const GALLERY: Record<Block["component"], Entry> = {
  Summary: {
    title: "Summary",
    description: "Counts for the stack under the current filter.",
  },
  Layers: {
    title: "Stack layers",
    description: "A bar per layer. Clicking one filters the page.",
  },
  StackTable: {
    title: "Technology catalog",
    description: "The stack as a table, with details for the selected row.",
  },
  Records: {
    title: "Records",
    description: "A named table, with row actions where a tool offers them.",
  },
  Bets: {
    title: "Bets",
    description: "One decision record, or the whole ledger.",
  },
  Flow: {
    title: "Flow",
    description: "A step-by-step diagram that names the code involved.",
  },
  Ladder: {
    title: "Levels",
    description: "The four levels of agent involvement, or one of them.",
  },
  Note: {
    title: "Note",
    description: "Prose with headings, lists, callouts and code.",
  },
  Experiments: {
    title: "Experiments",
    description: "Try six ways people and assistants work together on a sample incident.",
  },
  Procurement: {
    title: "Procurement",
    description: "Review renewal deadlines and prepare approval requests.",
  },
  Behaviour: {
    title: "Agent behaviour lab",
    description: "Replay messy conversations and check what actually changed.",
  },
  Access: {
    title: "Access review",
    description: "Check who has access and practice a contractor’s departure.",
  },
  Incidents: {
    title: "Incident queue",
    description: "Practice reviewing an assistant’s proposed changes to sample incidents.",
  },
  Automations: {
    title: "Automations",
    description: "Scheduled checks, what matches now and how the last run went.",
  },
};

/** The name shown for a block in edit chrome, previews and notices. */
export function blockLabel(item: Block): string {
  return item.dataset ?? GALLERY[item.component].title;
}
