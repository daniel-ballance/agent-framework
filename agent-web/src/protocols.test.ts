import { HttpAgent } from "@ag-ui/client";
import { afterEach, expect, test, vi } from "vitest";
import { clearWire, readWire } from "./lib/wire";
import * as consoleApi from "./lib/console";
import { readConversation } from "./lib/history";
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

test("Code Mode custom events surface nested calls as via Code Mode and omit the run_code wrapper", async () => {
  const setProgress = vi.fn();
  const agent = agentWithEvents([
    ...invoke("cm1", "run_code"),
    {
      type: "CUSTOM",
      name: "code_mode_progress",
      value: { tool: "read_console", speculative: true },
    },
    {
      type: "TOOL_CALL_RESULT",
      toolCallId: "cm1",
      messageId: "r1",
      content: '{"revision":1}',
    },
    {
      type: "CUSTOM",
      name: "code_mode_call",
      value: { tool: "read_console", args: {}, revision: 0, speculative: true },
    },
    {
      type: "CUSTOM",
      name: "code_mode_call",
      value: {
        tool: "filter_stack",
        args: { revision: 0, layer: "Web" },
        revision: 1,
        speculative: false,
      },
    },
  ]);
  await runTurn(agent, "Filter Web", 0, { setLines: vi.fn(), accept: vi.fn(), setProgress });
  expect(setProgress).toHaveBeenCalledWith("Running via Code Mode…");
  expect(setProgress).toHaveBeenCalledWith("Checking the current page… (via Code Mode)");
  // read_console counts as a poll; filter_stack surfaces via Code Mode; run_code wrapper is suppressed.
  expect(readWire().polls).toBe(1);
  expect(readWire().entries).toMatchObject([
    {
      caller: "agent",
      tool: "filter_stack",
      args: { revision: 0, layer: "Web" },
      revision: 1,
      via: "code_mode",
    },
  ]);
  expect(readWire().entries.some((entry) => entry.tool === "run_code")).toBe(false);
});

test("a failed nested Code Mode call suppresses the outer run_code error; a syntax error logs run_code", async () => {
  const nestedFail = agentWithEvents([
    ...invoke("cm-fail", "run_code"),
    {
      type: "TOOL_CALL_RESULT",
      toolCallId: "cm-fail",
      messageId: "rf",
      content: "Runtime error: Workspace changed.",
    },
    {
      type: "CUSTOM",
      name: "code_mode_call",
      value: {
        tool: "filter_stack",
        args: { revision: 0, layer: "Web" },
        error: "Workspace changed.",
      },
    },
  ]);
  await runTurn(nestedFail, "Stale filter", 0, { setLines: vi.fn(), accept: vi.fn() });
  expect(readWire().entries).toMatchObject([
    { caller: "agent", tool: "filter_stack", error: "Workspace changed.", via: "code_mode" },
  ]);
  expect(readWire().entries).toHaveLength(1);

  clearWire();
  const syntaxFail = agentWithEvents([
    ...invoke("cm2", "run_code"),
    {
      type: "TOOL_CALL_RESULT",
      toolCallId: "cm2",
      messageId: "r2",
      content: "Type error in code: Name 'missing' not defined",
    },
  ]);
  await runTurn(syntaxFail, "Broken snippet", 0, { setLines: vi.fn(), accept: vi.fn() });
  expect(readWire().entries).toMatchObject([
    {
      caller: "agent",
      tool: "run_code",
      error: expect.stringMatching(/Type error/),
      via: "code_mode",
    },
  ]);
});

test("an unanswered question survives history refresh and resumes via AG-UI state", async () => {
  const askArgs = {
    questions: [
      {
        header: "Layer",
        question: "Which layer should I filter?",
        options: [
          { label: "Web", description: "React and Vite" },
          { label: "Python", description: "FastAPI and Pydantic AI" },
        ],
        multi_select: false,
      },
    ],
  };
  let lastState: unknown = null;
  const agent = new HttpAgent({
    url: "/ag-ui",
    fetch: async (_, init) => {
      const body = JSON.parse(String(init.body));
      lastState = body.state;
      const events = body.state?.answer
        ? [
            { type: "RUN_STARTED", threadId: body.threadId, runId: body.runId },
            { type: "TEXT_MESSAGE_START", messageId: "a2", role: "assistant" },
            { type: "TEXT_MESSAGE_CONTENT", messageId: "a2", delta: "Using Web." },
            { type: "TEXT_MESSAGE_END", messageId: "a2" },
            { type: "RUN_FINISHED", threadId: body.threadId, runId: body.runId },
          ]
        : [
            { type: "RUN_STARTED", threadId: body.threadId, runId: body.runId },
            { type: "TOOL_CALL_START", toolCallId: "ask1", toolCallName: "ask_user_question" },
            { type: "TOOL_CALL_ARGS", toolCallId: "ask1", delta: JSON.stringify(askArgs) },
            { type: "TOOL_CALL_END", toolCallId: "ask1" },
            {
              type: "RUN_FINISHED",
              threadId: body.threadId,
              runId: body.runId,
              outcome: { type: "success", pendingToolCallIds: ["ask1"] },
            },
          ];
      return new Response(
        events.map((event) => "data: " + JSON.stringify(event) + "\n\n").join(""),
        { headers: { "Content-Type": "text/event-stream" } },
      );
    },
  });
  let lines: unknown[] = [];
  await runTurn(agent, "Filter it", 0, {
    setLines: (next) => {
      lines = next;
    },
    accept: vi.fn(),
  });
  expect(lines).toEqual([
    expect.objectContaining({ role: "You", text: "Filter it" }),
    expect.objectContaining({
      id: "ask1",
      role: "Question",
      questions: [expect.objectContaining({ header: "Layer", multiSelect: false })],
    }),
  ]);
  // useThread replaces the live transcript with saved history after every turn.
  const read = vi.spyOn(consoleApi, "request").mockResolvedValueOnce({
    title: "Filter",
    version: "1",
    changes: {},
    messages: agent.messages,
  });
  try {
    expect((await readConversation(agent.threadId)).lines).toEqual(lines);
  } finally {
    read.mockRestore();
  }
  await runTurn(
    agent,
    "",
    0,
    {
      setLines: (next) => {
        lines = next;
      },
      accept: vi.fn(),
    },
    {},
    undefined,
    { answer: { callId: "ask1", answers: [{ header: "Layer", selected: ["Web"] }] } },
  );
  expect(lastState).toMatchObject({
    revision: 0,
    answer: { callId: "ask1", answers: [{ header: "Layer", selected: ["Web"] }] },
  });
  expect(lines).toContainEqual(expect.objectContaining({ role: "Agent", text: "Using Web." }));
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
