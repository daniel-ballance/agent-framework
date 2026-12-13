import { groupSchema, type Group } from "./console";

export function exportGroup(group: Group) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(group, null, 2)], { type: "application/json" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = group.title + ".json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function importGroup(file: File): Promise<Group> {
  if (file.size > 256 * 1024) throw new Error("File exceeds 256 KB.");
  const parsed = groupSchema.safeParse(JSON.parse(await file.text()));
  if (!parsed.success) throw new Error("Expected a version 1 workbench export.");
  return parsed.data;
}
