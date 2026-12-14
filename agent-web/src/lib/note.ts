/**
 * The text format of Note blocks and agent replies, parsed into plain data.
 *
 * A deliberately small subset of Markdown: headings, `- ` and `1. ` lists,
 * `> ` callouts, fenced code with an optional caption after the opening fence,
 * and inline `code`, **bold** and *emphasis*. There are no links or images.
 * The parser returns nodes, never HTML, so text written by a person, an import
 * or the agent cannot inject markup.
 */

export type NoteInline =
  | { kind: "text"; value: string }
  | { kind: "strong"; value: string }
  | { kind: "em"; value: string }
  | { kind: "code"; value: string };

export type NoteNode =
  | { kind: "heading"; level: 2 | 3; inlines: NoteInline[] }
  // `start` is set on a numbered list, so one split by a blank line keeps counting.
  | { kind: "list"; items: NoteInline[][]; start?: number }
  | { kind: "callout"; inlines: NoteInline[] }
  | { kind: "code"; caption: string; text: string }
  | { kind: "paragraph"; inlines: NoteInline[] };

// Emphasis needs a letter or digit just inside each star, so `2 * 3 * 4` stays text.
const INLINE_PATTERN = /(`[^`\n]+`|\*\*[^*\n]+\*\*|\*[^*\s](?:[^*\n]*[^*\s])?\*)/g;
const FENCE = "```";
const HEADING = /^(#{1,6}) +(.*)$/;
const BULLET = /^[-*] +/;
const NUMBER = /^(\d{1,9})[.)] +/;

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
    } else if (token.startsWith("**")) {
      result.push({ kind: "strong", value: token.slice(2, -2) });
    } else {
      result.push({ kind: "em", value: token.slice(1, -1) });
    }
    cursor = index + token.length;
  }
  if (cursor < input.length) {
    result.push({ kind: "text", value: input.slice(cursor) });
  }
  return result;
}

const startsBlock = (line: string) =>
  HEADING.test(line) ||
  BULLET.test(line) ||
  NUMBER.test(line) ||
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
  // Collect list items. An indented line that starts nothing new continues its item.
  const items = (marker: RegExp) => {
    const parts: string[] = [];
    while (i < lines.length && marker.test(lines[i]!.trim())) {
      let item = lines[i]!.trim().replace(marker, "").trim();
      for (i++; i < lines.length; i++) {
        const next = lines[i]!;
        if (!/^\s+\S/.test(next) || startsBlock(next.trim())) break;
        item += " " + next.trim();
      }
      parts.push(item);
    }
    return parts.map(parseInlines);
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
    } else if (HEADING.test(trimmed)) {
      // `#` and `##` are the larger heading, anything deeper the smaller one.
      const [, marks, title] = HEADING.exec(trimmed)!;
      nodes.push({
        kind: "heading",
        level: marks!.length > 2 ? 3 : 2,
        inlines: parseInlines(title!.trim()),
      });
      i++;
    } else if (BULLET.test(trimmed)) {
      nodes.push({ kind: "list", items: items(BULLET) });
    } else if (NUMBER.test(trimmed)) {
      const start = Number(NUMBER.exec(trimmed)![1]);
      nodes.push({ kind: "list", items: items(NUMBER), start });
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
