import { execFileSync } from "node:child_process";
import { expect, test } from "vitest";
import { groupFile, importGroup } from "./lib/files";
import { groupSchema } from "./lib/console";
import { owners, priorities, querySchema, statuses } from "./lib/incidents";
import { limits } from "./lib/limits";
import schema from "./lib/portable.json";

test("the browser consumes the packaged Pydantic workbench schema", () => {
  const generated = execFileSync(
    "uv",
    [
      "run",
      "--directory",
      "..",
      "--locked",
      "python",
      "-c",
      "import json; from agent_core.definitions import Group; print(json.dumps(Group.model_json_schema()))",
    ],
    { encoding: "utf8" },
  );
  expect(schema, "Refresh both exports with make export-catalog").toEqual(JSON.parse(generated));
});

test("a maximum-sized, fully escaped layout survives export and import", async () => {
  const block = { component: "Note", text: "\u0001".repeat(limits.note) };
  const group = groupSchema.parse({
    title: "Maximum",
    pages: Array.from({ length: limits.pages }, (_, i) => ({
      title: String(i),
      blocks: Array(limits.blocks).fill(block),
    })),
  });
  const file = groupFile(group);
  expect(file.size).toBeGreaterThan(256 * 1024);
  expect(await importGroup(file, {})).toEqual(group);
  await expect(
    importGroup(new File([new Uint8Array(4 * 1024 * 1024 + 1)], "too-large"), {}),
  ).rejects.toThrow("4 MiB");
});

test("Pydantic defaults, Unicode limits and invalid portable settings agree across languages", async () => {
  const blocks = [
    { component: "Note" },
    { component: "Note", text: "🌱".repeat(limits.note) },
    { component: "Note", text: "x".repeat(limits.note + 1) },
    { component: "Note", layer: "invented" },
    { component: "Note", query: {} },
    { component: "Records" },
    { component: "Records", dataset: "MCP Form Demos" },
    { component: "Flow", dataset: "MCP Form Demos" },
    { component: "Unknown" },
    { component: "Divider", text: "ignored" },
    {
      component: "Card",
      children: [{ component: "Row", children: [{ component: "TextField", text: "Project" }] }],
    },
    { component: "Text", children: [{ component: "Icon" }] },
    { component: "Row", children: [{ component: "Access" }] },
    { component: "Row", children: [{ component: "Button", action: "delete" }] },
    {
      component: "Row",
      children: [
        { component: "Text", text: "x".repeat(limits.note) },
        { component: "Text", text: "overflow" },
      ],
    },
    { component: "Incidents", query: { sort: "unknown" } },
    { component: "Layers", url: "elsewhere" },
  ];
  const docs: unknown[] = blocks.map((block) => ({
    title: " Example ",
    pages: [{ title: "One", blocks: [block] }],
  }));
  docs.push(
    { title: " ", pages: [{ title: "One" }] },
    { title: "Example", pages: [{ title: "One" }] },
    { title: "Example", pages: Array(limits.pages + 1).fill({ title: "One" }) },
    {
      title: "Example",
      pages: [{ title: "One", blocks: Array(limits.blocks + 1).fill(blocks[0]) }],
    },
  );
  const python = execFileSync(
    "uv",
    [
      "run",
      "--directory",
      "..",
      "--locked",
      "python",
      "-c",
      `import json,sys
from agent_core.definitions import Group
from agent_core.domain.sources import SOURCES
print(json.dumps({k:list(v) for k,v in SOURCES.items()}))
for doc in json.load(sys.stdin):
    try: print(Group.model_validate(doc).model_dump_json(exclude_none=True))
    except ValueError: print("null")`,
    ],
    { input: JSON.stringify(docs), encoding: "utf8" },
  );
  const [sources, ...expected] = python
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  for (const [i, doc] of docs.entries()) {
    const file = new File([JSON.stringify(doc)], "file.json");
    const actual = await importGroup(file, sources).catch(() => null);
    expect(actual, "document " + i).toEqual(expected[i]);
  }
});

test("incident filter controls match Pydantic choices and defaults", () => {
  const fields = schema.$defs.Query.properties;
  for (const [name, choices] of Object.entries({
    owner: owners,
    priority: priorities,
    status: statuses,
  })) {
    const field = fields[name as "owner" | "priority" | "status"];
    expect(field.anyOf.find((option) => option.enum)?.enum).toEqual(choices);
  }
  expect(fields.sort.enum).toEqual(querySchema.shape.sort.removeDefault().options);
  expect(querySchema.parse({})).toEqual(
    Object.fromEntries(Object.entries(fields).map(([key, field]) => [key, field.default])),
  );
});
