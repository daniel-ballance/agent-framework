import type { View } from "../lib/console";

export function makeView(overrides: Partial<View> = {}): View {
  return {
    revision: 1,
    automationsVersion: 0,
    groups: ["Stack Overview", "MCP Form Demos"],
    home: "Stack Overview",
    builtIns: {
      "Stack Overview": ["Overview", "Catalog"],
      "MCP Form Demos": ["Live Schema-Driven Form"],
    },
    sections: [
      { title: "Protocols & Streaming", icon: "cable", groups: ["Stack Overview"] },
      { title: "Demos & Tooling", icon: "wrench", groups: ["MCP Form Demos"] },
    ],
    destinations: {},
    sources: { Records: ["MCP Form Demos"], Bets: ["All bets"], Flow: ["One turn"] },
    layers: ["Protocols", "Python", "Web"],
    locked: true,
    level: { number: 3, name: "Agent driven" },
    agentEnabled: true,
    starters: [],
    agentLabel: "GPT-6.1 Terra · Low",
    ongoingId: "ongoing",
    group: {
      title: "Stack Overview",
      version: 1,
      pages: [
        { title: "Overview", blocks: [{ component: "Summary", notify: "stage", text: "" }] },
        { title: "Catalog", blocks: [{ component: "StackTable", notify: "stage", text: "" }] },
      ],
    },
    page: 0,
    recent: [],
    surface: null,
    ...overrides,
  };
}
