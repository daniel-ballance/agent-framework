// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { call, type View, type Group } from "./lib/console";
import { pageUrl } from "./lib/routes";
import { useWorkspace } from "./useWorkspace";

vi.mock("./lib/console", () => ({ call: vi.fn() }));
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  history.replaceState(null, "", "/");
});

const fleet = "R&D / 東 + #1";
function page(
  revision: number,
  title: string | null,
  index = 0,
  thread = title ? "console" : null,
): View {
  const definition = (title: string): Group["pages"][number] => ({
    title,
    blocks: [{ component: "Summary", text: "", notify: "stage" }],
  });
  const pages = ["Overview", "Devices"];
  return {
    revision,
    groups: ["Cases", fleet],
    group: title
      ? { title, version: 1, pages: [definition("Overview"), definition("Devices")] }
      : null,
    builtIns: { Cases: pages },
    destinations: { [fleet]: pages },
    sections: {},
    datasets: [],
    page: index,
    locked: title === "Cases",
    agentEnabled: false,
    threadId: thread,
    recent: [],
    surface: null,
  };
}

test("Back and Forward navigate via MCP with fresh revisions, without replaying changes", async () => {
  const mcp = vi.mocked(call);
  mcp.mockResolvedValueOnce(page(0, "Cases"));
  const { result } = renderHook(useWorkspace);
  await waitFor(() => expect(result.current.view?.revision).toBe(0));
  const start = history.length;
  expect(location.search).toBe(pageUrl("Cases"));
  const context = {
    layout: "test",
    platform: "Linux",
    filters: { "1": "Windows" },
    selected: "LON-006",
  };
  mcp
    .mockResolvedValueOnce(page(1, fleet, 1))
    .mockResolvedValueOnce({ ...page(2, fleet, 1), pageContext: context });
  await act(async () => {
    await result.current.change("open_page", { title: fleet, page: 1 });
  });
  await act(async () => {
    await result.current.change("filter_endpoints", { platform: "Linux" });
  });
  expect(history.length).toBe(start + 1);
  expect(new URLSearchParams(location.search).get("group")).toBe(fleet);
  expect(location.search.endsWith("page=2")).toBe(true);
  mcp.mockResolvedValueOnce(page(3, fleet, 1)).mockResolvedValueOnce(page(4, "Cases"));
  history.back();
  await waitFor(() => expect(result.current.view?.revision).toBe(4));
  expect(mcp).toHaveBeenLastCalledWith("open_page", { revision: 3, title: "Cases", page: 0 });
  mcp.mockResolvedValueOnce(page(4, "Cases")).mockResolvedValueOnce(page(5, fleet, 1));
  history.forward();
  await waitFor(() => expect(result.current.view?.revision).toBe(5));
  expect(mcp).toHaveBeenLastCalledWith("open_page", {
    revision: 4,
    title: fleet,
    page: 1,
    context,
  });
  act(() => result.current.accept(page(6, "Cases", 1)));
  expect(location.search).toBe(pageUrl("Cases", 1));
  expect(history.length).toBe(start + 1);
});

test("deep links restore a chat, and traversal restores the directory tab", async () => {
  history.replaceState(null, "", "?chat=chat-123");
  const mcp = vi.mocked(call);
  mcp.mockResolvedValueOnce(page(1, "Cases")).mockResolvedValueOnce(page(2, null, 0, "chat-123"));
  const { result } = renderHook(useWorkspace);
  await waitFor(() => expect(result.current.view?.threadId).toBe("chat-123"));
  expect(mcp).toHaveBeenLastCalledWith("open_conversation", { revision: 1, thread_id: "chat-123" });
  mcp.mockResolvedValue(page(3, null));
  await act(async () => {
    await result.current.change("open_page", { title: null, page: 0 });
  });
  act(() => result.current.selectMode("Console"));
  expect(location.search).toBe("?conversations=console");
  history.back();
  await waitFor(() => expect(result.current.mode).toBe("Chat"));
  history.forward();
  await waitFor(() => expect(result.current.mode).toBe("Console"));
  expect(mcp.mock.calls.filter(([name]) => name)).toHaveLength(2);
});

test("a missing page falls back to the shared page without a write", async () => {
  history.replaceState(null, "", pageUrl("Removed", 1));
  vi.mocked(call).mockResolvedValue(page(4, "Cases"));
  const { result } = renderHook(useWorkspace);
  await waitFor(() => expect(result.current.error).toMatch(/no longer available/));
  expect(location.search).toBe(pageUrl("Cases"));
  expect(vi.mocked(call).mock.calls.every((args) => args.length === 0)).toBe(true);
});
