// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { call, type View, type Group } from "./lib/console";
import { pageUrl } from "./lib/routes";
import { useWorkspace } from "./useWorkspace";

vi.mock("./lib/console", async (load) => ({
  ...(await load<typeof import("./lib/console")>()),
  call: vi.fn(),
}));
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  history.replaceState(null, "", "/");
});

const fleet = "R&D / 東 + #1";
function page(revision: number, title: string | null, index = 0, ongoingId = "ongoing"): View {
  const definition = (title: string): Group["pages"][number] => ({
    title,
    blocks: [{ component: "Summary", text: "", notify: "stage" }],
  });
  const pages = ["Overview", "Devices"];
  return {
    revision,
    automationsVersion: 0,
    groups: ["Cases", fleet],
    group: title
      ? { title, version: 1, pages: [definition("Overview"), definition("Devices")] }
      : null,
    home: "Stack Overview",
    builtIns: { Cases: pages },
    destinations: { [fleet]: pages },
    sections: [],
    sources: {},
    layers: [],
    page: index,
    locked: title === "Cases",
    level: { number: 0, name: "Human driven" },
    agentEnabled: false,
    starters: [],
    ongoingId,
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
    layer: "Web",
    filters: { "1": "Protocols" },
    selected: "React 19",
  };
  mcp
    .mockResolvedValueOnce(page(1, fleet, 1))
    .mockResolvedValueOnce({ ...page(2, fleet, 1), pageContext: context });
  await act(async () => {
    await result.current.change("open_page", { title: fleet, page: 1 });
  });
  await act(async () => {
    await result.current.change("filter_stack", { layer: "Web" });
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

test("conversations directory URL restores cleanly and new_topic does not add history stops", async () => {
  history.replaceState(null, "", "?conversations");
  const mcp = vi.mocked(call);
  mcp.mockResolvedValueOnce(page(1, "Cases")).mockResolvedValueOnce(page(2, null));
  const { result } = renderHook(useWorkspace);
  await waitFor(() => expect(result.current.view?.group).toBeNull());
  expect(mcp).toHaveBeenLastCalledWith("open_page", { revision: 1, title: null, page: 0 });
  expect(location.search).toBe("?conversations");
  const before = history.length;
  mcp.mockResolvedValueOnce(page(3, null, 0, "ongoing-2"));
  await act(async () => {
    await result.current.change("new_topic", {});
  });
  expect(result.current.view?.ongoingId).toBe("ongoing-2");
  expect(history.length).toBe(before);
});

test("a missing page falls back to the shared page without a write", async () => {
  history.replaceState(null, "", pageUrl("Removed", 1));
  vi.mocked(call).mockResolvedValue(page(4, "Cases"));
  const { result } = renderHook(useWorkspace);
  await waitFor(() => expect(result.current.error).toMatch(/no longer available/));
  expect(location.search).toBe(pageUrl("Cases"));
  expect(vi.mocked(call).mock.calls.every((args) => args.length === 0)).toBe(true);
});

test("same revision reads refresh external data and a lost save reply uses the receipt", async () => {
  const initial = page(10, "Cases");
  function data(status: string): View {
    return {
      ...initial,
      surface: {
        version: "1.0",
        createSurface: {
          surfaceId: "page-1",
          catalogId: "urn:agent-core:console:v1",
          components: [],
          dataModel: { status },
        },
      },
    };
  }
  const mcp = vi.mocked(call);
  mcp.mockResolvedValueOnce(data("Open"));
  const { result } = renderHook(useWorkspace);
  await waitFor(() => expect(result.current.view?.revision).toBe(10));
  mcp.mockResolvedValueOnce(data("Resolved"));
  await act(async () => {
    await result.current.refresh();
  });
  expect(result.current.view?.surface?.createSurface.dataModel).toEqual({ status: "Resolved" });
  const proposal = {
    record: "INC001",
    version: 1,
    title: "Payroll export failed",
    operation: "30aeefd9-a375-4420-9b8e-c820dba48a80",
    field: "owner" as const,
    before: "Unassigned",
    after: "Jo",
  };
  mcp.mockRejectedValueOnce(new Error("interrupted")).mockResolvedValueOnce({
    ...initial,
    revision: 11,
    desk: {
      rows: [],
      receipts: {
        [proposal.operation]: {
          proposal,
          result: "applied",
          at: new Date().toISOString(),
          version: 2,
          revision: 11,
        },
      },
    },
  });
  await act(async () => {
    await result.current.change("decide_incident", { proposal, confirm: true });
  });
  expect(result.current.recovered).toBe(proposal.operation);
  expect(result.current.error).toBe("");
  expect(mcp.mock.calls.filter(([name]) => name === "decide_incident")).toHaveLength(1);
});
