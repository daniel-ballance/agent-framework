// @vitest-environment jsdom
import { execFileSync } from "node:child_process";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import axe from "axe-core";
import { Surface } from "./Surface";
import { viewSchema } from "./lib/console";

afterEach(cleanup);

test("the React catalog renders Python's surface and routes a staged filter", async () => {
  const wire = execFileSync(
    "uv",
    [
      "run",
      "--directory",
      "..",
      "--locked",
      "python",
      "-c",
      [
        "from agent_core.surface import snapshot",
        "from agent_core.workbench import Workspace",
        "print(snapshot(Workspace(), False).model_dump_json())",
        "print(snapshot(Workspace(layer='Web', revision=1), False).model_dump_json())",
      ].join("\n"),
    ],
    { encoding: "utf8" },
  );
  const [first, filtered] = wire
    .trim()
    .split("\n")
    .map((line) => viewSchema.parse(JSON.parse(line)));
  const surface = first?.surface;
  if (!surface) throw new Error("Missing stack overview");
  const act = vi.fn(async () => true);
  const { rerender, container } = render(<Surface message={surface} act={act} />);
  expect(await screen.findByText("FastMCP")).toBeTruthy();
  expect(screen.getByRole("heading", { level: 2, name: "What Fieldwork is testing" })).toBeTruthy();
  const button = screen.getByRole("button", { name: /^Web\s*3$/ });
  button.focus();
  fireEvent.click(button);
  expect(act).toHaveBeenCalledWith("filter_stack", { layer: "Web" }, "stage");
  if (!filtered?.surface) throw new Error("Missing filtered stack");
  rerender(<Surface message={filtered.surface} act={act} />);
  expect(await screen.findByText("3 results")).toBeTruthy();
  expect(screen.queryByText("FastMCP")).toBeNull();
  expect(document.activeElement).toBe(button);
  expect(screen.getByRole("table", { name: "Web stack technologies" })).toBeTruthy();
  const report = await axe.run(container, { rules: { "color-contrast": { enabled: false } } });
  expect(report.violations.map((v) => v.id)).toEqual([]);

  const table = screen.getByRole("table");
  const slot = table.closest(".block-slot");
  if (!slot) throw new Error("Missing technology catalog block");
  const scroll = vi.fn();
  Object.assign(slot, { scrollIntoView: scroll });
  const placement = {
    surfaceId: filtered.surface.createSurface.surfaceId,
    index: 3,
    message: "Technology catalog added to Overview",
  };
  rerender(<Surface message={filtered.surface} act={act} placement={placement} />);
  expect(screen.getByText(placement.message).parentElement).toBe(slot);
  expect(document.activeElement).toBe(slot);
  expect(scroll).toHaveBeenCalledOnce();
  rerender(<Surface message={filtered.surface} act={act} />);
  expect(screen.queryByText(placement.message)).toBeNull();
  expect(document.activeElement).toBe(slot);
});
