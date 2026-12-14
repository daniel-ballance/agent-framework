import { HttpAgent } from "@ag-ui/client";
import { expect, test, vi } from "vitest";
import { runTurn } from "./conversation";

test("AG-UI renders the entire first chunk and sends the last seen revision", async () => {
  const headers = { "Content-Type": "text/event-stream" };
  const agent = new HttpAgent({
    url: "/ag-ui",
    fetch: async (_, init) => {
      const { threadId, runId, state } = JSON.parse(String(init.body));
      expect(state).toEqual({ revision: 5 });
      const messageId = "reply";
      const stream = [
        { type: "RUN_STARTED", runId, threadId },
        { type: "TEXT_MESSAGE_START", messageId, role: "assistant" },
        { type: "TEXT_MESSAGE_CONTENT", messageId, delta: "Showing Web stack." },
        { type: "TEXT_MESSAGE_END", messageId },
        { type: "RUN_FINISHED", runId, threadId },
      ]
        .map((event) => "data: " + JSON.stringify(event) + "\n\n")
        .join("");
      return new Response(stream, { headers });
    },
  });
  const handlers = { setLines: vi.fn(), accept: vi.fn() };
  await runTurn(agent, "Show Web", 5, handlers);
  expect(handlers.setLines).toHaveBeenLastCalledWith([
    expect.objectContaining({ role: "You", text: "Show Web" }),
    { id: "reply", role: "Assistant", text: "Showing Web stack." },
  ]);
});

test.each([
  [{ type: "RUN_ERROR", message: "Exceeded maximum output retries (1)" }, /output retries/],
  [null, /Incomplete agent response/],
] as const)("AG-UI rejects an unsuccessful stream ending in %j", async (ending, reason) => {
  const agent = new HttpAgent({
    url: "/ag-ui",
    fetch: async (_, init) => {
      const { threadId, runId } = JSON.parse(String(init.body));
      const stream = [{ type: "RUN_STARTED", threadId, runId }, ending]
        .filter(Boolean)
        .map((event) => "data: " + JSON.stringify(event) + "\n\n")
        .join("");
      return new Response(stream, { headers: { "Content-Type": "text/event-stream" } });
    },
  });
  await expect(
    runTurn(agent, "Show Web", 5, { accept: vi.fn(), setLines: vi.fn() }),
  ).rejects.toThrow(reason);
});
