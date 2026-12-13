import { useId, useRef, useState, useEffect } from "react";
import { ArrowUp, Plus, Trash2, X } from "lucide-react";
import { components, type Block, type Group } from "./lib/console";

export function Editor({
  initial,
  close,
  save,
}: {
  initial: Group;
  close: () => void;
  save: (group: Group) => Promise<boolean>;
}) {
  const titleId = useId();
  const groupId = useId();
  const ref = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState(initial);
  const [error, setError] = useState("");
  useEffect(() => {
    const dialog = ref.current;
    if (dialog) {
      dialog.querySelector("input")?.setAttribute("autofocus", "");
      dialog.showModal();
    }
  }, []);
  function edit(fn: (group: Group) => void) {
    const next = structuredClone(draft);
    fn(next);
    setDraft(next);
  }
  return (
    <dialog ref={ref} onClose={close} aria-labelledby={titleId}>
      <form
        onSubmit={async (event) => {
          event.preventDefault();
          if (await save(draft)) ref.current?.close();
          else
            setError("Save failed. Check the name and reopen the editor if the workspace changed.");
        }}
      >
        <div className="line">
          <h1 id={titleId}>Workbench editor</h1>
          <button type="button" aria-label="Close editor" onClick={() => ref.current?.close()}>
            <X />
          </button>
        </div>
        <label htmlFor={groupId}>Group name</label>
        <input
          id={groupId}
          required
          maxLength={64}
          value={draft.title}
          onChange={(e) => edit((g) => (g.title = e.target.value))}
        />

        {draft.pages.map((page, i) => (
          <fieldset key={i}>
            <legend>Page {i + 1}</legend>
            <div className="line">
              <input
                required
                aria-label={`Page title ${i + 1}`}
                maxLength={64}
                value={page.title}
                onChange={(e) => edit((g) => (g.pages[i]!.title = e.target.value))}
              />
              <button
                type="button"
                aria-label={`Remove page ${i + 1}`}
                disabled={draft.pages.length === 1}
                onClick={() => edit((g) => g.pages.splice(i, 1))}
              >
                <Trash2 />
              </button>
            </div>
            {page.blocks.map((block, j) => {
              function update(patch: Partial<Block>) {
                edit((g) => Object.assign(g.pages[i]!.blocks[j]!, patch));
              }
              return (
                <div key={j}>
                  <div className="line">
                    <select
                      aria-label={`Component ${j + 1} on page ${i + 1}`}
                      value={block.component}
                      onChange={(e) => update({ component: e.target.value as Block["component"] })}
                    >
                      {components.map((c) => (
                        <option key={c}>{c}</option>
                      ))}
                    </select>
                    {["EndpointTable", "Platforms"].includes(block.component) && (
                      <select
                        aria-label={`Agent notification ${j + 1} on page ${i + 1}`}
                        value={block.notify}
                        onChange={(e) => update({ notify: e.target.value as Block["notify"] })}
                      >
                        <option value="stage">Stage activity</option>
                        <option value="wake">Wake agent</option>
                      </select>
                    )}
                    <button
                      type="button"
                      aria-label={`Move up ${j + 1} on page ${i + 1}`}
                      disabled={!j}
                      onClick={() =>
                        edit((g) => {
                          const blocks = g.pages[i]!.blocks;
                          blocks.splice(j - 1, 0, ...blocks.splice(j, 1));
                        })
                      }
                    >
                      <ArrowUp />
                    </button>
                    <button
                      type="button"
                      aria-label={`Remove component ${j + 1} on page ${i + 1}`}
                      disabled={page.blocks.length === 1}
                      onClick={() => edit((g) => g.pages[i]!.blocks.splice(j, 1))}
                    >
                      <Trash2 />
                    </button>
                  </div>
                  {block.component === "Note" && (
                    <textarea
                      aria-label={`Note ${j + 1} on page ${i + 1}`}
                      maxLength={500}
                      value={block.text}
                      onChange={(e) => update({ text: e.target.value })}
                    />
                  )}
                </div>
              );
            })}
            <button
              type="button"
              disabled={page.blocks.length >= 12}
              onClick={() =>
                edit((g) =>
                  g.pages[i]!.blocks.push({ component: "Note", text: "", notify: "stage" }),
                )
              }
            >
              <Plus />
              Component
            </button>
          </fieldset>
        ))}
        <button
          type="button"
          disabled={draft.pages.length >= 10}
          onClick={() =>
            edit((g) =>
              g.pages.push({
                title: "New page",
                blocks: [{ component: "EndpointTable", text: "", notify: "stage" }],
              }),
            )
          }
        >
          <Plus />
          Page
        </button>
        {error && <p role="alert">{error}</p>}
        <footer>
          <button type="button" onClick={() => ref.current?.close()}>
            Cancel
          </button>
          <button className="primary">Save workbench</button>
        </footer>
      </form>
    </dialog>
  );
}
