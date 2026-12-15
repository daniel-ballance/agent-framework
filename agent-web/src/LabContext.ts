import { layoutKey } from "./lib/console";
import { createContext, useState } from "react";
import type { Action, View } from "./lib/console";
import { querySchema, type Selection, type Query } from "./lib/incidents";

export function useIncidentSelection(view?: View) {
  const key = layoutKey(view?.surface);
  const [scope, setScope] = useState<{ key?: string; selection: Selection }>();
  const preset =
    view?.group?.pages[view.page]?.blocks.find((b) => b.component === "Incidents")?.query ??
    querySchema.parse({});
  const selection =
    scope?.key === key && scope ? scope.selection : { query: preset, selected: null };
  function update(next: Partial<Selection>) {
    setScope({ key, selection: { ...selection, ...next } });
  }
  return { selection, preset, update };
}
export type LabState = ReturnType<typeof useIncidentSelection> & {
  view: View;
  recovered?: string;
  act: Action;
  ask: () => void;
  reveal: () => void;
  refresh: () => Promise<void>;
};
export const LabContext = createContext<LabState | null>(null);
export const Builder = createContext(false);
export function filterSummary(query: Query) {
  return (
    [
      query.priority,
      query.owner,
      query.status,
      query.search,
      query.sort === "due" ? "Due first" : null,
    ]
      .filter(Boolean)
      .join(" · ") || "All incidents"
  );
}
