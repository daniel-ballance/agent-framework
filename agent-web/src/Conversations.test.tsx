// @vitest-environment jsdom
import { cleanup, render, screen, fireEvent } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { Conversations } from "./Conversations";
import { listConversations } from "./lib/history";

vi.mock("./lib/history", () => ({ listConversations: vi.fn() }));
afterEach(cleanup);

test("the directory lists purpose-driven conversations with origin and inline rename", async () => {
  const updated = "2026-12-13T10:05:00Z";
  vi.mocked(listConversations).mockResolvedValue([
    {
      id: "chat-1",
      title: "Review devices",
      updated,
      source: "ongoing",
      source_label: "Ongoing",
      origin_location: "Alert Triage",
    },
    { id: "chat-2", title: "Linux audit", updated, source: null },
  ]);
  const openConversation = vi.fn();
  const startConversation = vi.fn(async () => {});
  const renameConversation = vi.fn(async () => true);
  render(
    <Conversations
      activeThreadId="chat-2"
      openConversation={openConversation}
      startConversation={startConversation}
      renameConversation={renameConversation}
      busy={false}
    />,
  );
  expect(await screen.findByText("Branched from Ongoing · Alert Triage")).toBeTruthy();
  expect(screen.queryByRole("button", { name: /Console/ })).toBeNull();
  const active = screen.getByRole("button", { name: /^Linux audit/ });
  expect(active.getAttribute("aria-current")).toBe("true");
  fireEvent.click(screen.getByRole("button", { name: /^Review devices/ }));
  expect(openConversation).toHaveBeenCalledWith(expect.objectContaining({ id: "chat-1" }));

  // Inline rename updates the row title.
  fireEvent.click(screen.getByRole("button", { name: "Rename Review devices" }));
  const input = screen.getByLabelText("Rename conversation") as HTMLInputElement;
  fireEvent.change(input, { target: { value: "London outage review" } });
  fireEvent.submit(input.form!);
  expect(renameConversation).toHaveBeenCalledWith("chat-1", "London outage review");
  expect(await screen.findByText("London outage review")).toBeTruthy();

  fireEvent.click(screen.getByRole("button", { name: "New conversation" }));
  expect(startConversation).toHaveBeenCalledOnce();
});

test("an unfinished per-tab draft appears at the top of the directory even when no saved conversations exist", async () => {
  vi.mocked(listConversations).mockResolvedValue([]);
  const openConversation = vi.fn();
  render(
    <Conversations
      activeThreadId={null}
      draftEntry={{ id: "chat-draft-1", title: "Check macOS fleet", subtitle: "Draft · Unsent" }}
      openConversation={openConversation}
      startConversation={vi.fn()}
      busy={false}
    />,
  );
  const draftBtn = await screen.findByRole("button", { name: /Check macOS fleet/ });
  expect(draftBtn.textContent).toContain("Draft · Unsent");
  fireEvent.click(draftBtn);
  expect(openConversation).toHaveBeenCalledWith({
    id: "chat-draft-1",
    title: "Check macOS fleet",
  });
});
