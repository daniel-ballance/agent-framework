import { createComponentImplementation } from "@a2ui/react";
import { parseNote, type NoteInline } from "../lib/note";
import { blockProps } from "./shared";

function inline(parts: NoteInline[]) {
  return parts.map((part, i) => {
    if (part.kind === "code") return <code key={i}>{part.value}</code>;
    if (part.kind === "strong") return <strong key={i}>{part.value}</strong>;
    return part.value;
  });
}

/** Prose. The text is parsed into nodes (lib/note.ts) and never set as HTML. */
export const note = createComponentImplementation(
  { name: "Note", schema: blockProps },
  ({ props }) => {
    if (!props.text.trim()) {
      return <section className="card note empty-note">Empty note</section>;
    }
    return (
      <section className="card note">
        {parseNote(props.text).map((node, i) => {
          switch (node.kind) {
            case "heading":
              return node.level === 2 ? (
                <h2 key={i}>{inline(node.inlines)}</h2>
              ) : (
                <h3 key={i}>{inline(node.inlines)}</h3>
              );
            case "list":
              return (
                <ul key={i}>
                  {node.items.map((item, j) => (
                    <li key={j}>{inline(item)}</li>
                  ))}
                </ul>
              );
            case "callout":
              return (
                <div key={i} className="note-callout">
                  {inline(node.inlines)}
                </div>
              );
            case "code":
              return (
                <figure key={i} className="note-code">
                  {node.caption && <figcaption>{node.caption}</figcaption>}
                  <pre tabIndex={0}>
                    <code>{node.text}</code>
                  </pre>
                </figure>
              );
            default:
              return <p key={i}>{inline(node.inlines)}</p>;
          }
        })}
      </section>
    );
  },
);
