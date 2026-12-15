import type { Block, View } from "../lib/console";
import { blockNames, GALLERY, primitiveNames } from "./gallery";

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
      {[
        {
          title: "Fieldwork blocks",
          names: blockNames.filter((name) => !("primitive" in GALLERY[name])),
        },
        { title: "A2UI primitives", names: primitiveNames },
      ].map(({ title, names }) => (
        <section key={title} aria-label={title}>
          <h3>{title}</h3>
          <div className="gallery-grid">
            {names.map((component) => (
              <button
                key={component}
                type="button"
                className="gallery-card"
                disabled={busy || full}
                onClick={() => onAdd(defaultBlock(component))}
              >
                <span className="gallery-meta">
                  <strong>{GALLERY[component].title}</strong>
                  <span>{GALLERY[component].description}</span>
                </span>
              </button>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
