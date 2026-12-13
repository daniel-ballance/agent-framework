// @vitest-environment jsdom
import { useState } from "react";
import { cleanup, render, screen, fireEvent, waitFor } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { Conversations } from "./Conversations";
import { listConversations } from "./lib/history";

vi.mock("./lib/history", () => ({ listConversations: vi.fn() }));
afterEach(cleanup);

test("the directory defaults to ad hoc chats and resumes an archived console in the panel", async () => {
  const updated = "2026-12-13T10:05:00Z";
  vi.mocked(listConversations).mockResolvedValue([
    { id: "chat-1", mode: "Chat", title: "Review devices", updated, source: "console" },
    { id: "console", mode: "Console", title: "Original investigation", updated, source: null },
  ]);
  const act = vi.fn(async () => true);
  const showPanel = vi.fn();
  function Directory() {
    const [mode, selectMode] = useState<"Chat" | "Console">("Chat");
    return (
      <Conversations
        act={act}
        showPanel={showPanel}
        busy={false}
        mode={mode}
        selectMode={selectMode}
      />
    );
  }
  render(<Directory />);
  expect(await screen.findByText("Forked from Console")).toBeTruthy();
  expect(screen.queryByText("Original investigation")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /Review devices/ }));
  expect(act).toHaveBeenCalledWith("open_conversation", { thread_id: "chat-1" });
  expect(showPanel).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Console 1" }));
  const original = screen.getByRole("button", { name: /Original investigation/ });
  await waitFor(() => expect(original.hasAttribute("disabled")).toBe(false));
  fireEvent.click(original);
  expect(act).toHaveBeenLastCalledWith("open_conversation", { thread_id: "console" });
  await waitFor(() => expect(showPanel).toHaveBeenCalledOnce());
});
