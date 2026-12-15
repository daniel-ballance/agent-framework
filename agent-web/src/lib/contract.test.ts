import { expect, expectTypeOf, test } from "vitest";
import { snapshot } from "../../../src/agent_core/contract.json";
import { editsInPlace, viewSchema, groupSchema, type Action } from "./console";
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
