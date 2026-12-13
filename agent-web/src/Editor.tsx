import { useId, useRef, useState, useEffect } from "react";
import { v4 } from "uuid";
import { ArrowDown, ArrowUp, Plus, Trash2, X } from "lucide-react";
import { groupSchema, components, type Block, type Group } from "./lib/console";

function draftBlock(block: Block) {
  return { ...block, key: v4() };
}
function makeDraft(group: Group) {
  return {
    ...group,
    pages: group.pages.map((page) => ({ ...page, blocks: page.blocks.map(draftBlock) })),
  };
}
function definition(draft: ReturnType<typeof makeDraft>): Group {
  return groupSchema.parse({
    ...draft,
    pages: draft.pages.map((page) => ({
      ...page,
      blocks: page.blocks.map(({ component, notify, platform, text }) => ({
        component,
        notify,
        platform,
        text,
      })),
    })),
  });
}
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
  const [draft, setDraft] = useState(() => makeDraft(initial));
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    const dialog = ref.current;
    if (dialog) {
      dialog.querySelector("input")?.setAttribute("autofocus", "");
      dialog.showModal();
    }
  }, []);
  function edit(fn: (group: typeof draft) => void) {
    const next = structuredClone(draft);
    fn(next);
    setDraft(next);
    setError("");
  }
  return (
    <dialog ref={ref} onClose={close} aria-labelledby={titleId}>
      <form
        aria-labelledby={titleId}
        onSubmit={async (event) => {
          event.preventDefault();
          if (saving) return;
          setSaving(true);
          if (await save(definition(draft))) ref.current?.close();
          else
            setError("Save failed. Check the name and reopen the editor if the workspace changed.");
          setSaving(false);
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
              function move(delta: number) {
                edit((g) => {
                  const blocks = g.pages[i]!.blocks;
                  blocks.splice(j + delta, 0, ...blocks.splice(j, 1));
                });
                setStatus(`Moved component to position ${j + delta + 1} on ${page.title}.`);
              }
              return (
                <div key={block.key} className="editor-block">
                  <div className="line">
                    <select
                      aria-label={`Component ${j + 1} on page ${i + 1}`}
                      value={block.component}
                      onChange={(e) =>
                        update({
                          component: e.target.value as Block["component"],
                          platform: null,
                          text: "",
                          notify: "stage",
                        })
                      }
                    >
                      {components.map((c) => (
                        <option key={c} value={c}>
                          {c === "EndpointTable"
                            ? "Endpoint table"
                            : c === "Platforms"
                              ? "Operating systems"
                              : c}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      aria-label={`Move up ${j + 1} on page ${i + 1}`}
                      disabled={!j}
                      onClick={() => move(-1)}
                    >
                      <ArrowUp />
                    </button>
                    <button
                      type="button"
                      disabled={j === page.blocks.length - 1}
                      aria-label={`Move down ${j + 1} on page ${i + 1}`}
                      onClick={() => move(1)}
                    >
                      <ArrowDown />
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
                  {block.component !== "Note" && (
                    <div className="block-settings">
                      <label>
                        Starting filter
                        <select
                          name="platform"
                          aria-label={`Starting filter ${j + 1} on page ${i + 1}`}
                          value={block.platform ?? ""}
                          onChange={(e) =>
                            update({ platform: (e.target.value || null) as Block["platform"] })
                          }
                        >
                          <option value="">Follow page</option>
                          <option value="All">All platforms</option>
                          <option>Windows</option>
                          <option>macOS</option>
                          <option>Linux</option>
                        </select>
                      </label>
                      {["EndpointTable", "Platforms"].includes(block.component) && (
                        <label>
                          Agent notification
                          <select
                            aria-label={`Agent notification ${j + 1} on page ${i + 1}`}
                            value={block.notify}
                            onChange={(e) => update({ notify: e.target.value as Block["notify"] })}
                          >
                            <option value="stage">Stage activity</option>
                            <option value="wake">Wake agent</option>
                          </select>
                        </label>
                      )}
                    </div>
                  )}
                  {block.component === "Note" && (
                    <textarea
                      aria-label={`Note ${j + 1} on page ${i + 1}`}
                      required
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
                  g.pages[i]!.blocks.push(
                    draftBlock({ component: "Note", text: "", notify: "stage" }),
                  ),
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
                blocks: [draftBlock({ component: "EndpointTable", text: "", notify: "stage" })],
              }),
            )
          }
        >
          <Plus />
          Page
        </button>
        <span role="status" className="sr-only">
          {status}
        </span>
        {error && <p role="alert">{error}</p>}
        <footer>
          <button type="button" onClick={() => ref.current?.close()}>
            Cancel
          </button>
          <button className="primary" disabled={saving}>
            Save workbench
          </button>
        </footer>
      </form>
    </dialog>
  );
}
