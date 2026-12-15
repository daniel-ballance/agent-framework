import { HttpAgent } from "@ag-ui/client";
import { afterEach, expect, test, vi } from "vitest";
import { clearWire, readWire } from "./lib/wire";
import { runTurn } from "./lib/conversation";

afterEach(clearWire);

function agentWithEvents(events: object[]) {
  return new HttpAgent({
    url: "/ag-ui",
    fetch: async (_, init) => {
      const { threadId, runId } = JSON.parse(String(init.body));
      const stream = [
        { type: "RUN_STARTED", threadId, runId },
        ...events,
        { type: "RUN_FINISHED", threadId, runId, outcome: { type: "success" } },
      ]
        .map((event) => "data: " + JSON.stringify(event) + "\n\n")
        .join("");
      return new Response(stream, { headers: { "Content-Type": "text/event-stream" } });
    },
  });
}

function invoke(toolCallId: string, toolCallName: string) {
  return [
    { type: "TOOL_CALL_START", toolCallId, toolCallName },
    { type: "TOOL_CALL_ARGS", toolCallId, delta: JSON.stringify({ revision: 1 }) },
    { type: "TOOL_CALL_END", toolCallId },
  ];
}

test("a successful AG-UI run can contain a failed tool and out-of-order results", async () => {
  const agent = agentWithEvents([
    ...invoke("a", "filter_stack"),
    ...invoke("b", "open_page"),
    { type: "TOOL_CALL_RESULT", toolCallId: "b", messageId: "two", content: '{"revision":2}' },
    {
      type: "TOOL_CALL_RESULT",
      toolCallId: "a",
      messageId: "one",
      content: "Error calling tool 'filter_stack': Workspace changed.",
    },
  ]);
  await runTurn(agent, "show", 1, { setLines: vi.fn(), accept: vi.fn() });
  expect(readWire().entries).toMatchObject([
    { tool: "filter_stack", args: { revision: 1 }, error: "Workspace changed." },
    { tool: "open_page", revision: 2 },
  ]);
});

test("ending arguments without a tool result never records a successful write", async () => {
  const agent = agentWithEvents(invoke("a", "save_group"));
  await runTurn(agent, "show", 1, { setLines: vi.fn(), accept: vi.fn() });
  expect(readWire().entries).toMatchObject([{ tool: "save_group", error: "No result received" }]);
});

test("the browser advertises its catalog, uses negotiated UI and validates the envelope", async () => {
  const { CATALOG_ID } = await import("./catalog/gallery");
  const { request, getClient } = await import("./lib/console");
  const surface = {
    version: "1.0",
    createSurface: { surfaceId: "test", catalogId: CATALOG_ID },
  };
  const content = [{ type: "text", text: "Available without a renderer" }];
  const plain = { content, structuredContent: { kind: "inline" } };
  const responses = [
    { ...plain, _meta: { "org.a2ui/ui": { messages: [surface] } } },
    plain,
    { ...plain, _meta: { "org.a2ui/ui": { messages: [{ invalid: true }] } } },
  ];
  vi.stubGlobal("location", new URL("http://localhost:8888"));
  vi.stubGlobal("fetch", async (_url: URL, init: RequestInit) => {
    if (init.method !== "POST") return new Response(null, { status: 405 });
    const body = JSON.parse(String(init.body));
    const envelope = { jsonrpc: "2.0", id: body.id };
    if (body.method === "server/discover")
      return Response.json({ ...envelope, error: { code: -32601, message: "Method not found" } });
    if (body.method === "initialize")
      return Response.json({
        ...envelope,
        result: {
          protocolVersion: body.params.protocolVersion,
          capabilities: { tools: {} },
          serverInfo: { name: "test", version: "1" },
        },
      });
    if (body.method === "notifications/initialized") return new Response(null, { status: 202 });
    expect(body.method).toBe("tools/call");
    expect(body.params._meta.a2ui.rendererCapabilities["1.0"].supportedCatalogIds).toEqual([
      CATALOG_ID,
    ]);
    return Response.json({ jsonrpc: "2.0", id: body.id, result: responses.shift() });
  });
  try {
    const args = { block: { component: "Note" } };
    expect(await request("render_inline", args)).toMatchObject({ surface });
    expect(await request("render_inline", args)).toEqual(plain.structuredContent);
    await expect(request("render_inline", args)).rejects.toThrow(/messages/);
    expect(readWire().entries[0]?.error).toMatch(/messages/);
    expect(responses).toHaveLength(0);
    await (await getClient()).close();
  } finally {
    vi.unstubAllGlobals();
  }
});
