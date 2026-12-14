// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import axe from "axe-core";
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

test("WireLog places Clear in footer.panel-actions, keeps no actions in summary/about, and passes axe", async () => {
  const { container } = render(<WireLog />);
  act(() => {
    recordCall({ caller: "you", tool: "open_page", args: { title: "Stack" }, ms: 5, revision: 2 });
  });
  const footer = container.querySelector(".wire-body footer.panel-actions") as HTMLElement;
  expect(footer).toBeTruthy();
  expect(container.querySelector(".wire-about button")).toBeNull();
  const clearBtn = within(footer).getByRole("button", { name: "Clear" });
  expect(clearBtn.hasAttribute("disabled")).toBe(false);
  fireEvent.click(clearBtn);
  expect(clearBtn.hasAttribute("disabled")).toBe(true);
  const audit = await axe.run(container, { rules: { "color-contrast": { enabled: false } } });
  expect(audit.violations.map((v) => v.id)).toEqual([]);
});
