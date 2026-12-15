import { execFileSync } from "node:child_process";
import { writeFile } from "node:fs/promises";
import { format } from "oxfmt";
import { runnerImport } from "vite";

// Load the same TSX entry as the browser. Styles have no role in the schema.
const { module } = await runnerImport("./src/Surface.tsx", {
  plugins: [
    {
      name: "catalog-only",
      enforce: "pre",
      resolveId(id) {
        if (id.endsWith(".css")) return "\0styles";
      },
      load(id) {
        if (id === "\0styles") return "export {}";
        // The editor reads portable.json, which is generated *after* this
        // step. Catalog registration must be independent of the last build.
        if (id.endsWith("/src/lib/limits.ts")) return "export const limits = {};";
      },
    },
  ],
});
const { code, errors } = await format("catalog.json", JSON.stringify(module.catalog.toJson()));
if (errors.length) throw new Error(errors[0].message);
await writeFile(new URL("../src/agent_core/catalog.json", import.meta.url), code);

// The reverse direction is owned by Pydantic. Generate only after the new
// catalog is in place, since it determines the component enum.
const schema = execFileSync(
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
const portable = await format("portable.json", schema);
if (portable.errors.length) throw new Error(portable.errors[0].message);
await writeFile(new URL("./src/lib/portable.json", import.meta.url), portable.code);
