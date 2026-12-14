/**
 * The text format of Note blocks, parsed into plain data.
 *
 * A deliberately small subset of Markdown: `##` and `###` headings, `- ` lists,
 * `> ` callouts, fenced code with an optional caption after the opening fence,
 * and inline `code` and **bold**. The parser returns nodes, never HTML, so a
 * note written by a person, an import or the agent cannot inject markup.
 */

export type NoteInline =
  | { kind: "text"; value: string }
  | { kind: "strong"; value: string }
  | { kind: "code"; value: string };

export type NoteNode =
  | { kind: "heading"; level: 2 | 3; inlines: NoteInline[] }
  | { kind: "list"; items: NoteInline[][] }
  | { kind: "callout"; inlines: NoteInline[] }
  | { kind: "code"; caption: string; text: string }
  | { kind: "paragraph"; inlines: NoteInline[] };

const INLINE_PATTERN = /(`[^`\n]+`|\*\*[^*\n]+\*\*)/g;
const FENCE = "```";

function parseInlines(input: string): NoteInline[] {
  const result: NoteInline[] = [];
  let cursor = 0;
  for (const match of input.matchAll(INLINE_PATTERN)) {
    const index = match.index ?? 0;
    if (index > cursor) {
      result.push({ kind: "text", value: input.slice(cursor, index) });
    }
    const token = match[0];
    if (token.startsWith("`")) {
      result.push({ kind: "code", value: token.slice(1, -1) });
    } else {
      result.push({ kind: "strong", value: token.slice(2, -2) });
    }
    cursor = index + token.length;
  }
  if (cursor < input.length) {
    result.push({ kind: "text", value: input.slice(cursor) });
  }
  return result;
}

const startsBlock = (line: string) =>
  line.startsWith("## ") ||
  line.startsWith("### ") ||
  line.startsWith("- ") ||
  line.startsWith("> ") ||
  line.startsWith(FENCE);

export function parseNote(text: string): NoteNode[] {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const nodes: NoteNode[] = [];
  let i = 0;
  // Collect consecutive lines with the same prefix, without the prefix.
  const run = (prefix: string) => {
    const parts: string[] = [];
    while (i < lines.length && lines[i]!.trim().startsWith(prefix)) {
      parts.push(lines[i]!.trim().slice(prefix.length).trim());
      i++;
    }
    return parts;
  };

  while (i < lines.length) {
    const trimmed = lines[i]!.trim();
    if (!trimmed) {
      i++;
    } else if (trimmed.startsWith(FENCE)) {
      const body: string[] = [];
      for (i++; i < lines.length && lines[i]!.trim() !== FENCE; i++) body.push(lines[i]!);
      i++;
      nodes.push({
        kind: "code",
        caption: trimmed.slice(FENCE.length).trim(),
        text: body.join("\n"),
      });
    } else if (trimmed.startsWith("## ")) {
      nodes.push({ kind: "heading", level: 2, inlines: parseInlines(trimmed.slice(3).trim()) });
      i++;
    } else if (trimmed.startsWith("### ")) {
      nodes.push({ kind: "heading", level: 3, inlines: parseInlines(trimmed.slice(4).trim()) });
      i++;
    } else if (trimmed.startsWith("- ")) {
      nodes.push({ kind: "list", items: run("- ").map(parseInlines) });
    } else if (trimmed.startsWith("> ")) {
      nodes.push({ kind: "callout", inlines: parseInlines(run("> ").join(" ")) });
    } else {
      const parts: string[] = [];
      for (; i < lines.length; i++) {
        const line = lines[i]!.trim();
        if (!line || startsBlock(line)) break;
        parts.push(line);
      }
      nodes.push({ kind: "paragraph", inlines: parseInlines(parts.join(" ")) });
    }
  }
  return nodes;
}
