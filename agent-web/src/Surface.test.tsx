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
        "print(snapshot(Workspace(platform='Linux', revision=1), False).model_dump_json())",
      ].join("\n"),
    ],
    { encoding: "utf8" },
  );
  const [first, filtered] = wire
    .trim()
    .split("\n")
    .map((line) => viewSchema.parse(JSON.parse(line)));
  const surface = first?.surface;
  if (!surface) throw new Error("Missing inventory");
  const act = vi.fn(async () => true);
  const { rerender, container } = render(<Surface message={surface} act={act} />);
  expect(await screen.findByText("SEA-014")).toBeTruthy();
  const button = screen.getByRole("button", { name: /Linux/ });
  button.focus();
  fireEvent.click(button);
  expect(act).toHaveBeenCalledWith("filter_endpoints", { platform: "Linux" }, "stage");
  if (!filtered?.surface) throw new Error("Missing filtered inventory");
  rerender(<Surface message={filtered.surface} act={act} />);
  expect(await screen.findByText("2 results")).toBeTruthy();
  expect(screen.queryByText("SEA-014")).toBeNull();
  expect(document.activeElement).toBe(button);
  expect(screen.getByRole("table", { name: "Linux endpoints by device" })).toBeTruthy();
  const report = await axe.run(container, { rules: { "color-contrast": { enabled: false } } });
  expect(report.violations.map((v) => v.id)).toEqual([]);

  const table = screen.getByRole("table");
  const slot = table.closest(".block-slot");
  if (!slot) throw new Error("Missing endpoint block");
  const scroll = vi.fn();
  Object.assign(slot, { scrollIntoView: scroll });
  const placement = {
    surfaceId: filtered.surface.createSurface.surfaceId,
    index: 2,
    message: "Endpoint table added to Overview",
  };
  rerender(<Surface message={filtered.surface} act={act} placement={placement} />);
  expect(screen.getByText(placement.message).parentElement).toBe(slot);
  expect(document.activeElement).toBe(slot);
  expect(scroll).toHaveBeenCalledOnce();
  rerender(<Surface message={filtered.surface} act={act} />);
  expect(screen.queryByText(placement.message)).toBeNull();
  expect(document.activeElement).toBe(slot);
});
