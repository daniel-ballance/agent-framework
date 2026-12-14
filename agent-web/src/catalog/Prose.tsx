import { parseNote, type NoteInline } from "../lib/note";

function inline(parts: NoteInline[]) {
  return parts.map((part, i) => {
    if (part.kind === "code") return <code key={i}>{part.value}</code>;
    if (part.kind === "strong") return <strong key={i}>{part.value}</strong>;
    if (part.kind === "em") return <em key={i}>{part.value}</em>;
    return part.value;
  });
}

/**
 * Markdown as elements. The text is parsed into nodes (lib/note.ts) and never
 * set as HTML. A Note block and an agent reply both render through here; the
 * reply passes `compact`, which swaps the page headings for smaller ones.
 */
export function Prose({ text, compact = false }: { text: string; compact?: boolean }) {
  const [Major, Minor] = compact ? (["h4", "h5"] as const) : (["h2", "h3"] as const);
  return parseNote(text).map((node, i) => {
    switch (node.kind) {
      case "heading": {
        const Heading = node.level === 2 ? Major : Minor;
        return <Heading key={i}>{inline(node.inlines)}</Heading>;
      }
      case "list": {
        const rows = node.items.map((item, j) => <li key={j}>{inline(item)}</li>);
        return node.start === undefined ? (
          <ul key={i}>{rows}</ul>
        ) : (
          <ol key={i} start={node.start}>
            {rows}
          </ol>
        );
      }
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
  });
}
