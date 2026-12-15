"""Composable Pydantic AI and Harness capabilities shared across Fieldwork agents.

Centralizes Code Mode (with declarative speculative execution), nested-call event
bridging for the Wire Log, prompt caching, portable thinking, compaction, output
bounds, budgets, loop detection, retries, fallback, guardrails, SQLite memory,
conversation search, tool search, step persistence, AskUser, and opt-in tracing.
"""

from __future__ import annotations

import asyncio
import json
import re
from collections.abc import AsyncIterable, Mapping, Sequence
from dataclasses import dataclass
from typing import Any, override

from pydantic_ai import InstrumentationSettings, RunContext
from pydantic_ai.capabilities import (
    AbstractCapability,
    Caching,
    Instrumentation,
    ModelFallback,
    NativeCompaction,
    PrepareTools,
    RaiseContentFilterError,
    RetryOnModelErrors,
    Thinking,
    ToolSearch,
    ValidatedToolArgs,
    WrapToolExecuteHandler,
)
from pydantic_ai.messages import (
    AgentStreamEvent,
    CustomEvent,
    FunctionToolResultEvent,
    ModelMessage,
    ToolCallPart,
    ToolReturn,
    ToolReturnPart,
)
from pydantic_ai.models import Model
from pydantic_ai.tools import DeferredToolRequests, ToolDefinition
from pydantic_ai_harness.ask_user import TOOL_NAME as ASK_USER_TOOL_NAME
from pydantic_ai_harness.ask_user import AskUser
from pydantic_ai_harness.code_mode import CodeMode, SpeculativeCallClaimedEvent
from pydantic_ai_harness.compaction import (
    ClearToolResults,
    SummarizingCompaction,
    TieredCompaction,
)
from pydantic_ai_harness.conversation_search import (
    ConversationSearch,
    SnapshotHistorySource,
)
from pydantic_ai_harness.deny_unanswered import DenyUnanswered
from pydantic_ai_harness.detect_loops import DetectLoops
from pydantic_ai_harness.guardrails import (
    GuardrailResult,
    InputGuardrail,
    OutputGuardrail,
)
from pydantic_ai_harness.label_cross_model_history import LabelCrossModelHistory
from pydantic_ai_harness.memory import Memory, MemoryStore
from pydantic_ai_harness.prompt_injection_defender import PromptInjectionDefender
from pydantic_ai_harness.repair_tool_arguments import RepairToolArguments
from pydantic_ai_harness.report_remaining_budget import ReportRemainingBudget
from pydantic_ai_harness.report_tool_errors import ReportToolErrors
from pydantic_ai_harness.step_persistence import SqliteStepStore, StepPersistence
from pydantic_ai_harness.tool_budgets import ToolBudgets
from pydantic_ai_harness.tool_output_limits import Band, ToolOutputLimits, Truncate
from pydantic_ai_harness.wrap_up_at_limits import WrapUpAtLimits

from agent_core.levels import CARD, Level
from agent_core.providers import LOW_EFFORT_MODEL, resolve_model
from agent_core.settings import Settings, ThinkingEffort

RUN_CODE_TOOL_NAME = "run_code"
CODE_MODE_CALL_EVENT = "code_mode_call"
CODE_MODE_PROGRESS_EVENT = "code_mode_progress"

CARD_TOOL_NAMES = frozenset(
    {"render_inline", "find_incidents", "inspect_incident", "propose_incident"}
)
MEMORY_WRITE_TOOLS = frozenset({"write_memory", "delete_memory"})
AUXILIARY_SEARCH_TOOLS = frozenset(
    {
        "search_conversation_history",
        "read_memory",
        "write_memory",
        "delete_memory",
        "search_memory",
    }
)
MAX_PROMPT_CHARS = 32_000
_SECRET_PATTERN = re.compile(
    r"\b(?:sk-(?:proj-|ant-)?[A-Za-z0-9_-]{20,}|ghp_[A-Za-z0-9]{20,}|"
    r"github_pat_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16})\b"
)
_SCRIPT_TAG = re.compile(r"<\s*/?\s*script\b", re.IGNORECASE)
_TOOL_ERROR_PREFIX = re.compile(r"^Error calling tool '[^']+':\s*")


@dataclass(kw_only=True)
class CodeModeCallEvent(CustomEvent, name=CODE_MODE_CALL_EVENT):
    """One nested MCP tool call executed inside a `run_code` sandbox snippet."""

    tool: str
    args: dict[str, Any]
    revision: int | None = None
    error: str | None = None
    speculative: bool = False


@dataclass(kw_only=True)
class CodeModeProgressEvent(CustomEvent, name=CODE_MODE_PROGRESS_EVENT):
    """Live progress update when `run_code` invokes a nested MCP tool."""

    tool: str
    speculative: bool = False


@dataclass(frozen=True)
class AgentOptions:
    """Runtime capability settings shared by interactive and unattended agents."""

    thinking: ThinkingEffort = True
    fallback_models: tuple[Model | str, ...] = ()
    tool_timeout: float = 30.0
    instrument: bool = False
    code_mode_max_tool_calls: int = 20
    code_mode_duration_seconds: float = 15.0
    tool_output_max_chars: int = 32_000

    @classmethod
    def from_settings(
        cls,
        settings: Settings,
        *,
        model: Model | str | None = None,
        observer: bool = False,
    ) -> AgentOptions:
        thinking = settings.thinking
        if observer or (
            model == LOW_EFFORT_MODEL and "thinking" not in settings.model_fields_set
        ):
            thinking = "low"
        fallbacks = tuple(
            resolve_model(spec) for spec in settings.fallback_models if spec.strip()
        )
        return cls(
            thinking=thinking,
            fallback_models=fallbacks,
            tool_timeout=settings.tool_timeout,
            instrument=settings.instrument,
            code_mode_max_tool_calls=settings.code_mode_max_tool_calls,
            code_mode_duration_seconds=settings.code_mode_duration_seconds,
            tool_output_max_chars=settings.tool_output_max_chars,
        )


def fastmcp_tags(tool_def: ToolDefinition) -> frozenset[str]:
    """Return FastMCP tags carried in a Pydantic AI `ToolDefinition`."""
    meta = (tool_def.metadata or {}).get("meta")
    if not isinstance(meta, Mapping):
        return frozenset()
    fastmcp = meta.get("fastmcp")
    if not isinstance(fastmcp, Mapping):
        return frozenset()
    tags = fastmcp.get("tags")
    if isinstance(tags, (list, tuple, set, frozenset)):
        return frozenset(tag for tag in tags if isinstance(tag, str))
    return frozenset()


def is_card_tool(tool_def: ToolDefinition) -> bool:
    """Whether a tool draws a UI card and therefore remains native."""
    return CARD in fastmcp_tags(tool_def)


def should_sandbox_tool(ctx: RunContext[Any], tool_def: ToolDefinition) -> bool:
    """Option A selector: sandbox everything except deferred, AskUser and CARD tools."""
    del ctx
    if tool_def.defer or tool_def.name == ASK_USER_TOOL_NAME:
        return False
    return not is_card_tool(tool_def)


def is_non_card_tool(ctx: RunContext[Any], tool_def: ToolDefinition) -> bool:
    """Match tools whose results can safely be truncated without corrupting UI cards."""
    del ctx
    return tool_def.name != ASK_USER_TOOL_NAME and not is_card_tool(tool_def)


def hide_memory_writes(
    ctx: RunContext[Any], tool_defs: list[ToolDefinition]
) -> list[ToolDefinition]:
    """Keep read-only and unattended agents from modifying persistent SQLite memory."""
    del ctx
    return [td for td in tool_defs if td.name not in MEMORY_WRITE_TOOLS]


def extract_revision(value: object) -> int | None:
    """Read a workspace snapshot revision from a tool return payload, if present."""
    data: object = value
    if isinstance(value, ToolReturn):
        data = value.return_value
    if isinstance(data, str):
        try:
            data = json.loads(data)
        except ValueError:
            return None
    if isinstance(data, Mapping):
        revision = data.get("revision")
        if type(revision) is int:
            return revision
    return None


def clean_tool_error(raw: object) -> str:
    """Strip tool-adapter wrapper prefixes from error messages for the Wire Log."""
    text = str(raw).strip()
    return _TOOL_ERROR_PREFIX.sub("", text) or "Tool call failed"


def executed_tool_calls(messages: Sequence[ModelMessage]) -> list[ToolCallPart]:
    """Return executed MCP tool calls in order, unpacking nested `run_code` metadata."""
    nested_by_parent: dict[str, list[ToolCallPart]] = {}
    for message in messages:
        for part in message.parts:
            if (
                isinstance(part, ToolReturnPart)
                and part.tool_name == RUN_CODE_TOOL_NAME
                and isinstance(part.metadata, Mapping)
            ):
                nested = part.metadata.get("tool_calls")
                if isinstance(nested, Mapping):
                    nested_by_parent[part.tool_call_id] = [
                        c for c in nested.values() if isinstance(c, ToolCallPart)
                    ]
    calls: list[ToolCallPart] = []
    for message in messages:
        for part in message.parts:
            if not isinstance(part, ToolCallPart):
                continue
            if part.tool_name == RUN_CODE_TOOL_NAME:
                calls.extend(nested_by_parent.get(part.tool_call_id, ()))
            else:
                calls.append(part)
    return calls


@dataclass
class _ObservedNestedCall:
    tool: str
    args: dict[str, Any]
    revision: int | None = None
    error: str | None = None


class ToolTimeout(AbstractCapability[Any]):
    """Enforce a per-call timeout across MCP and nested Code Mode tool executions."""

    id: str | None = "tool_timeout"

    def __init__(self, timeout: float) -> None:
        self.timeout = timeout

    @override
    async def wrap_tool_execute(
        self,
        ctx: RunContext[Any],
        *,
        call: ToolCallPart,
        tool_def: ToolDefinition,
        args: ValidatedToolArgs,
        handler: WrapToolExecuteHandler,
    ) -> Any:
        del ctx, call
        if tool_def.name in (RUN_CODE_TOOL_NAME, ASK_USER_TOOL_NAME):
            return await handler(args)
        try:
            return await asyncio.wait_for(handler(args), timeout=self.timeout)
        except TimeoutError as exc:
            raise TimeoutError(
                f"Tool '{tool_def.name}' timed out after {self.timeout:g}s."
            ) from exc


class CodeModeObserver(AbstractCapability[Any]):
    """Bridge nested Code Mode tool calls onto the AG-UI event stream."""

    id: str | None = "code_mode_observer"

    def __init__(self) -> None:
        self._claimed: set[str] = set()
        self._observed: dict[str, list[_ObservedNestedCall]] = {}

    @override
    async def for_run(self, ctx: RunContext[Any]) -> CodeModeObserver:
        del ctx
        return CodeModeObserver()

    @override
    async def wrap_tool_execute(
        self,
        ctx: RunContext[Any],
        *,
        call: ToolCallPart,
        tool_def: ToolDefinition,
        args: ValidatedToolArgs,
        handler: WrapToolExecuteHandler,
    ) -> Any:
        del ctx
        if tool_def.name == RUN_CODE_TOOL_NAME:
            self._observed.pop(call.tool_call_id, None)
            return await handler(args)
        if "__spec_" in call.tool_call_id or "__" not in call.tool_call_id:
            return await handler(args)
        parent_id = call.tool_call_id.partition("__")[0]
        record = _ObservedNestedCall(tool=call.tool_name, args=dict(args))
        self._observed.setdefault(parent_id, []).append(record)
        try:
            result = await handler(args)
        except Exception as exc:
            record.error = clean_tool_error(exc)
            raise
        record.revision = extract_revision(result)
        return result

    @override
    async def wrap_run_event_stream(
        self,
        ctx: RunContext[Any],
        *,
        stream: AsyncIterable[AgentStreamEvent],
    ) -> AsyncIterable[AgentStreamEvent]:
        del ctx
        async for event in stream:
            yield event
            if isinstance(event, SpeculativeCallClaimedEvent):
                self._claimed.add(event.nested_tool_call_id)
                yield CodeModeProgressEvent(
                    tool=event.wrapped_tool_name,
                    speculative=True,
                    tool_call_id=event.tool_call_id,
                    tool_name=RUN_CODE_TOOL_NAME,
                )
            elif (
                isinstance(event, FunctionToolResultEvent)
                and event.part.tool_name == RUN_CODE_TOOL_NAME
            ):
                for custom in self._events_for_result(event):
                    yield custom

    def _events_for_result(
        self, event: FunctionToolResultEvent
    ) -> list[CodeModeCallEvent]:
        part = event.part
        parent_id = event.tool_call_id
        if isinstance(part.metadata, Mapping):
            nested_calls = part.metadata.get("tool_calls")
            nested_returns = part.metadata.get("tool_returns")
            if isinstance(nested_calls, Mapping):
                self._observed.pop(parent_id, None)
                return self._from_metadata(
                    parent_id,
                    nested_calls,
                    nested_returns if isinstance(nested_returns, Mapping) else {},
                )
        return [
            CodeModeCallEvent(
                tool=item.tool,
                args=item.args,
                revision=item.revision,
                error=item.error,
                speculative=False,
                tool_call_id=parent_id,
                tool_name=RUN_CODE_TOOL_NAME,
            )
            for item in self._observed.pop(parent_id, ())
        ]

    def _from_metadata(
        self,
        parent_id: str,
        nested_calls: Mapping[Any, Any],
        nested_returns: Mapping[Any, Any],
    ) -> list[CodeModeCallEvent]:
        events: list[CodeModeCallEvent] = []
        for nested_id, nested_call in nested_calls.items():
            if not isinstance(nested_call, ToolCallPart):
                continue
            ret = nested_returns.get(nested_id)
            revision: int | None = None
            error: str | None = None
            if isinstance(ret, ToolReturnPart):
                if ret.outcome != "success":
                    error = clean_tool_error(ret.content)
                else:
                    revision = extract_revision(ret.content)
            events.append(
                CodeModeCallEvent(
                    tool=nested_call.tool_name,
                    args=nested_call.args_as_dict(),
                    revision=revision,
                    error=error,
                    speculative=str(nested_id) in self._claimed,
                    tool_call_id=parent_id,
                    tool_name=RUN_CODE_TOOL_NAME,
                )
            )
        return events


def guard_user_input(text: str) -> GuardrailResult:
    """Block oversized prompts and redact accidentally pasted API keys."""
    if len(text) > MAX_PROMPT_CHARS:
        return GuardrailResult.block(
            f"Prompt exceeds the {MAX_PROMPT_CHARS:,}-character limit."
        )
    redacted, count = _SECRET_PATTERN.subn("[REDACTED_SECRET]", text)
    if count:
        return GuardrailResult.replace(redacted)
    return GuardrailResult.allow()


def guard_interactive_output(output: object) -> GuardrailResult:
    """Keep interactive replies free of raw script markup and leaked secrets."""
    if isinstance(output, DeferredToolRequests):
        return GuardrailResult.allow()
    text = str(output)
    if _SCRIPT_TAG.search(text):
        return GuardrailResult.retry(
            "Do not output raw HTML or <script> tags. Reply in plain Markdown."
        )
    redacted, count = _SECRET_PATTERN.subn("[REDACTED_SECRET]", text)
    if count:
        return GuardrailResult.replace(redacted)
    return GuardrailResult.allow()


def guard_automation_output(output: object) -> GuardrailResult:
    """Keep unattended automation reports non-empty, safe and secret-free."""
    text = str(output).strip()
    if not text:
        return GuardrailResult.retry(
            "Provide a brief report summarizing what matched and what you recommend."
        )
    return guard_interactive_output(text)


def build_agent_capabilities(
    *,
    options: AgentOptions,
    level: Level,
    has_tools: bool,
    unattended: bool = False,
    allow_ask_user: bool = False,
    step_store: SqliteStepStore | None = None,
    memory_store: MemoryStore | None = None,
    memory_namespace: str = "workspace",
) -> list[AbstractCapability[Any]]:
    """Assemble the standard Pydantic AI + Harness capability stack for an agent."""
    caps: list[AbstractCapability[Any]] = [
        Thinking(effort=options.thinking),
        Caching(),
        RetryOnModelErrors(max_attempts=3),
        WrapUpAtLimits(),
        DetectLoops(
            action="nudge",
            repeated_call_threshold=3 if unattended else 5,
            repeated_result_threshold=2 if unattended else 3,
        ),
        NativeCompaction(),
        TieredCompaction(
            [
                ClearToolResults(
                    max_fraction=0.6,
                    keep_pairs=3,
                    exclude_tools=CARD_TOOL_NAMES | {ASK_USER_TOOL_NAME},
                ),
                SummarizingCompaction(
                    max_fraction=0.8, keep_messages=12, receipts=True
                ),
            ],
            target_fraction=0.75,
        ),
        ToolOutputLimits(
            bands=[
                Band(
                    over=options.tool_output_max_chars,
                    action=Truncate(max_chars=options.tool_output_max_chars),
                )
            ],
            tool_filter=is_non_card_tool,
        ),
        ReportRemainingBudget(),
        ToolBudgets(total=10 if unattended else 25),
        LabelCrossModelHistory(),
        ReportToolErrors(),
        ToolTimeout(options.tool_timeout),
        RaiseContentFilterError(),
        PromptInjectionDefender(block_high_risk=True, semantic_detection=False),
        RepairToolArguments(),
        InputGuardrail(guard_user_input),
        OutputGuardrail(
            guard_automation_output if unattended else guard_interactive_output
        ),
    ]
    if options.fallback_models:
        caps.append(ModelFallback(*options.fallback_models))
    if step_store is not None:
        caps.append(StepPersistence(store=step_store))
        if has_tools:
            caps.append(
                ConversationSearch(
                    source=SnapshotHistorySource(step_store),
                    scope="conversation",
                )
            )
    if memory_store is not None and has_tools:
        caps.append(
            Memory(
                store=memory_store,
                namespace=memory_namespace,
                inject_memory=True,
                max_tokens=1_500,
            )
        )
        if unattended or level <= Level.ASSISTED:
            caps.append(PrepareTools(hide_memory_writes))
    if has_tools:
        caps.extend(
            [
                ToolSearch(tools=sorted(AUXILIARY_SEARCH_TOOLS)),
                CodeMode(
                    tools=should_sandbox_tool,
                    speculate="declared",
                    max_tool_calls=options.code_mode_max_tool_calls,
                    resource_limits={
                        "max_duration_seconds": options.code_mode_duration_seconds,
                        "max_memory": 128 * 1024 * 1024,
                        "max_suspensions": 250,
                    },
                ),
                CodeModeObserver(),
            ]
        )
    if allow_ask_user and not unattended and has_tools:
        caps.append(AskUser(answerer=None))
    else:
        caps.append(DenyUnanswered())
    if options.instrument:
        caps.append(
            Instrumentation(
                InstrumentationSettings(
                    include_content=False,
                    include_binary_content=False,
                    include_model_request_parameters=False,
                )
            )
        )
    return caps
