// @vitest-environment jsdom
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { afterEach, test, expect, vi } from "vitest";
import axe from "axe-core";
import { StudyScreen, task } from "./Study";

afterEach(cleanup);

test("give just the task, then collect an explanation without disclosing stored outcomes", async () => {
  const act = vi.fn(async () => true);
  const { container, rerender } = render(<StudyScreen phase="ready" act={act} error="" />);
  expect(screen.getByText(task)).toBeTruthy();
  expect(screen.queryByRole("textbox")).toBeNull();
  expect(screen.getByText("Start task").closest("footer.panel-actions")).toBeTruthy();
  fireEvent.click(screen.getByText("Start task"));
  expect(act).toHaveBeenCalledWith("study_step", { step: "start", answers: undefined });
  rerender(<StudyScreen phase="feedback" act={act} error="" />);
  expect(screen.getByRole("heading")).toBe(document.activeElement);
  expect(screen.getAllByRole("textbox")).toHaveLength(5);
  // One primary action per step, in the footer of its form.
  const primary = container.querySelectorAll("button.primary");
  expect([...primary].map((b) => b.textContent)).toEqual(["Submit answers"]);
  expect(primary[0]?.closest("footer.panel-actions")?.parentElement?.localName).toBe("form");
  expect(screen.queryByText(/Jo|Unassigned/)).toBeNull();
  const audit = await axe.run(container, { rules: { "color-contrast": { enabled: false } } });
  expect(audit.violations.map((v) => v.id)).toEqual([]);
  rerender(<StudyScreen phase="done" act={act} error="" />);
  expect(screen.queryByRole("button")).toBeNull();
});
