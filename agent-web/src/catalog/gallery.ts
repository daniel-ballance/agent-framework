import type { Block } from "../lib/console";

export const CATALOG_ID = "urn:agent-core:console:v1";

/** A block setting the editor offers. The server offers datasets itself. */
type Setting = "children" | "text" | "layer" | "notify";
type Entry = {
  primitive?: true;
  title: string;
  description: string;
  binding: string;
  actions: Record<string, string>;
  forms?: boolean;
  queueFilter?: true;
  /** Which settings the block takes. Python rejects any other (definitions.py). */
  settings?: readonly Setting[];
  /** Open the settings as soon as the block is added, because it starts empty. */
  setup?: true;
};

function basic(title: string, description: string, ...settings: Setting[]) {
  return { title, description, settings, primitive: true, binding: "Local", actions: {} } as const;
}

export const primitives = {
  Text: basic("Text", "Display plain text.", "text"),
  Icon: basic("Icon", "Show an information icon."),
  Divider: basic("Divider", "Separate sections with a horizontal line."),
  Row: basic("Row", "Arrange primitives side by side.", "children"),
  Column: basic("Column", "Stack primitives vertically.", "children"),
  Card: basic("Card", "Group related content in a panel.", "children"),
  List: basic("List", "Show a vertical list of items.", "children"),
  Tabs: basic(
    "Tabs",
    "One panel per child. Enter tab titles on separate lines.",
    "text",
    "children",
  ),
  Modal: basic("Modal", "Open content in a dialog. Text labels the trigger.", "text", "children"),
  TextField: basic("Text field", "A labelled, local text input.", "text"),
  CheckBox: basic("Checkbox", "Toggle a local choice.", "text"),
  ChoicePicker: basic("Choice picker", "Enter a label, then one option per line.", "text"),
  Slider: basic("Slider", "Choose a value from 0 to 100.", "text"),
  DateTimeInput: basic("Date and time", "Choose a local date and time.", "text"),
  Button: basic("Reset button", "Clear this page’s local input values."),
} satisfies Record<string, Entry>;
export type PrimitiveName = keyof typeof primitives;
export const primitiveNames = Object.keys(primitives) as [PrimitiveName, ...PrimitiveName[]];

/** Labels for the editor and the catalog's human-readable reference page. */
export const GALLERY = {
  Summary: {
    title: "Summary",
    description: "Counts for the stack under the current filter.",
    binding: "/stack or /scopeN",
    actions: {},
    settings: ["layer"],
  },
  Layers: {
    title: "Stack layers",
    description: "A bar per layer. Clicking one filters the page.",
    binding: "/stack or /scopeN",
    actions: { filterLayer: "filter_stack" },
    settings: ["layer", "notify"],
  },
  StackTable: {
    title: "Technology catalog",
    description: "The stack as a table, with details for the selected row.",
    binding: "/stack or /scopeN",
    actions: { filterLayer: "filter_stack", selectRow: "select_technology" },
    settings: ["layer", "notify"],
  },
  Records: {
    title: "Records",
    description: "A named table, with row actions where a tool offers them.",
    binding: "/dataN",
    actions: {},
    forms: true,
    settings: ["notify"],
    setup: true,
  },
  Bets: {
    title: "Bets",
    description: "One decision record, or the whole ledger.",
    binding: "/dataN",
    actions: { open: "open_page" },
  },
  Flow: {
    title: "Flow",
    description: "A step-by-step diagram that names the code involved.",
    binding: "/dataN",
    actions: {},
  },
  Ladder: {
    title: "Levels",
    description: "The four levels of agent involvement, or one of them.",
    binding: "/dataN",
    actions: {},
  },
  Note: {
    title: "Note",
    description: "Prose with headings, lists, callouts and code.",
    binding: "text",
    actions: {},
    settings: ["text"],
    setup: true,
  },
  Experiments: {
    title: "Experiments",
    description: "Try six ways people and assistants work together on a sample incident.",
    binding: "Local copy",
    actions: { run: "run_experiment" },
  },
  Procurement: {
    title: "Procurement",
    description: "Review renewal deadlines and prepare approval requests.",
    binding: "/dataN (active application)",
    actions: {
      prepare: "prepare_renewals",
      browse: "browse_contracts",
      review: "review_contracts",
      progress: "review_progress",
      decide: "decide_renewals",
      simulate: "simulate_purchasing",
    },
  },
  Behaviour: {
    title: "Agent behaviour lab",
    description: "Replay messy conversations and check what actually changed.",
    binding: "Local copy",
    actions: { replay: "replay_behaviour" },
  },
  Access: {
    title: "Access review",
    description: "Check who has access and practice a contractor’s departure.",
    binding: "/dataN (active application)",
    actions: {
      switchRole: "switch_access_role",
      requestChange: "request_access_change",
      manage: "manage_access",
    },
  },
  Incidents: {
    title: "Incident queue",
    queueFilter: true,
    description: "Practice reviewing an assistant’s proposed changes to sample incidents.",
    binding: "/dataN",
    actions: {
      find: "find_incidents",
      inspect: "inspect_incident",
      propose: "propose_incident",
      reset: "reset_incidents",
      open: "open_page",
      decide: "decide_incident",
      undo: "undo_incident",
      save: "save_group",
    },
  },
  Automations: {
    title: "Automations",
    description: "Scheduled checks, what matches now and how the last run went.",
    binding: "/dataN",
    actions: { save: "save_automation", remove: "delete_automation", run: "run_automation_now" },
  },
  ...primitives,
} as const satisfies Record<string, Entry>;

type BlockName = keyof typeof GALLERY;
export const blockNames = Object.keys(GALLERY) as [BlockName, ...BlockName[]];

/** The settings a block type takes, as its gallery entry declares them. */
export function blockSettings(component: BlockName): readonly Setting[] {
  const entry: Entry = GALLERY[component];
  return entry.settings ?? [];
}

/** Whether a new block opens its settings straight away. */
export function needsSetup(component: BlockName): boolean {
  const entry: Entry = GALLERY[component];
  return entry.setup === true || (entry.primitive === true && blockSettings(component).length > 0);
}

/** The field to focus when a block's settings open, or the button itself. */
export function firstSetting(component: BlockName, hasDatasets: boolean) {
  const settings = blockSettings(component);
  if ("primitive" in GALLERY[component] && settings.length) return "primitive";
  if (settings.includes("text")) return "note";
  if (hasDatasets) return "dataset";
  return settings.includes("layer") ? "layer" : "settings";
}

/** The name shown for a block in edit chrome, previews and notices. */
export function blockLabel(item: Block): string {
  return item.dataset ?? GALLERY[item.component].title;
}
