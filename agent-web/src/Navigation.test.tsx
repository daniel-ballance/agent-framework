// @vitest-environment jsdom
import { createRef } from "react";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { Navigation } from "./Navigation";
import type { View } from "./lib/console";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function setup(mobile = false) {
  vi.stubGlobal("matchMedia", () => ({
    matches: mobile,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  const view: View = {
    revision: 1,
    groups: ["Inventory", "Fleet"],
    datasets: [],
    ongoingId: "ongoing",
    sections: { "Endpoint Management": ["Inventory"] },
    builtIns: { Inventory: ["Overview", "Endpoints"] },
    destinations: { Fleet: ["Overview", "Summary"] },
    group: {
      title: "Fleet",
      version: 1,
      pages: [{ title: "Overview", blocks: [{ component: "Summary", notify: "stage", text: "" }] }],
    },
    archived: ["Old bench"],
    locked: false,
    agentEnabled: false,
    recent: [],
    page: 0,
    surface: null,
  };
  const open = vi.fn();
  const removeArchived = vi.fn();
  const drawer = createRef<HTMLDialogElement>();
  render(
    <Navigation
      restore={vi.fn()}
      removeArchived={removeArchived}
      {...{ view, open, drawer }}
      create={vi.fn()}
      importFile={vi.fn()}
    />,
  );
  if (mobile) drawer.current?.setAttribute("open", "");
  return {
    open,
    removeArchived,
    drawer,
    rail: screen.getByRole("navigation"),
    workbenches: screen.getByRole("button", { name: "Workbenches" }),
  };
}

test("hover and crossing into a submenu are local, leaving collapses both levels", () => {
  vi.useFakeTimers();
  const { rail, open, workbenches } = setup();
  expect(rail.dataset.expanded).toBe("false");
  fireEvent.pointerOver(workbenches, { pointerType: "mouse" });
  expect(rail.dataset.expanded).toBe("true");
  act(() => vi.advanceTimersByTime(160));
  const pages = within(screen.getByRole("region", { name: "Fleet" }));
  expect(pages.getByText("Overview").getAttribute("aria-current")).toBe("page");
  fireEvent.click(workbenches);
  expect(workbenches.getAttribute("aria-expanded")).toBe("true");
  fireEvent.pointerOver(screen.getByRole("button", { name: "Endpoint Management" }), {
    pointerType: "mouse",
  });
  fireEvent.pointerOver(pages.getByText("Summary"), { pointerType: "mouse" });
  act(() => vi.advanceTimersByTime(160));
  expect(workbenches.getAttribute("aria-expanded")).toBe("true");
  fireEvent.pointerOut(rail, { pointerType: "mouse", relatedTarget: document.body });
  expect(rail.dataset.expanded).toBe("false");
  expect(screen.queryByRole("link", { name: "Summary" })).toBeNull();
  expect(open).not.toHaveBeenCalled();
});

test("keyboard dismissal restores the trigger and selection opens the correct group and page", () => {
  const { workbenches, open } = setup();
  fireEvent.click(workbenches);
  act(() => screen.getByRole("link", { name: "Summary" }).focus());
  fireEvent.keyDown(document, { key: "Escape" });
  expect(document.activeElement).toBe(workbenches);
  expect(workbenches.getAttribute("aria-expanded")).toBe("false");
  fireEvent.click(screen.getByRole("button", { name: "Endpoint Management" }));
  fireEvent.click(screen.getByRole("link", { name: "Endpoints" }));
  expect(open).toHaveBeenCalledExactlyOnceWith("Inventory", 1);
});

test("archived workbenches expose restore and permanent delete controls", () => {
  const { workbenches, removeArchived } = setup();
  fireEvent.click(workbenches);
  fireEvent.click(screen.getByText("Archived (1)"));
  fireEvent.click(screen.getByRole("button", { name: "Delete Old bench permanently" }));
  expect(removeArchived).toHaveBeenCalledExactlyOnceWith("Old bench");
});

test("the narrow drawer uses tap disclosures and closes after selecting a saved page", () => {
  const { drawer, open, workbenches } = setup(true);
  const close = vi.fn();
  if (!drawer.current) throw new Error("Missing drawer");
  drawer.current.close = close;
  fireEvent.click(workbenches);
  fireEvent.click(screen.getByRole("link", { name: "Summary" }));
  expect(open).toHaveBeenCalledExactlyOnceWith("Fleet", 1);
  expect(close).toHaveBeenCalledOnce();
});
