/**
 * What blocks are holding that no tool has saved yet, kept so a turn can send it.
 *
 * `useShared` (catalog/state.ts) writes here. `runTurn` reads `entries()` into the
 * AG-UI state, where `agent_core.agent.Shared` validates it against the catalog.
 */
export type SharedEntry = {
  block: string;
  /** The block's position on the page, or null inside a chat card. */
  index: number | null;
  name: string;
  /** JSON text, or `{"tooLarge": n}` when the value is over the limit. */
  value: string;
};

/** Mirrors the bounds on `Cursor.shared`. A cross-language test compares them. */
export const sharedLimits = { entries: 24, value: 1000 };

type Held = Omit<SharedEntry, "value"> & { value: unknown };

/** A closed dialog, an unticked box or an empty draft says nothing. */
function empty(value: unknown) {
  if (value == null || value === false || value === "") return true;
  if (Array.isArray(value)) return value.length === 0;
  return typeof value === "object" && Object.keys(value).length === 0;
}

function encode(value: unknown) {
  try {
    return JSON.stringify(value) as string | undefined;
  } catch {
    return undefined;
  }
}

export class SharedState {
  private held = new Map<string, Held>();

  set(id: string, entry: Held) {
    this.held.set(id, entry);
  }

  delete(id: string) {
    this.held.delete(id);
  }

  /** Empty values are left out. A value too large to send says how large it is. */
  entries(): SharedEntry[] {
    const sent: SharedEntry[] = [];
    for (const { value, ...place } of this.held.values()) {
      if (empty(value)) continue;
      const text = encode(value);
      const fits = text !== undefined && text.length <= sharedLimits.value;
      sent.push({ ...place, value: fits ? text : JSON.stringify({ tooLarge: text?.length ?? 0 }) });
    }
    return sent.slice(0, sharedLimits.entries);
  }
}

/** One per document. Tests supply their own through the `Shared` context. */
export const pageState = new SharedState();
