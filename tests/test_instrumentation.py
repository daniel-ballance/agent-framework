"""Generate real Logfire/OpenTelemetry spans without a collector or model account."""

import asyncio
import json
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import logfire
import pytest
from opentelemetry.sdk.trace.export import SimpleSpanProcessor
from opentelemetry.sdk.trace.export.in_memory_span_exporter import InMemorySpanExporter
from opentelemetry.trace import StatusCode
from pydantic_ai import Agent
from pydantic_ai.exceptions import UsageLimitExceeded
from pydantic_ai.messages import ModelMessage, ModelResponse, TextPart, ToolCallPart
from pydantic_ai.models import check_allow_model_requests
from pydantic_ai.models.function import AgentInfo, FunctionModel
from pydantic_ai.ui import StateDeps
from pydantic_ai.usage import UsageLimits

from agent_core.agent import Cursor, create_agent
from agent_core.tools import create_server
from agent_core.workspace import CURRENT_ACTOR, Store


def scripted(messages: list[ModelMessage], info: AgentInfo) -> ModelResponse:
    assert "filter_stack" in {tool.name for tool in info.function_tools}
    if len(messages) == 1:
        return ModelResponse(
            parts=[ToolCallPart("filter_stack", {"revision": 0, "layer": "Web"})]
        )
    return ModelResponse(parts=[TextPart("private-completion-canary")])


def instrument(local: logfire.Logfire, agent: Agent[Any, str]) -> None:
    local.instrument_pydantic_ai(
        agent,
        include_content=False,
        include_binary_content=False,
        include_model_request_parameters=False,
    )


type Trace = tuple[logfire.Logfire, InMemorySpanExporter]


@pytest.fixture
def trace(monkeypatch: pytest.MonkeyPatch) -> Iterator[Trace]:
    # OTLP exporter settings are independent of send_to_logfire. A developer's
    # collector, credentials or sampling configuration must not affect this test.
    for signal in ("TRACES", "LOGS", "METRICS"):
        monkeypatch.setenv(f"OTEL_{signal}_EXPORTER", "none")
    monkeypatch.setenv("OTEL_TRACES_SAMPLER", "always_on")
    exporter = InMemorySpanExporter()
    local = logfire.configure(
        local=True,
        send_to_logfire=False,
        console=False,
        metrics=False,
        distributed_tracing=False,
        additional_span_processors=[SimpleSpanProcessor(exporter)],
    )
    try:
        yield local, exporter
    finally:
        local.shutdown()


def test_local_otel_trace(trace: Trace, tmp_path: Path) -> None:
    local, exporter = trace
    store = Store(tmp_path / "db")
    agent = create_agent(create_server(store, True), FunctionModel(scripted))
    instrument(local, agent)
    result = asyncio.run(
        agent.run(
            "private-prompt-canary",
            deps=StateDeps(Cursor(revision=0)),
            usage_limits=UsageLimits(request_limit=2),
        )
    )
    local.force_flush()
    spans = exporter.get_finished_spans()
    operations: dict[str, list[Any]] = {}
    for span in spans:
        attributes = span.attributes or {}
        operation = attributes.get("gen_ai.operation.name")
        if isinstance(operation, str):
            operations.setdefault(operation, []).append(span)
        assert "private-prompt-canary" not in span.to_json()
        assert "private-completion-canary" not in span.to_json()
        assert not {
            "gen_ai.tool.call.arguments",
            "gen_ai.tool.call.result",
        }.intersection(attributes)
        # The SDK retains message roles, part types and correlation IDs.
        for field in (
            "gen_ai.input.messages",
            "gen_ai.output.messages",
            "pydantic_ai.all_messages",
        ):
            for message in json.loads(str(attributes.get(field, "[]"))):
                for part in message["parts"]:
                    assert set(part) <= {"type", "name", "id"}
    (root,) = operations["invoke_agent"]
    (tool,) = operations["execute_tool"]
    assert len(operations["chat"]) == result.usage.requests == 2
    assert result.usage.tool_calls == 1 and store.read().layer == "Web"
    assert tool.attributes["gen_ai.tool.name"] == "filter_stack"
    assert (
        root.attributes["gen_ai.aggregated_usage.input_tokens"]
        == result.usage.input_tokens
    )
    for child in [*operations["chat"], tool]:
        assert child.context.trace_id == root.context.trace_id
        assert child.parent.span_id == root.context.span_id


def test_request_budget_stops_a_second_model_request(
    trace: Trace, tmp_path: Path
) -> None:
    with pytest.raises(RuntimeError, match="not allowed"):
        check_allow_model_requests()
    store = Store(tmp_path / "db")
    agent = create_agent(create_server(store, True), FunctionModel(scripted))
    local, exporter = trace
    instrument(local, agent)
    with pytest.raises(UsageLimitExceeded):
        asyncio.run(
            agent.run(
                "Filter",
                deps=StateDeps(Cursor(revision=0)),
                usage_limits=UsageLimits(request_limit=1),
            )
        )
    assert store.read().revision == 1
    assert store.read().recent[-1].actor == "agent"
    assert CURRENT_ACTOR.get() == "person"
    local.force_flush()
    spans = exporter.get_finished_spans()
    (failed,) = [
        s
        for s in spans
        if (s.attributes or {}).get("gen_ai.operation.name") == "invoke_agent"
    ]
    assert failed.status.status_code == StatusCode.ERROR
    assert (
        sum((s.attributes or {}).get("gen_ai.operation.name") == "chat" for s in spans)
        == 1
    )
