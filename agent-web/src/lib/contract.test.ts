import { expect, expectTypeOf, test } from "vitest";
import { snapshot } from "../../../src/agent_core/contract.json";
import { viewSchema, groupSchema, type Action } from "./console";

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
