// @vitest-environment jsdom
import { cleanup, render, screen, fireEvent } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { Conversations } from "./Conversations";
import { listConversations } from "./lib/history";

vi.mock("./lib/history", () => ({ listConversations: vi.fn() }));
afterEach(cleanup);

test("the directory lists purpose-driven conversations only without a Console tab", async () => {
  const updated = "2026-12-13T10:05:00Z";
  vi.mocked(listConversations).mockResolvedValue([
    { id: "chat-1", title: "Review devices", updated, source: "ongoing" },
    { id: "chat-2", title: "Linux audit", updated, source: null },
  ]);
  const openConversation = vi.fn();
  const startConversation = vi.fn(async () => {});
  render(
    <Conversations
      activeThreadId="chat-2"
      openConversation={openConversation}
      startConversation={startConversation}
      busy={false}
    />,
  );
  expect(await screen.findByText("Forked from Ongoing")).toBeTruthy();
  expect(screen.queryByRole("button", { name: /Console/ })).toBeNull();
  const active = screen.getByRole("button", { name: /Linux audit/ });
  expect(active.getAttribute("aria-current")).toBe("true");
  fireEvent.click(screen.getByRole("button", { name: /Review devices/ }));
  expect(openConversation).toHaveBeenCalledWith(expect.objectContaining({ id: "chat-1" }));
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
    title: "New conversation",
  });
});
