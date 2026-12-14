/** Pure, XSS-safe structured prose parser for Note blocks. */

export type NoteInline =
  | { kind: "text"; value: string }
  | { kind: "strong"; value: string }
  | { kind: "code"; value: string };

export type NoteNode =
  | { kind: "heading"; level: 2 | 3; inlines: NoteInline[] }
  | { kind: "list"; items: NoteInline[][] }
  | { kind: "callout"; inlines: NoteInline[] }
  | { kind: "paragraph"; inlines: NoteInline[] };

const INLINE_PATTERN = /(`[^`\n]+`|\*\*[^*\n]+\*\*)/g;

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

export function parseNote(text: string): NoteNode[] {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const nodes: NoteNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const trimmed = lines[i]!.trim();
    if (!trimmed) {
      i++;
      continue;
    }
    if (trimmed.startsWith("## ")) {
      nodes.push({ kind: "heading", level: 2, inlines: parseInlines(trimmed.slice(3).trim()) });
      i++;
      continue;
    }
    if (trimmed.startsWith("### ")) {
      nodes.push({ kind: "heading", level: 3, inlines: parseInlines(trimmed.slice(4).trim()) });
      i++;
      continue;
    }
    if (trimmed.startsWith("- ")) {
      const items: NoteInline[][] = [];
      while (i < lines.length && lines[i]!.trim().startsWith("- ")) {
        items.push(parseInlines(lines[i]!.trim().slice(2).trim()));
        i++;
      }
      nodes.push({ kind: "list", items });
      continue;
    }
    if (trimmed.startsWith("> ")) {
      const parts: string[] = [];
      while (i < lines.length && lines[i]!.trim().startsWith("> ")) {
        parts.push(lines[i]!.trim().slice(2).trim());
        i++;
      }
      nodes.push({ kind: "callout", inlines: parseInlines(parts.join(" ")) });
      continue;
    }
    const parts: string[] = [];
    while (i < lines.length) {
      const line = lines[i]!.trim();
      if (
        !line ||
        line.startsWith("## ") ||
        line.startsWith("### ") ||
        line.startsWith("- ") ||
        line.startsWith("> ")
      ) {
        break;
      }
      parts.push(line);
      i++;
    }
    nodes.push({ kind: "paragraph", inlines: parseInlines(parts.join(" ")) });
  }

  return nodes;
}
