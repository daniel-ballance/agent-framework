import { expect, test } from "vitest";
import { parseNote } from "./note";

test("parseNote parses headings, lists, callouts, and inline code/bold safely", () => {
  const input = [
    "## Why MCP for UI?",
    "",
    "Calls `filter_stack` with **zero drift**.",
    "",
    "### Trade-offs",
    "- **Overhead:** JSON-RPC over HTTP.",
    "- Keep `localStorage` chrome in React.",
    "",
    "> **Try it:** Open `MCP Form Demos`.",
  ].join("\n");

  expect(parseNote(input)).toEqual([
    { kind: "heading", level: 2, inlines: [{ kind: "text", value: "Why MCP for UI?" }] },
    {
      kind: "paragraph",
      inlines: [
        { kind: "text", value: "Calls " },
        { kind: "code", value: "filter_stack" },
        { kind: "text", value: " with " },
        { kind: "strong", value: "zero drift" },
        { kind: "text", value: "." },
      ],
    },
    { kind: "heading", level: 3, inlines: [{ kind: "text", value: "Trade-offs" }] },
    {
      kind: "list",
      items: [
        [
          { kind: "strong", value: "Overhead:" },
          { kind: "text", value: " JSON-RPC over HTTP." },
        ],
        [
          { kind: "text", value: "Keep " },
          { kind: "code", value: "localStorage" },
          { kind: "text", value: " chrome in React." },
        ],
      ],
    },
    {
      kind: "callout",
      inlines: [
        { kind: "strong", value: "Try it:" },
        { kind: "text", value: " Open " },
        { kind: "code", value: "MCP Form Demos" },
        { kind: "text", value: "." },
      ],
    },
  ]);
});

test("a fenced block keeps its lines and takes the opening line as its caption", () => {
  expect(
    parseNote("Before.\n\n```src/app.py\ndef f():\n\n    return `x`\n```\nAfter **it**."),
  ).toEqual([
    { kind: "paragraph", inlines: [{ kind: "text", value: "Before." }] },
    { kind: "code", caption: "src/app.py", text: "def f():\n\n    return `x`" },
    {
      kind: "paragraph",
      inlines: [
        { kind: "text", value: "After " },
        { kind: "strong", value: "it" },
        { kind: "text", value: "." },
      ],
    },
  ]);
});

test("an agent reply's numbered lists, star bullets, emphasis and other headings parse", () => {
  const input = [
    "# Result",
    "#### Details",
    "1. **Ready** now",
    "   and wrapped",
    "",
    "2. *Later*",
    "* a star bullet",
    "2 * 3 * 4 is not emphasis",
  ].join("\n");
  expect(parseNote(input)).toEqual([
    { kind: "heading", level: 2, inlines: [{ kind: "text", value: "Result" }] },
    { kind: "heading", level: 3, inlines: [{ kind: "text", value: "Details" }] },
    {
      kind: "list",
      start: 1,
      items: [
        [
          { kind: "strong", value: "Ready" },
          { kind: "text", value: " now and wrapped" },
        ],
      ],
    },
    // A blank line splits the list. The number it resumes at is kept.
    { kind: "list", start: 2, items: [[{ kind: "em", value: "Later" }]] },
    { kind: "list", items: [[{ kind: "text", value: "a star bullet" }]] },
    { kind: "paragraph", inlines: [{ kind: "text", value: "2 * 3 * 4 is not emphasis" }] },
  ]);
});

test("markup in the text stays text", () => {
  expect(parseNote('<img src=x onerror="alert(1)"> [a](javascript:alert(1))')).toEqual([
    {
      kind: "paragraph",
      inlines: [{ kind: "text", value: '<img src=x onerror="alert(1)"> [a](javascript:alert(1))' }],
    },
  ]);
});
