// @vitest-environment jsdom
import { act, cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { clearWire, recordCall } from "./lib/wire";
import { WireLog } from "./WireLog";

afterEach(() => {
  cleanup();
  clearWire();
});

test("a click and an agent action are logged as the same kind of call; polls are only counted", () => {
  render(<WireLog />);
  expect(screen.getByText(/Each action appears here/)).toBeTruthy();
  act(() => {
    recordCall({ caller: "you", tool: "read_console", args: {}, ms: 3 });
    recordCall({
      caller: "you",
      tool: "filter_stack",
      args: { revision: 4, layer: "Web" },
      ms: 12,
      revision: 5,
    });
    recordCall({ caller: "agent", tool: "filter_stack", args: { revision: 5, layer: "Python" } });
    recordCall({ caller: "you", tool: "open_page", args: { revision: 1 }, ms: 8, error: "Stale" });
  });
  expect(screen.getByText("3 calls · 1 polls")).toBeTruthy();
  const rows = within(screen.getByRole("list", { name: "Recent tool calls" })).getAllByRole(
    "listitem",
  );
  expect(rows.map((row) => row.textContent?.replace(/^[\d:.\s]*([AP]M)?/i, ""))).toEqual([
    "youopen_page{}refused: Stale",
    'agentfilter_stack{"layer":"Python"}local call',
    'youfilter_stack{"layer":"Web"}revision 5 · 12 ms',
  ]);
});
