import { fromJsonSchema } from "@modelcontextprotocol/client";
import { GALLERY } from "../catalog/gallery";
import schema from "./portable.json";
import { groupSchema, type Group } from "./console";

// Includes room for JSON escaping (up to six bytes per scalar) and formatting.
// The round-trip test exercises the full layout with maximally escaped text.
const maxBytes = 4 * 1024 * 1024;
const portable = fromJsonSchema(schema);

export function groupFile(group: Group) {
  const file = new File([JSON.stringify(group, null, 2)], group.title + ".json", {
    type: "application/json",
  });
  if (file.size > maxBytes) throw new Error("Workbench exceeds the file size limit.");
  return file;
}

export function exportGroup(group: Group) {
  const file = groupFile(group);
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = file.name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function importGroup(file: File, sources: Record<string, string[]>): Promise<Group> {
  if (file.size > maxBytes) throw new Error("File exceeds 4 MiB.");
  const parsed = groupSchema.safeParse(JSON.parse(await file.text()));
  if (!parsed.success) throw new Error("Expected a version 1 workbench export.");
  const checked = await portable["~standard"].validate(parsed.data);
  if (checked.issues) throw new Error(checked.issues[0]?.message ?? "Invalid workbench");
  for (const page of parsed.data.pages) {
    for (const block of page.blocks) {
      const names = sources[block.component];
      if (names ? !names.includes(block.dataset ?? "") : block.dataset != null)
        throw new Error("Invalid dataset for " + block.component);
      if (block.query != null && !("queueFilter" in GALLERY[block.component]))
        throw new Error("This block does not accept a queue filter");
    }
  }
  return parsed.data;
}
