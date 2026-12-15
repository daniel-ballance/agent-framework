// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import axe from "axe-core";
import { afterEach, expect, test, vi } from "vitest";
import { AskUserCard } from "./AskUserCard";
import type { AskUserQuestion } from "./lib/conversation";

afterEach(cleanup);

const QUESTIONS: AskUserQuestion[] = [
  {
    header: "Layer",
    question: "Which layer should I focus on?",
    options: [
      { label: "Web", description: "React 19 and Vite" },
      { label: "Python", description: "FastAPI and Pydantic AI" },
    ],
    multiSelect: false,
  },
  {
    header: "Checks",
    question: "Which checks should run?",
    options: [
      { label: "Unit", description: "Fast isolated tests" },
      { label: "Protocols", description: "Schema and wire checks" },
    ],
    multiSelect: true,
  },
];

test("AskUserCard validates empty submission, submits single/multi/custom answers, supports Skip, and passes axe", async () => {
  const onSubmit = vi.fn(async () => {});
  const { container } = render(
    <AskUserCard callId="ask-1" questions={QUESTIONS} onSubmit={onSubmit} />,
  );

  // Submitting before choosing anything surfaces a role="alert" validation message.
  fireEvent.click(screen.getByRole("button", { name: "Send answer" }));
  expect(screen.getByRole("alert").textContent).toContain("Layer");
  expect(onSubmit).not.toHaveBeenCalled();

  // Select radio option + two checkboxes.
  fireEvent.click(screen.getByLabelText(/Web/));
  fireEvent.click(screen.getByLabelText(/Unit/));
  fireEvent.click(screen.getByLabelText(/Protocols/));
  fireEvent.click(screen.getByRole("button", { name: "Send answer" }));
  expect(onSubmit).toHaveBeenCalledWith({
    callId: "ask-1",
    answers: [
      { header: "Layer", selected: ["Web"] },
      { header: "Checks", selected: ["Unit", "Protocols"] },
    ],
  });

  // Entering a custom answer clears the radio selection and submits customAnswer.
  const otherInputs = screen.getAllByLabelText("Other answer (optional)");
  fireEvent.change(otherInputs[0]!, { target: { value: "All layers" } });
  fireEvent.click(screen.getByRole("button", { name: "Send answer" }));
  expect(onSubmit).toHaveBeenLastCalledWith({
    callId: "ask-1",
    answers: [
      { header: "Layer", selected: [], customAnswer: "All layers" },
      { header: "Checks", selected: ["Unit", "Protocols"] },
    ],
  });

  // Skip resolves with cancelled: true.
  fireEvent.click(screen.getByRole("button", { name: "Skip" }));
  expect(onSubmit).toHaveBeenLastCalledWith({
    callId: "ask-1",
    answers: [],
    cancelled: true,
  });

  const audit = await axe.run(container, { rules: { "color-contrast": { enabled: false } } });
  expect(audit.violations.map((v) => v.id)).toEqual([]);
});
