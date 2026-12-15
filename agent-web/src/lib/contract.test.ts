import { expect, expectTypeOf, test } from "vitest";
import { snapshot } from "../../../src/agent_core/contract.json";
import { drawsCard, editsInPlace, viewSchema, groupSchema, type Action } from "./console";
import { transcript } from "./conversation";
import {
  blockNames,
  blockSettings,
  firstSetting,
  needsSetup,
  primitiveNames,
} from "../catalog/gallery";
import { expectedReceipt } from "./incidents";

test("the browser covers each snapshot field and rejects unknown catalog items", () => {
  expect(Object.keys(viewSchema.shape).sort()).toEqual(Object.keys(snapshot).sort());
  const result = groupSchema.safeParse({
    version: 1,
    title: "Untrusted",
    pages: [{ title: "One", blocks: [{ component: "Unknown", notify: "stage", text: "" }] }],
  });
  expect(result.success).toBe(false);
});

test("only workspace writes and discovered forms are actions", () => {
  type Name = Parameters<Action>[0];
  expectTypeOf<"request_access_change">().toExtend<Name>();
  expectTypeOf<"read_console">().not.toExtend<Name>();
  expectTypeOf<"save_gorup">().not.toExtend<Name>();
  expectTypeOf<string>().not.toExtend<Name>();
});

test("history and recovery rules come from the tool, not a list in the shell", () => {
  // The server marks these in tool metadata. See in_place in protocols.py.
  expect(editsInPlace("archive_group", {})).toBe(true);
  expect(editsInPlace("save_group", { replace: "Old name" })).toBe(true);
  expect(editsInPlace("save_group", { replace: null })).toBe(false);
  expect(editsInPlace("open_page", { title: "Cases" })).toBe(false);
  // A form discovered after this build was made moves on like any other write.
  expect(editsInPlace("update_something_new", { replace: "x" })).toBe(false);
  expect(expectedReceipt("undo_incident", { operation: "a" })).toEqual({
    operation: "a",
    result: "undone",
  });
  expect(expectedReceipt("decide_incident", { proposal: { operation: "b" } })).toEqual({
    operation: "b",
    result: "cancelled",
  });
  expect(expectedReceipt("open_page", {})).toBeUndefined();
});

test("a chat card is chosen by the tool's tag and the shape of its result", () => {
  expect(drawsCard("render_inline")).toBe(true);
  expect(drawsCard("read_console")).toBe(false);
  const call = (name: string) => ({
    role: "assistant",
    id: "a-" + name,
    toolCalls: [{ id: name, function: { name } }],
  });
  const result = (toolCallId: string, content: object) => ({
    role: "tool",
    id: "r-" + toolCallId,
    toolCallId,
    content: JSON.stringify(content),
  });
  const query = { priority: null, owner: null, status: null, search: "", sort: "priority" };
  const lines = transcript(
    [
      call("read_console"),
      result("read_console", { revision: 3 }),
      // Any card tool may answer with a surface. A broken one is reported, not dropped.
      call("find_incidents"),
      result("find_incidents", { kind: "inline", surface: {} }),
      call("inspect_incident"),
      result("inspect_incident", { kind: "results", rows: [], query, at: "now" }),
    ],
    new Map(),
  );
  expect(lines).toEqual([
    { id: "find_incidents", role: "Agent", text: "This result couldn’t be displayed." },
    { id: "inspect_incident", role: "Agent", text: "", card: expect.anything() },
  ]);
});

test("the editor reads each block's settings from its gallery entry", () => {
  expect(blockSettings("StackTable")).toEqual(["layer", "notify"]);
  expect(blockSettings("Incidents")).toEqual([]);
  expect(blockNames.filter(needsSetup)).toEqual([
    "Records",
    "Note",
    ...primitiveNames.filter((name) => blockSettings(name).length),
  ]);
  expect(firstSetting("Row", false)).toBe("primitive");
  expect(firstSetting("Note", false)).toBe("note");
  expect(firstSetting("Records", true)).toBe("dataset");
  expect(firstSetting("Summary", false)).toBe("layer");
  // With nothing to edit, focus stays on the Settings button.
  expect(firstSetting("Access", false)).toBe("settings");
});
