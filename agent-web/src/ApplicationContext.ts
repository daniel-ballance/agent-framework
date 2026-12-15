import { layoutKey } from "./lib/console";
import { createContext, useState } from "react";
import type { Action, View } from "./lib/console";

export function useApplication(view?: View) {
  const app = view?.application;
  const key = JSON.stringify([app?.key, app?.role, layoutKey(view?.surface)]);
  const [choice, setChoice] = useState<{ key: string; id: string | null }>();
  const id = choice?.key === key ? choice.id : app?.selected;
  const selected = id && app && Object.hasOwn(app.targets, id) ? id : null;
  return { selected, select: (id: string | null) => setChoice({ key, id }) };
}

export const ApplicationContext = createContext<{
  view: View;
  act: Action;
  selected: string | null;
  select: (id: string | null) => void;
  ask: () => void;
} | null>(null);
