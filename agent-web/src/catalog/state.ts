/**
 * The only place a block may keep state. `make lint-protocols` enforces it.
 *
 * A value a person can set goes in `useShared`, which sends it with the next
 * turn, so the agent knows what the person is looking at before anything is
 * saved. Declare its name and meaning under `state` in gallery.ts. The other
 * two hooks have no setter and cannot hold a choice: `useBusy` is raised while
 * work runs, and `useLoaded` holds what a tool returned.
 */
import {
  createContext,
  useContext,
  useEffect,
  useEffectEvent,
  useId,
  useState,
  type Dispatch,
  type SetStateAction,
} from "react";
import { pageState, type SharedState } from "../lib/shared";
import type { GALLERY } from "./gallery";

type Gallery = typeof GALLERY;
type Stateful = {
  [Block in keyof Gallery]: Gallery[Block] extends { state: object } ? Block : never;
}[keyof Gallery];
type StateName<Block extends Stateful> = Gallery[Block] extends { state: infer Declared }
  ? keyof Declared & string
  : never;

/** Where shared values are collected for the next turn. */
export const Shared = createContext<SharedState>(pageState);

/** The block's position on the page. Surface provides it; a chat card has none. */
export const Place = createContext<number | null>(null);

/**
 * State the agent is told about. Use it wherever you would reach for useState.
 * Hold JSON. Empty values (null, false, "", [] and {}) are not sent.
 */
export function useShared<Block extends Stateful, Value>(
  block: Block,
  name: StateName<Block>,
  initial: Value | (() => Value),
): [Value, Dispatch<SetStateAction<Value>>] {
  const [value, setValue] = useState(initial);
  const shared = useContext(Shared);
  const index = useContext(Place);
  const id = useId();
  useEffect(() => {
    shared.set(id, { block, index, name, value });
    return () => shared.delete(id);
  }, [shared, id, block, index, name, value]);
  return [value, setValue];
}

/** True while work started through `run` is unfinished. */
export function useBusy(): [boolean, <Result>(work: () => Promise<Result>) => Promise<Result>] {
  const [running, setRunning] = useState(0);
  async function run<Result>(work: () => Promise<Result>) {
    setRunning((count) => count + 1);
    try {
      return await work();
    } finally {
      setRunning((count) => count - 1);
    }
  }
  return [running > 0, run];
}

/**
 * A value read from the server. It loads again when `key` changes and keeps
 * the previous value meanwhile. A null key loads nothing. `again` may return
 * a delay in milliseconds to poll. A loader that resolves to undefined leaves
 * the value as it was.
 */
export function useLoaded<Value>(
  key: string | null,
  load: () => Promise<Value | undefined>,
  again?: (value: Value) => number | undefined,
): { value: Value | undefined; busy: boolean; failed: boolean } {
  const [state, setState] = useState<{ settled: string | null; value?: Value; failed: boolean }>({
    settled: null,
    failed: false,
  });
  const read = useEffectEvent(load);
  const repeat = useEffectEvent((value: Value) => again?.(value));
  useEffect(() => {
    if (key === null) return;
    let stopped = false;
    let timer: number | undefined;
    async function attempt() {
      try {
        const value = await read();
        if (stopped) return;
        if (value === undefined) {
          setState((previous) => ({ ...previous, settled: key, failed: false }));
          return;
        }
        setState({ settled: key, value, failed: false });
        const delay = repeat(value);
        if (delay !== undefined) timer = window.setTimeout(() => void attempt(), delay);
      } catch {
        if (!stopped) setState((previous) => ({ ...previous, settled: key, failed: true }));
      }
    }
    void attempt();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [key]);
  const busy = key !== null && state.settled !== key;
  return { value: state.value, busy, failed: !busy && state.failed };
}
