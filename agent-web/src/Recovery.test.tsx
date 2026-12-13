// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { Editor } from "./Editor";
import { viewSchema } from "./lib/console";
import { runTurn } from "./lib/conversation";
import { useThread } from "./useThread";

vi.mock("./lib/history", () => ({
  readConversation: async () => ({ version: "v1", title: "Example", lines: [], changes: {} }),
}));
vi.mock("./lib/conversation", () => ({ runTurn: vi.fn() }));

afterEach(() => {
  cleanup();
  sessionStorage.clear();
});

test("a failed turn survives reload in its own conversation and retries at the current revision", async () => {
  const view = viewSchema.parse({
    revision: 8,
    agentEnabled: true,
    threadId: "chat-1",
    group: null,
    groups: [],
    datasets: [],
    builtIns: {},
    sections: {},
    locked: false,
    recent: [],
    page: 0,
    surface: null,
  });
  const accept = vi.fn(),
    refresh = vi.fn(async () => {}),
    setError = vi.fn();
  const useSession = (threadId: string, revision: number) =>
    useThread({ ...view, threadId, revision }, accept, refresh, setError);
  const first = renderHook(() => useSession("chat-1", 8));
  await waitFor(() => expect(first.result.current.loading).toBe(false));
  vi.mocked(runTurn).mockRejectedValueOnce(new Error("Exceeded maximum output retries (1)"));
  const clear = vi.fn();
  await act(async () => {
    await first.result.current.send("Show Linux", { onStart: clear });
  });
  expect(clear).toHaveBeenCalledOnce();
  expect(first.result.current.failed).toMatchObject([
    { text: "Show Linux", reason: "The agent couldn’t finish its answer." },
  ]);
  first.unmount();

  const { result, rerender } = renderHook((id: string) => useSession(id, 11), {
    initialProps: "chat-2",
  });
  expect(result.current.failed).toHaveLength(0);
  rerender("chat-1");
  await waitFor(() => expect(result.current.loading).toBe(false));
  const failed = result.current.failed[0]!;
  expect(failed.text).toEqual("Show Linux");
  await act(async () => {
    await result.current.retry("Show Windows", failed.id);
  });
  expect(runTurn).toHaveBeenLastCalledWith(
    expect.anything(),
    "Show Windows",
    11,
    expect.anything(),
    {},
  );
  expect(result.current.failed).toHaveLength(0);
  expect(refresh).toHaveBeenCalledTimes(2);
});

test("Escape, Close and Cancel keep a draft until explicit discard", () => {
  Object.assign(HTMLDialogElement.prototype, {
    showModal(this: HTMLDialogElement) {
      this.open = true;
    },
    close(this: HTMLDialogElement) {
      this.open = false;
      this.dispatchEvent(new Event("close"));
    },
  });
  const close = vi.fn();
  render(
    <Editor
      initial={{
        title: "Fleet",
        version: 1,
        pages: [
          { title: "Overview", blocks: [{ component: "Summary", text: "", notify: "stage" }] },
        ],
      }}
      datasets={[]}
      save={vi.fn()}
      close={close}
    />,
  );
  fireEvent.change(screen.getByLabelText("Group name"), { target: { value: "Fleet review" } });
  const editor = screen.getByRole("dialog", { name: "Workbench editor" });
  expect(fireEvent(editor, new Event("cancel", { cancelable: true }))).toBe(false);
  fireEvent.click(screen.getByText("Keep editing"));
  fireEvent.click(screen.getByLabelText("Close editor"));
  fireEvent.click(screen.getByText("Keep editing"));
  expect(screen.getByDisplayValue("Fleet review")).toBeTruthy();
  fireEvent.click(screen.getByText("Cancel"));
  expect(close).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Discard changes"));
  expect(close).toHaveBeenCalledOnce();
});
