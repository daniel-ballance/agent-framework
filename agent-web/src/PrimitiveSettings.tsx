import { useState } from "react";
import { blockSettings, primitiveNames, primitives } from "./catalog/gallery";
import { withinBudget, type Primitive } from "./lib/console";
import { limits } from "./lib/limits";

function Fields({
  item,
  change,
  depth,
  focus,
}: {
  item: Primitive;
  change: (item: Primitive) => void;
  depth: number;
  focus?: string;
}) {
  const settings = blockSettings(item.component);
  const children = item.children ?? [];
  const entry = primitives[item.component];
  return (
    <>
      <small>{entry.description}</small>
      {settings.includes("text") && (
        <label className="block-config-note">
          {entry.title} text
          <textarea
            rows={2}
            data-edit-focus={focus}
            value={item.text}
            maxLength={limits.note}
            onChange={(event) => change({ ...item, text: event.target.value })}
          />
        </label>
      )}
      {settings.includes("children") && (
        <>
          {children.map((child, i) => (
            <fieldset className="primitive-item" key={i}>
              <legend>
                {i + 1}. {primitives[child.component].title}
              </legend>
              <Fields
                item={child}
                depth={depth + 1}
                change={(next) =>
                  change({
                    ...item,
                    children: children.map((other, j) => (j === i ? next : other)),
                  })
                }
              />
              <div className="block-config-field">
                {i > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      const reordered = [...children];
                      reordered.splice(i, 1);
                      reordered.splice(i - 1, 0, child);
                      change({ ...item, children: reordered });
                    }}
                  >
                    Move up
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => change({ ...item, children: children.filter((_, j) => j !== i) })}
                >
                  Remove item
                </button>
              </div>
            </fieldset>
          ))}
          {depth < 4 && children.length < limits.blocks && (
            <label className="block-config-field">
              Add item
              <select
                value=""
                data-edit-focus={settings.includes("text") ? undefined : focus}
                onChange={(event) => {
                  const component = primitiveNames.find((name) => name === event.target.value);
                  if (component)
                    change({ ...item, children: [...children, { component, text: "" }] });
                }}
              >
                <option value="" disabled>
                  Choose a primitive
                </option>
                {primitiveNames
                  .filter((name) => depth < 3 || !blockSettings(name).includes("children"))
                  .map((name) => (
                    <option key={name} value={name}>
                      {primitives[name].title}
                    </option>
                  ))}
              </select>
            </label>
          )}
        </>
      )}
    </>
  );
}

export function PrimitiveSettings({
  item,
  index,
  busy,
  save,
}: {
  item: Primitive;
  index: number;
  busy: boolean;
  save: (item: Primitive) => void;
}) {
  const [draft, setDraft] = useState(item);
  const valid = withinBudget(draft);
  return (
    <fieldset className="primitive-item" disabled={busy}>
      <legend>{primitives[item.component].title}</legend>
      <Fields item={draft} change={setDraft} depth={0} focus={`block-${index}-primitive`} />
      {!valid && <p role="alert">Use up to 32 items and {limits.note} characters in this block.</p>}
      <button type="button" disabled={!valid} onClick={() => save(draft)}>
        Save block
      </button>
    </fieldset>
  );
}
