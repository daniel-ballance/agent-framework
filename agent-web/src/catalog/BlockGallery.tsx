import type { Block, View } from "../lib/console";
import { GALLERY } from "./gallery";

const SKETCH = {
  tiles: [null, null, null],
  bars: ["86%", "54%", "38%"],
  table: [null, null, null],
  cards: [null, null, null, null],
  steps: [null, null, null],
  stairs: ["25%", "50%", "75%", "100%"],
  lines: ["92%", "78%", "56%"],
} satisfies Record<(typeof GALLERY)[Block["component"]]["thumb"], (string | null)[]>;

function Thumbnail({ kind }: { kind: keyof typeof SKETCH }) {
  return (
    <span className={"gallery-thumb thumb-" + kind} aria-hidden="true">
      {SKETCH[kind].map((width, i) => (
        <i key={i} style={width ? { width } : undefined} />
      ))}
    </span>
  );
}

/** The "Add block" picker. Its cards come from GALLERY, its datasets from the server. */
export function BlockGallery({
  sources,
  existingBlocks,
  busy,
  full,
  onAdd,
}: {
  sources: View["sources"];
  existingBlocks: Block[];
  busy: boolean;
  full: boolean;
  onAdd: (block: Block) => void;
}) {
  function defaultBlock(component: Block["component"]): Block {
    // A data-bound block starts on the first dataset the page does not show yet.
    const names = sources[component];
    const used = new Set(existingBlocks.map((block) => block.dataset));
    const dataset = names ? (names.find((name) => !used.has(name)) ?? names[0] ?? null) : null;
    return { component, dataset, notify: "stage", layer: null, text: "" };
  }

  return (
    <div className="block-gallery">
      {(Object.keys(GALLERY) as Block["component"][]).map((component) => (
        <button
          key={component}
          type="button"
          className="gallery-card"
          disabled={busy || full}
          onClick={() => onAdd(defaultBlock(component))}
        >
          <Thumbnail kind={GALLERY[component].thumb} />
          <span className="gallery-meta">
            <strong>{GALLERY[component].title}</strong>
            <span>{GALLERY[component].description}</span>
          </span>
        </button>
      ))}
    </div>
  );
}
