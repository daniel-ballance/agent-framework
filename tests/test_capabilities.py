"""Focused regression tests for Fieldwork's Pydantic AI + Harness capability stack."""

from __future__ import annotations

import asyncio
import json
from collections.abc import AsyncIterator
from pathlib import Path
from typing import Any

import pytest
from opentelemetry import trace as otel_trace
from opentelemetry.sdk.trace import TracerProvider
from opentelemetry.sdk.trace.export import SimpleSpanProcessor
from opentelemetry.sdk.trace.export.in_memory_span_exporter import InMemorySpanExporter
from pydantic_ai.capabilities import (
    Caching,
    CombinedCapability,
    Instrumentation,
    NativeCompaction,
    Thinking,
)
from pydantic_ai.exceptions import (
    ModelRateLimitError,
    ModelUnavailableError,
    UsageLimitExceeded,
)
from pydantic_ai.messages import ModelMessage, ToolReturnPart
from pydantic_ai.models.function import AgentInfo, DeltaToolCall, FunctionModel
from pydantic_ai.ui import StateDeps
from pydantic_ai.usage import UsageLimits
from pydantic_ai_harness.code_mode import (
    SpeculativeCallClaimedEvent,
    SpeculativeCallLaunchedEvent,
)
from pydantic_ai_harness.compaction import TieredCompaction
from pydantic_ai_harness.conversation_store import SqliteConversationStore
from pydantic_ai_harness.wrap_up_at_limits import wrapped_up_by

from agent_core.agent import (
    Cursor,
    create_agent,
    latest_turn_context,
    latest_turn_data,
)
from agent_core.capabilities import (
    AgentOptions,
    CodeModeCallEvent,
    CodeModeProgressEvent,
)
from agent_core.levels import OBSERVE
from agent_core.settings import Settings
from agent_core.tools import create_server
from agent_core.workspace import Store


def test_code_mode_option_a_split_and_speculative_execution(tmp_path: Path) -> None:
    store = Store(tmp_path / "spec.db")
    server = create_server(store, True)
    seen_direct: set[str] = set()
    launched_signal = asyncio.Event()

    async def model_fn(
        messages: list[ModelMessage], info: AgentInfo
    ) -> AsyncIterator[str | dict[int, DeltaToolCall]]:
        seen_direct.update(tool.name for tool in info.function_tools)
        if len(messages) == 1:
            # First chunk completes a read-only call (`readOnlyHint=True`) so Code Mode
            # speculatively launches it while the snippet is still streaming.
            yield {
                0: DeltaToolCall(
                    name="run_code",
                    json_args='{"code": "snap = await read_console()\\n',
                )
            }
            await asyncio.wait_for(launched_signal.wait(), timeout=2.0)
            yield {
                0: DeltaToolCall(
                    json_args=(
                        'res = await filter_stack(revision=0, layer=\\"Web\\")\\nres"}'
                    )
                )
            }
        else:
            yield "Filtered to Web."

    async def exercise() -> list[Any]:
        agent = create_agent(
            server, FunctionModel(stream_function=model_fn), store=store
        )
        events: list[Any] = []
        async with agent.run_stream_events(
            "Filter to Web", deps=StateDeps(Cursor(revision=0))
        ) as stream:
            async for event in stream:
                events.append(event)
                if isinstance(event, SpeculativeCallLaunchedEvent):
                    launched_signal.set()
        return events

    events = asyncio.run(exercise())
    # Option A split: CARD tools and ask_user_question stay native; regular MCP tools
    # live behind run_code.
    assert {"run_code", "render_inline", "ask_user_question", "search_tools"} <= (
        seen_direct
    )
    assert "read_console" not in seen_direct
    assert "filter_stack" not in seen_direct

    launched = [e for e in events if isinstance(e, SpeculativeCallLaunchedEvent)]
    claimed = [e for e in events if isinstance(e, SpeculativeCallClaimedEvent)]
    progress = [e for e in events if isinstance(e, CodeModeProgressEvent)]
    nested = [e for e in events if isinstance(e, CodeModeCallEvent)]

    assert [e.wrapped_tool_name for e in launched] == ["read_console"]
    assert [e.wrapped_tool_name for e in claimed] == ["read_console"]
    assert [e.tool for e in progress] == ["read_console"]
    assert progress[0].speculative is True
    assert [(e.tool, e.speculative, e.revision, e.error) for e in nested] == [
        ("read_console", True, 0, None),
        ("filter_stack", False, 1, None),
    ]
    assert store.read().layer == "Web"


def test_thinking_and_caching_capabilities_configured(tmp_path: Path) -> None:
    store = Store(tmp_path / "think.db")
    server = create_server(store, True)

    default_agent = create_agent(server, "openai:gpt-5")
    assert isinstance(default_agent.root_capability, CombinedCapability)
    caps = default_agent.root_capability.capabilities
    assert any(isinstance(c, Thinking) and c.effort is True for c in caps)
    assert any(isinstance(c, Caching) for c in caps)
    assert any(isinstance(c, NativeCompaction) for c in caps)
    assert any(isinstance(c, TieredCompaction) for c in caps)

    observer_opts = AgentOptions.from_settings(
        Settings(database=store.path), model="openai:gpt-5", observer=True
    )
    assert observer_opts.thinking == "low"

    explicit_opts = AgentOptions.from_settings(
        Settings(database=store.path, thinking="high"),
        model="openai-codex:gpt-6.1-terra",
    )
    assert explicit_opts.thinking == "high"

    disabled_agent = create_agent(
        server, "openai:gpt-5", options=AgentOptions(thinking=False)
    )
    assert isinstance(disabled_agent.root_capability, CombinedCapability)
    assert any(
        isinstance(c, Thinking) and c.effort is False
        for c in disabled_agent.root_capability.capabilities
    )


def test_turn_context_append_only_and_turn_data_authority_none(tmp_path: Path) -> None:
    store = Store(tmp_path / "turns.db")
    server = create_server(store, True)
    history = SqliteConversationStore(database=store.path)
    seen: list[tuple[str, str, str]] = []

    async def model_fn(
        messages: list[ModelMessage], info: AgentInfo
    ) -> AsyncIterator[str]:
        seen.append(
            (
                str(info.instructions),
                latest_turn_context(messages, info.instructions),
                latest_turn_data(messages),
            )
        )
        yield "Acknowledged."

    async def exercise() -> None:
        agent = create_agent(
            server,
            FunctionModel(stream_function=model_fn),
            store=store,
            history=history,
        )
        first = await agent.run(
            "Turn one",
            deps=StateDeps(Cursor(revision=0)),
            conversation_id="ongoing",
        )
        await history.save(first)
        store.transact(0, lambda ws: ws.navigate("Web Platform", 0))
        prev = await history.load("ongoing")
        second = await agent.run(
            "Turn two",
            deps=StateDeps(Cursor(revision=1)),
            conversation=prev,
        )
        await history.save(second)

    asyncio.run(exercise())
    assert len(seen) == 2
    inst1, ctx1, data1 = seen[0]
    inst2, ctx2, data2 = seen[1]
    # Static operator instructions stay identical on Turn 2 to preserve prompt caches.
    assert inst1 == inst2
    assert "revision 0" in ctx1 and "revision 1" in ctx2
    # Untrusted activity stays in authority="none" TurnData, never instructions.
    assert "Opened Web Platform" not in inst2
    assert "Opened Web Platform" in data2
    assert "Opened Web Platform" not in data1


def test_wrap_up_at_limits_sets_tool_choice_none_on_final_request(
    tmp_path: Path,
) -> None:
    store = Store(tmp_path / "wrap.db")
    server = create_server(store, True)
    seen_choices: list[Any] = []

    async def model_fn(
        messages: list[ModelMessage], info: AgentInfo
    ) -> AsyncIterator[str | dict[int, DeltaToolCall]]:
        seen_choices.append((info.model_settings or {}).get("tool_choice"))
        if len(messages) == 1:
            yield {
                0: DeltaToolCall(
                    name="run_code",
                    json_args=json.dumps({"code": "await read_console()"}),
                )
            }
        else:
            yield "Wrapped up cleanly."

    agent = create_agent(server, FunctionModel(stream_function=model_fn), store=store)
    result = asyncio.run(
        agent.run(
            "Inspect",
            deps=StateDeps(Cursor(revision=0)),
            usage_limits=UsageLimits(request_limit=2),
        )
    )
    assert result.output == "Wrapped up cleanly."
    assert seen_choices == [None, "none"]
    assert wrapped_up_by(result.all_messages()) == "request_limit"


def test_detect_loops_intervenes_on_repeated_identical_tool_calls(
    tmp_path: Path,
) -> None:
    store = Store(tmp_path / "loop.db")
    server = create_server(store, True)
    nudged = False

    async def looping_model(
        messages: list[ModelMessage], info: AgentInfo
    ) -> AsyncIterator[str | dict[int, DeltaToolCall]]:
        nonlocal nudged
        del info
        rendered = "\n".join(str(part) for msg in messages for part in msg.parts)
        if "loop" in rendered.lower() or "repeating" in rendered.lower():
            nudged = True
            yield "Stopping repeated calls."
            return
        yield {
            0: DeltaToolCall(
                name="run_code",
                json_args=json.dumps({"code": "await read_console()"}),
            )
        }

    agent = create_agent(
        server, FunctionModel(stream_function=looping_model), store=store
    )
    result = asyncio.run(
        agent.run(
            "Check console",
            deps=StateDeps(Cursor(revision=0)),
            usage_limits=UsageLimits(request_limit=8),
        )
    )
    assert nudged is True
    assert result.output == "Stopping repeated calls."


def test_retry_on_model_errors_recovers_from_transient_error(tmp_path: Path) -> None:
    store = Store(tmp_path / "retry.db")
    server = create_server(store, True)
    attempts = 0

    async def flaky(
        messages: list[ModelMessage], info: AgentInfo
    ) -> AsyncIterator[str]:
        nonlocal attempts
        del messages, info
        attempts += 1
        if attempts == 1:
            raise ModelRateLimitError("flaky", "rate limited", retry_after=0.0)
        yield "Recovered after retry."

    agent = create_agent(server, FunctionModel(stream_function=flaky), store=store)
    result = asyncio.run(agent.run("Hello", deps=StateDeps(Cursor(revision=0))))
    assert attempts == 2
    assert result.output == "Recovered after retry."


def test_model_fallback_switches_to_secondary_model(tmp_path: Path) -> None:
    store = Store(tmp_path / "fallback.db")
    server = create_server(store, True)

    async def primary(
        messages: list[ModelMessage], info: AgentInfo
    ) -> AsyncIterator[str]:
        del info
        # Retry-after above RetryOnModelErrors.max_delay hands off straight to fallback.
        if messages:
            raise ModelUnavailableError(
                "primary", "service unavailable", retry_after=120.0
            )
        yield ""

    async def secondary(
        messages: list[ModelMessage], info: AgentInfo
    ) -> AsyncIterator[str]:
        del messages, info
        yield "Answered by fallback model."

    agent = create_agent(
        server,
        FunctionModel(stream_function=primary),
        store=store,
        options=AgentOptions(
            fallback_models=(FunctionModel(stream_function=secondary),)
        ),
    )
    result = asyncio.run(agent.run("Hello", deps=StateDeps(Cursor(revision=0))))
    assert result.output == "Answered by fallback model."


def test_tool_output_limits_truncates_non_card_and_preserves_card_tools(
    tmp_path: Path,
) -> None:
    store = Store(tmp_path / "limits.db")
    server = create_server(store, True)

    @server.tool(tags={OBSERVE}, annotations={"readOnlyHint": True})
    def verbose_dump() -> str:
        """Return a large plain-text dump."""
        return "X" * 2000

    observed_returns: dict[str, str] = {}

    async def model_fn(
        messages: list[ModelMessage], info: AgentInfo
    ) -> AsyncIterator[str | dict[int, DeltaToolCall]]:
        del info
        for message in messages:
            for part in message.parts:
                if isinstance(part, ToolReturnPart):
                    observed_returns[part.tool_name] = str(part.content)
        step = sum(m.kind == "response" for m in messages)
        if step == 0:
            yield {
                0: DeltaToolCall(
                    name="run_code",
                    json_args=json.dumps({"code": "await verbose_dump()"}),
                )
            }
        elif step == 1:
            yield {
                0: DeltaToolCall(
                    name="render_inline",
                    json_args=json.dumps(
                        {"block": {"component": "StackTable", "layer": "Web"}}
                    ),
                )
            }
        else:
            yield "Done."

    agent = create_agent(
        server,
        FunctionModel(stream_function=model_fn),
        store=store,
        options=AgentOptions(tool_output_max_chars=250),
    )
    result = asyncio.run(agent.run("Compare", deps=StateDeps(Cursor(revision=0))))
    assert result.output == "Done."
    assert len(observed_returns["run_code"]) < 600
    assert "X" * 500 not in observed_returns["run_code"]
    # CARD tool (`render_inline`) returns full A2UI surface payload untouched.
    assert len(observed_returns["render_inline"]) > 500
    assert "createSurface" in observed_returns["render_inline"]


def test_tool_budgets_remaining_budget_and_tool_timeout(tmp_path: Path) -> None:
    store = Store(tmp_path / "budget.db")
    server = create_server(store, True)

    @server.tool(tags={OBSERVE}, annotations={"readOnlyHint": True})
    async def slow_tool() -> str:
        """Block indefinitely until the configured tool timeout cancels it."""
        await asyncio.Event().wait()
        return "never"

    seen_budget = False
    timeout_error = ""

    async def timeout_model(
        messages: list[ModelMessage], info: AgentInfo
    ) -> AsyncIterator[str | dict[int, DeltaToolCall]]:
        nonlocal seen_budget, timeout_error
        del info
        for msg in messages:
            for part in msg.parts:
                if "Budget remaining:" in str(part):
                    seen_budget = True
                if isinstance(part, ToolReturnPart):
                    timeout_error = str(part.content)
        if not any(m.kind == "response" for m in messages):
            yield {
                0: DeltaToolCall(
                    name="run_code",
                    json_args=json.dumps({"code": "await slow_tool()"}),
                )
            }
        else:
            yield "Handled timeout."

    agent = create_agent(
        server,
        FunctionModel(stream_function=timeout_model),
        store=store,
        options=AgentOptions(tool_timeout=0.05),
    )
    result = asyncio.run(
        agent.run(
            "Run slow",
            deps=StateDeps(Cursor(revision=0)),
            usage_limits=UsageLimits(request_limit=4, tool_calls_limit=10),
        )
    )
    assert seen_budget is True
    assert "timed out" in timeout_error.lower() or "timeout" in timeout_error.lower()
    assert result.output == "Handled timeout."

    async def over_budget_model(
        messages: list[ModelMessage], info: AgentInfo
    ) -> AsyncIterator[str | dict[int, DeltaToolCall]]:
        del info
        if len(messages) == 1:
            yield {
                0: DeltaToolCall(
                    name="run_code",
                    json_args=json.dumps({"code": "await read_console()"}),
                )
            }
        else:
            yield "unreachable"

    capped = create_agent(
        server, FunctionModel(stream_function=over_budget_model), store=store
    )
    with pytest.raises(UsageLimitExceeded):
        asyncio.run(
            capped.run(
                "Exceed tool budget",
                deps=StateDeps(Cursor(revision=0)),
                usage_limits=UsageLimits(request_limit=5, tool_calls_limit=1),
            )
        )


def test_label_cross_model_history_marks_prior_model(tmp_path: Path) -> None:
    store = Store(tmp_path / "cross.db")
    server = create_server(store, True)
    history = SqliteConversationStore(database=store.path)
    second_turn_dump: list[str] = []

    async def model_a(
        messages: list[ModelMessage], info: AgentInfo
    ) -> AsyncIterator[str]:
        del messages, info
        yield "First model answer."

    async def model_b(
        messages: list[ModelMessage], info: AgentInfo
    ) -> AsyncIterator[str]:
        second_turn_dump.append(str(info.instructions) + "\n" + str(messages))
        yield "Second model answer."

    async def exercise() -> None:
        first_agent = create_agent(
            server,
            FunctionModel(stream_function=model_a, model_name="alpha-model"),
            store=store,
            history=history,
        )
        r1 = await first_agent.run(
            "Turn 1", deps=StateDeps(Cursor(revision=0)), conversation_id="ongoing"
        )
        await history.save(r1)
        prev = await history.load("ongoing")
        second_agent = create_agent(
            server,
            FunctionModel(stream_function=model_b, model_name="beta-model"),
            store=store,
            history=history,
        )
        await second_agent.run(
            "Turn 2", deps=StateDeps(Cursor(revision=0)), conversation=prev
        )

    asyncio.run(exercise())
    assert "different model" in second_turn_dump[0]
    assert "alpha-model" in second_turn_dump[0]


def test_opt_in_instrumentation_capability_redacts_payloads(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    exporter = InMemorySpanExporter()
    provider = TracerProvider()
    provider.add_span_processor(SimpleSpanProcessor(exporter))
    monkeypatch.setattr(otel_trace, "get_tracer_provider", lambda: provider)
    try:
        store = Store(tmp_path / "inst.db")
        server = create_server(store, True)

        async def model_fn(
            messages: list[ModelMessage], info: AgentInfo
        ) -> AsyncIterator[str]:
            del messages, info
            yield "secret-answer-canary"

        # Default (instrument=False) adds no Instrumentation capability.
        plain = create_agent(
            server, FunctionModel(stream_function=model_fn), store=store
        )
        assert isinstance(plain.root_capability, CombinedCapability)
        assert not any(
            isinstance(cap, Instrumentation)
            for cap in plain.root_capability.capabilities
        )

        # Opt-in via AgentOptions(instrument=True): Instrumentation capability emits
        # OTel spans automatically with payload capture disabled.
        agent = create_agent(
            server,
            FunctionModel(stream_function=model_fn),
            store=store,
            options=AgentOptions(instrument=True),
        )
        assert isinstance(agent.root_capability, CombinedCapability)
        assert any(
            isinstance(cap, Instrumentation)
            and cap.settings is not None
            and cap.settings.include_content is False
            and cap.settings.include_binary_content is False
            and cap.settings.include_model_request_parameters is False
            for cap in agent.root_capability.capabilities
        )
        result = asyncio.run(
            agent.run("secret-prompt-canary", deps=StateDeps(Cursor(revision=0)))
        )
        assert result.output == "secret-answer-canary"
        provider.force_flush()
        spans = exporter.get_finished_spans()
        assert spans
        for span in spans:
            raw = span.to_json()
            assert "secret-prompt-canary" not in raw
            assert "secret-answer-canary" not in raw
    finally:
        provider.shutdown()
