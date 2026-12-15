// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { viewSchema } from "./lib/console";
import { runTurn } from "./lib/conversation";
import { readConversation } from "./lib/history";
import { useThread } from "./useThread";

vi.mock("./lib/history", () => ({
  readConversation: vi.fn(),
}));
vi.mock("./lib/conversation", () => ({ runTurn: vi.fn() }));

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  sessionStorage.clear();
});

test("a failed turn survives reload in its own conversation and retries at the current revision", async () => {
  vi.mocked(readConversation).mockResolvedValue({
    version: "v1",
    content_version: "1:",
    contentVersion: "1:",
    title: "Example",
    messages: [],
    lines: [],
    changes: {},
    turns: [],
    branches: [],
    source: null,
    sourceLabel: null,
    originLocation: null,
    earlier: [],
    exists: true,
  });
  const view = viewSchema.parse({
    revision: 8,
    automationsVersion: 0,
    level: { number: 3, name: "Agent driven" },
    agentEnabled: true,
    starters: [],
    ongoingId: "ongoing",
    group: null,
    groups: [],
    sources: {},
    layers: [],
    home: "Stack Overview",
    builtIns: {},
    sections: [],
    locked: false,
    recent: [],
    page: 0,
    surface: null,
  });
  const accept = vi.fn(),
    refresh = vi.fn(async () => {}),
    setError = vi.fn(),
    onMissing = vi.fn();
  const useSession = (selectedThread: string | null, revision: number) =>
    useThread({ ...view, revision }, selectedThread, onMissing, accept, refresh, setError);
  const first = renderHook(() => useSession("chat-1", 8));
  await waitFor(() => expect(first.result.current.loading).toBe(false));
  vi.mocked(runTurn).mockRejectedValueOnce(new Error("Exceeded maximum output retries (1)"));
  const clear = vi.fn();
  await act(async () => {
    await first.result.current.send("Show Web", { onStart: clear });
  });
  expect(clear).toHaveBeenCalledOnce();
  expect(first.result.current.failed).toMatchObject([
    { text: "Show Web", reason: "The agent couldn’t finish its answer." },
  ]);
  first.unmount();

  const { result, rerender } = renderHook((id: string) => useSession(id, 11), {
    initialProps: "chat-2",
  });
  expect(result.current.failed).toHaveLength(0);
  rerender("chat-1");
  await waitFor(() => expect(result.current.loading).toBe(false));
  const failed = result.current.failed[0]!;
  expect(failed.text).toEqual("Show Web");
  await act(async () => {
    await result.current.retry("Show Protocols", failed.id);
  });
  expect(runTurn).toHaveBeenLastCalledWith(
    expect.anything(),
    "Show Protocols",
    11,
    expect.anything(),
    {},
  );
  expect(result.current.failed).toHaveLength(0);
  expect(refresh).toHaveBeenCalledTimes(2);
});

test("reloading mid-turn recovers an interrupted prompt without auto-resending, and clears it if the server finished", async () => {
  const view = viewSchema.parse({
    revision: 4,
    automationsVersion: 0,
    level: { number: 3, name: "Agent driven" },
    agentEnabled: true,
    starters: [],
    ongoingId: "ongoing",
    group: null,
    groups: [],
    sources: {},
    layers: [],
    home: "Stack Overview",
    builtIns: {},
    sections: [],
    locked: false,
    recent: [],
    page: 0,
    surface: null,
  });
  vi.mocked(readConversation).mockResolvedValue({
    version: "v1",
    content_version: "1:",
    contentVersion: "1:",
    title: "Ongoing",
    messages: [],
    lines: [],
    changes: {},
    turns: [],
    branches: [],
    source: null,
    sourceLabel: null,
    originLocation: null,
    earlier: [],
    exists: true,
  });
  const accept = vi.fn(),
    refresh = vi.fn(async () => {}),
    setError = vi.fn(),
    onMissing = vi.fn();

  // Start a turn that hangs indefinitely to simulate reload tearing down the client mid-turn.
  vi.mocked(runTurn).mockImplementationOnce(() => new Promise(() => {}));
  const first = renderHook(() => useThread(view, null, onMissing, accept, refresh, setError));
  await waitFor(() => expect(first.result.current.loading).toBe(false));
  act(() => {
    void first.result.current.send("Inspect FastMCP tools");
  });
  // Unmount mid-turn (simulating browser reload before catch runs).
  first.unmount();

  // Case 1: Server cancelled the turn and saved nothing -> recovery UI appears, no auto-resend.
  const second = renderHook(() => useThread(view, null, onMissing, accept, refresh, setError));
  await waitFor(() => expect(second.result.current.failed).toHaveLength(1));
  expect(second.result.current.failed[0]).toMatchObject({
    text: "Inspect FastMCP tools",
    reason: "This request was interrupted before finishing.",
  });
  expect(runTurn).toHaveBeenCalledTimes(1);
  second.unmount();

  // Case 2: Start another interrupted turn, then reload when server actually finished saving it.
  sessionStorage.clear();
  vi.mocked(runTurn).mockImplementationOnce(() => new Promise(() => {}));
  const third = renderHook(() => useThread(view, null, onMissing, accept, refresh, setError));
  await waitFor(() => expect(third.result.current.loading).toBe(false));
  act(() => {
    void third.result.current.send("Finished before reload");
  });
  third.unmount();

  vi.mocked(readConversation).mockResolvedValueOnce({
    version: "v2",
    content_version: "2:",
    contentVersion: "2:",
    title: "Ongoing",
    messages: [],
    lines: [
      { id: "u1", role: "You", text: "Finished before reload" },
      { id: "a1", role: "Agent", text: "All set." },
    ],
    changes: {},
    turns: [],
    branches: [],
    source: null,
    sourceLabel: null,
    originLocation: null,
    earlier: [],
    exists: true,
  });
  const fourth = renderHook(() => useThread(view, null, onMissing, accept, refresh, setError));
  await waitFor(() => expect(fourth.result.current.lines).toHaveLength(2));
  expect(fourth.result.current.failed).toHaveLength(0);
});
