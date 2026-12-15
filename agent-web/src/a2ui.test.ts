import { execFileSync, spawnSync } from "node:child_process";
import { viewSchema } from "./lib/console";
import { CreateSurfaceMessageSchema } from "@a2ui/web_core/v1_0";
import { expect, test } from "vitest";
import { z } from "zod";
import { components, dataSchemaFor, isPrimitive } from "./catalog";
import { blockNames, GALLERY } from "./catalog/gallery";
import { catalog, createCatalog, createProcessor } from "./Surface";

function python(source: string, input = "", ...args: string[]) {
  return execFileSync(
    "uv",
    ["run", "--directory", "..", "--locked", "python", "-c", source, ...args],
    { input, encoding: "utf8", maxBuffer: 16 * 1024 * 1024 },
  );
}

test("the packaged catalog is exactly what the React renderer advertises", () => {
  const processor = createProcessor();
  const capabilities = processor.getRendererCapabilities({
    versions: ["1.0"],
    includeInlineCatalogs: true,
  });
  processor.dispose();
  const bundled = JSON.parse(
    python(
      "import json\nfrom agent_core.catalog import CATALOG\nprint(json.dumps(CATALOG.to_json()))",
    ),
  );
  expect(
    capabilities,
    "React catalog changed. Run make export-catalog and review the diff.",
  ).toEqual({
    "1.0": { supportedCatalogIds: [bundled.catalogId], inlineCatalogs: [bundled] },
  });
  expect(catalog.components.size).toBe(blockNames.length + 1);
});

test("a component added only in React reaches Python validation, schemas and projection", () => {
  // A second renderer build, never installed on disk. Even a Python list that
  // matches every production component would reject this new one.
  const name = "TestGauge";
  // It declares a mix of settings that no production block has.
  const fieldwork = { ...GALLERY.Summary, settings: ["text", "notify"] };
  const gauge = { ...components[0]!, name, metadata: { extensions: { fieldwork } } };
  const extended = createCatalog([...components, gauge]);
  const output = python(
    `import json, sys
from agent_core import catalog
catalog.CATALOG, catalog.ROOT = catalog.read_catalog(sys.stdin.read())
from agent_core.definitions import Block
from agent_core.domain.tools import INSTRUCTIONS
from agent_core.surface import preview
assert sys.argv[1] + " — " in INSTRUCTIONS and "Settings: notify, text." in INSTRUCTIONS
Block(component=sys.argv[1], text="Reading", notify="wake")
try:
    Block(component=sys.argv[1], layer="Python")
except ValueError as refused:
    assert "does not take layer" in str(refused)
else:
    raise AssertionError("An undeclared setting was accepted")
names = Block.model_json_schema()["properties"]["component"]["enum"]
print(json.dumps(names))
print(preview(Block(component=sys.argv[1]), None).model_dump_json())`,
    JSON.stringify(extended.toJson()),
    name,
  );
  const [names, card] = output.trim().split("\n");
  expect(JSON.parse(names!)).toEqual([...blockNames, name]);
  const surface = CreateSurfaceMessageSchema.parse(JSON.parse(card!).surface);
  expect(surface.createSurface.components?.[1]?.component).toBe(name);
  const processor = createProcessor(extended);
  processor.processMessages(surface);
  processor.dispose();
  // That same message must fail against the unextended renderer.
  const original = createProcessor();
  expect(() => original.processMessages(surface)).toThrow(/TestGauge/);
  original.dispose();
});

test("each resolved data binding satisfies its actual React schema", () => {
  const lines = python(
    `from agent_core.domain.pages import BUILT_INS
from agent_core.catalog import ROOT
from agent_core.definitions import Block
from agent_core.domain.sources import SOURCES
from agent_core.surface import snapshot,preview
from agent_core.workspace import Workspace
for name,group in BUILT_INS.items():
    for i in range(len(group.pages)):
        print(snapshot(Workspace(active=name,page=i),False).model_dump_json(include={"surface"}))
for component in ROOT.allowed_children:
    for dataset in SOURCES.get(component, [None]):
        print(preview(Block(component=component,dataset=dataset),None).model_dump_json(include={"surface"}))`,
  );
  const processor = createProcessor();
  const seen = new Set<string>();
  try {
    for (const line of lines.trim().split("\n")) {
      const msg = CreateSurfaceMessageSchema.parse(JSON.parse(line).surface);
      processor.processMessages(msg);
      const { surfaceId, components } = msg.createSurface;
      const live = processor.model.surfacesMap.get(surfaceId)!;
      for (const node of components ?? []) {
        if (node.id === "root") continue;
        const name = z.enum(blockNames).parse(node.component);
        seen.add(name);
        if (isPrimitive(name)) continue;
        const path = z.object({ "@path": z.string() }).parse(node.data)["@path"];
        const data = live.dataModel.get<unknown>(path);
        const schema = dataSchemaFor(name);
        if (schema) {
          schema.parse(data);
          expect(schema.safeParse({}).success, name).toBe(false);
        }
      }
    }
    expect(seen).toEqual(new Set(blockNames));
  } finally {
    processor.dispose();
  }
});

test("preview capabilities follow a renderer registered only in React", () => {
  const source = components.find((c) => c.name === "StackTable")!;
  const extended = createCatalog([...components, { ...source, name: "OtherGrid" }]);
  const actions = python(
    `import sys,json
from agent_core import catalog
catalog.CATALOG,catalog.ROOT=catalog.read_catalog(sys.stdin.read())
print(json.dumps(catalog.interactions("OtherGrid").actions))`,
    JSON.stringify(extended.toJson()),
  );
  expect(JSON.parse(actions)).toEqual(GALLERY.StackTable.actions);
});

test("snapshot aliases exactly match the public Pydantic response", () => {
  const wire = python(
    "from agent_core.surface import snapshot\nfrom agent_core.workspace import Workspace\nprint(snapshot(Workspace(),False).model_dump_json())",
  );
  const raw = JSON.parse(wire);
  const parsed = viewSchema.parse(raw);
  expect(Object.keys(parsed).sort()).toEqual(Object.keys(raw).sort());
});

test("renderer lint rejects hard-coded actions and allows catalog and form bindings", () => {
  const result = spawnSync(process.execPath, ["lint-actions.mjs", "-"], {
    input:
      'void app.act("edit", {}); void act(GALLERY.Records.actions.edit, {}); void request(form.name, {})',
    encoding: "utf8",
  });
  expect(result.status).toBe(1);
  expect(result.stderr.trim()).toMatch(
    /^src\/catalog\/-: use a catalog action or form binding for edit$/,
  );
});
