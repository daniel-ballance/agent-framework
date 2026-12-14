// @vitest-environment jsdom
import { cleanup, render, screen, fireEvent, within } from "@testing-library/react";
import axe from "axe-core";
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
      title: "Review FastMCP tools",
      updated,
      source: "ongoing",
      source_label: "Ongoing",
      origin_location: "MCP Form Demos",
    },
    { id: "chat-2", title: "Python stack review", updated, source: null },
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
  expect(await screen.findByText("Branched from Ongoing · MCP Form Demos")).toBeTruthy();
  expect(screen.queryByRole("button", { name: /Console/ })).toBeNull();
  const active = screen.getByRole("button", { name: /^Python stack review/ });
  expect(active.getAttribute("aria-current")).toBe("true");
  fireEvent.click(screen.getByRole("button", { name: /^Review FastMCP tools/ }));
  expect(openConversation).toHaveBeenCalledWith(expect.objectContaining({ id: "chat-1" }));

  // Inline rename updates the row title.
  fireEvent.click(screen.getByRole("button", { name: "Rename Review FastMCP tools" }));
  const input = screen.getByLabelText("Rename conversation") as HTMLInputElement;
  fireEvent.change(input, { target: { value: "MCP form demo notes" } });
  fireEvent.submit(input.form!);
  expect(renameConversation).toHaveBeenCalledWith("chat-1", "MCP form demo notes");
  expect(await screen.findByText("MCP form demo notes")).toBeTruthy();

  fireEvent.click(screen.getByRole("button", { name: "New conversation" }));
  expect(startConversation).toHaveBeenCalledOnce();
});

test("an unfinished per-tab draft appears at the top of the directory even when no saved conversations exist", async () => {
  vi.mocked(listConversations).mockResolvedValue([]);
  const openConversation = vi.fn();
  render(
    <Conversations
      activeThreadId={null}
      draftEntry={{ id: "chat-draft-1", title: "Check A2UI surfaces", subtitle: "Draft · Unsent" }}
      openConversation={openConversation}
      startConversation={vi.fn()}
      busy={false}
    />,
  );
  const draftBtn = await screen.findByRole("button", { name: /Check A2UI surfaces/ });
  expect(draftBtn.textContent).toContain("Draft · Unsent");
  fireEvent.click(draftBtn);
  expect(openConversation).toHaveBeenCalledWith({
    id: "chat-draft-1",
    title: "Check A2UI surfaces",
  });
});

test("Conversations keeps actions in footers and shows the main chat title once", async () => {
  vi.mocked(listConversations).mockResolvedValue([
    { id: "chat-1", title: "Review FastMCP tools", updated: "2026-12-13T10:05:00Z", source: null },
  ]);
  const { container } = render(
    <Conversations
      activeThreadId="chat-1"
      ongoing="ongoing"
      openConversation={vi.fn()}
      startConversation={vi.fn()}
      renameConversation={vi.fn(async () => true)}
      busy={false}
    />,
  );

  await screen.findByRole("button", { name: /^Review FastMCP tools/ });
  const heading = screen.getByRole("heading", { level: 1, name: "Conversations" });
  expect(heading.querySelectorAll("button")).toHaveLength(0);
  const footer = container.querySelector("footer.panel-actions") as HTMLElement;
  expect(footer).toBeTruthy();
  expect(within(footer).getByRole("button", { name: "New conversation" })).toBeTruthy();
  expect(container.querySelector("button.primary")).toBeNull();

  // Ongoing row does not duplicate "Main chat" when no first prompt exists and another thread is active.
  const ongoingBtn = screen.getByRole("button", { name: "Main chat" });
  expect(ongoingBtn.textContent).toBe("Main chat");

  fireEvent.click(screen.getByRole("button", { name: "Rename Review FastMCP tools" }));
  expect(screen.getByRole("button", { name: "Save title" }).closest("footer")).toBeTruthy();
  expect(container.querySelector("button.primary")).toBeNull();
  const audit = await axe.run(container, { rules: { "color-contrast": { enabled: false } } });
  expect(audit.violations.map((v) => v.id)).toEqual([]);
});
