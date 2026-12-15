// @vitest-environment jsdom
import { execFileSync, spawnSync } from "node:child_process";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { previewSchema } from "../lib/console";
import { pageState, SharedState, sharedLimits } from "../lib/shared";
import { Surface } from "../Surface";
import { Place, Shared, useBusy, useLoaded, useShared } from "./state";

afterEach(cleanup);

function python(source: string, input = "") {
  return execFileSync("uv", ["run", "--directory", "..", "--locked", "python", "-c", source], {
    input,
    encoding: "utf8",
  });
}

function lint(source: string) {
  const result = spawnSync(process.execPath, ["lint-state.mjs", "-"], {
    input: source,
    encoding: "utf8",
  });
  return result.stderr.trim().split("\n").filter(Boolean);
}

test("renderer lint rejects every place a value could hide from the agent", () => {
  const hidden = {
    'import { useState } from "react";': "useState hides state",
    'import { useReducer } from "react";': "useReducer hides state",
    'import React from "react";': "import React hooks by name",
    'import { create } from "zustand";': "package zustand is not approved",
    "let cache = 1;": "module-level let holds state",
    "const held = useRef(0);": "useRef may only hold a DOM node",
    "node.current = 1;": "assigning to a ref hides state",
    'localStorage.setItem("a", "b");': "localStorage hides state",
    "class Block extends Base {}": "class components hold state",
    'export { useState } from "react";': "re-exports cannot be checked",
    'import { useMode } from "../Modes";': "useMode from ../Modes is not approved",
    'import * as shell from "../LabContext";':
      "the whole module from ../LabContext is not approved",
    'const held = await import("react");': "dynamic import cannot be checked",
    'const view = <input name="q" />;': "<input> keeps what a person entered in the DOM",
    'const view = <select {...control} name="q" />;': "<select> keeps what a person entered",
    "const view = <div contentEditable />;": "contentEditable keeps what a person typed",
    'const [a, setA] = useShared(block, "draft", 0);': "name the block and the state",
  };
  for (const [source, reason] of Object.entries(hidden)) {
    const issues = lint(source);
    expect(issues, source).toHaveLength(1);
    expect(issues[0], source).toContain("src/catalog/-:1: " + reason);
  }
  expect(
    lint(`import { useEffect, useRef } from "react";
import { useBusy, useLoaded, useShared } from "./state";
import { Experience } from "../Modes";
export function Block() {
  const dialog = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useShared("Records", "draft", "");
  const [busy] = useBusy();
  return <input name="q" disabled={busy} value={draft} onChange={(e) => setDraft(e.target.value)} />;
}`),
  ).toEqual([]);
});

test("the renderers in this repository pass, and the gallery matches what they hold", () => {
  const result = spawnSync(process.execPath, ["lint-state.mjs"], { encoding: "utf8" });
  expect(result.stderr).toBe("");
  expect(result.status).toBe(0);
});

function Draft() {
  const [draft, setDraft] = useShared("Records", "draft", "");
  const [receipt] = useShared("Records", "receipt", null as string | null);
  return (
    <label>
      Note {receipt}
      <input value={draft} onChange={(e) => setDraft(e.target.value)} />
    </label>
  );
}

test("a shared value is collected with its block, place and name until it unmounts", () => {
  const held = new SharedState();
  const { unmount } = render(
    <Shared value={held}>
      <Place value={2}>
        <Draft />
      </Place>
    </Shared>,
  );
  // An empty draft and a null receipt say nothing.
  expect(held.entries()).toEqual([]);
  fireEvent.change(screen.getByLabelText("Note"), { target: { value: "Call Jo" } });
  expect(held.entries()).toEqual([
    { block: "Records", index: 2, name: "draft", value: '"Call Jo"' },
  ]);
  fireEvent.change(screen.getByLabelText("Note"), { target: { value: "x".repeat(2000) } });
  expect(held.entries()[0]?.value).toBe('{"tooLarge":2002}');
  unmount();
  expect(held.entries()).toEqual([]);
});

test("the server accepts exactly what the browser collects, within the same bounds", () => {
  const held = new SharedState();
  for (let i = 0; i < sharedLimits.entries + 3; i++)
    held.set("id" + i, { block: "Records", index: i, name: "draft", value: "é".repeat(i + 1) });
  held.set("large", { block: "Records", index: null, name: "receipt", value: "x".repeat(5000) });
  const sent = held.entries();
  expect(sent).toHaveLength(sharedLimits.entries);
  const bounds = JSON.parse(
    python(
      [
        "import json, sys",
        "from agent_core.agent import Cursor, Shared",
        "state = Cursor.model_validate({'shared': json.load(sys.stdin)})",
        "fields = Cursor.model_json_schema()",
        "print(json.dumps({'entries': fields['properties']['shared']['maxItems'],",
        "  'value': fields['$defs']['Shared']['properties']['value']['maxLength'],",
        "  'accepted': len(state.shared)}))",
      ].join("\n"),
      JSON.stringify(sent),
    ),
  );
  expect(bounds).toEqual({ ...sharedLimits, accepted: sent.length });
});

test("a real block reports what it holds, and a chat card reports no place", () => {
  const wire = python(
    [
      "from agent_core.definitions import Block",
      "from agent_core.surface import preview",
      "from agent_core.workspace import Workspace",
      "print(preview(Block(component='Experiments'), None, Workspace()).model_dump_json())",
    ].join("\n"),
  );
  const { surface } = previewSchema.parse(JSON.parse(wire));
  const { rerender } = render(<Surface message={surface} act={async () => true} />);
  const owner = { block: "Experiments", index: 0, name: "owner", value: '"Jo"' };
  expect(pageState.entries()).toContainEqual(owner);
  fireEvent.click(screen.getByRole("button", { name: /Memory/ }));
  expect(pageState.entries()).toContainEqual({ ...owner, name: "lesson", value: "3" });
  rerender(<Surface message={surface} act={async () => true} card />);
  expect(pageState.entries()).toContainEqual({ ...owner, index: null });
});

function Loader({ id, fail }: { id: string | null; fail?: boolean }) {
  const [busy, run] = useBusy();
  const loaded = useLoaded(id, async () => {
    if (fail) throw new Error("offline");
    return "row " + id;
  });
  return (
    <button disabled={busy} onClick={() => void run(async () => undefined)}>
      {loaded.busy ? "loading" : loaded.failed ? "failed" : (loaded.value ?? "nothing")}
    </button>
  );
}

test("loaded values come only from the loader and keep the last value while reloading", async () => {
  const { rerender } = render(<Loader id={null} />);
  expect(screen.getByRole("button").textContent).toBe("nothing");
  rerender(<Loader id="a" />);
  expect(screen.getByRole("button").textContent).toBe("loading");
  expect(await screen.findByText("row a")).toBeTruthy();
  rerender(<Loader id="b" fail />);
  expect(await screen.findByText("failed")).toBeTruthy();
  await act(async () => fireEvent.click(screen.getByRole("button")));
  expect(screen.getByRole("button")).toHaveProperty("disabled", false);
});
