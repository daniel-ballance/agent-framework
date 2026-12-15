"""HTTP transports. The only module that imports FastAPI.

``/mcp``     the FastMCP server over stateless Streamable HTTP, for the browser
``/ag-ui``   one agent turn as an AG-UI event stream; 503 when no model is set
``/health``  readiness probe

Everything the console does happens in MCP tools. This file only connects
them to HTTP, runs the agent, and keeps the automation worker alive for as
long as the server is.
"""

import asyncio
from collections.abc import AsyncGenerator, AsyncIterator, Awaitable, Callable
from contextlib import asynccontextmanager, suppress
from dataclasses import dataclass
from functools import partial
from typing import Any
from uuid import UUID

from ag_ui.core import RunAgentInput, StateSnapshotEvent
from fastapi import FastAPI, HTTPException, Request, Response
from fastmcp import Client
from pydantic import BaseModel, TypeAdapter, ValidationError
from pydantic_ai import AgentRunResult
from pydantic_ai.messages import ToolCallPart, ToolReturnPart
from pydantic_ai.models import Model
from pydantic_ai.tools import DeferredToolResults
from pydantic_ai.ui import StateDeps
from pydantic_ai.ui.ag_ui import AGUIAdapter
from pydantic_ai.usage import UsageLimits
from pydantic_ai_harness.ask_user import (
    TOOL_NAME as ASK_USER_TOOL_NAME,
)
from pydantic_ai_harness.ask_user import (
    AskUserAnswer,
    AskUserRequest,
    AskUserResponse,
    Question,
    ask_user_result,
)
from pydantic_ai_harness.conversation_store import SqliteConversationStore
from pydantic_ai_harness.memory import SqliteMemoryStore
from pydantic_ai_harness.step_persistence import SqliteStepStore

from agent_core.agent import (
    Cursor,
    PendingAnswer,
    create_agent,
    create_automation_agent,
)
from agent_core.applications import Scope, active_application
from agent_core.automation_log import AutomationLog
from agent_core.automation_runs import Worker, report
from agent_core.capabilities import AgentOptions
from agent_core.conversations import private_path, record_turn
from agent_core.domain.demo import demo_model
from agent_core.levels import Level
from agent_core.providers import LOW_EFFORT_LABEL, LOW_EFFORT_MODEL, resolve_model
from agent_core.settings import Settings, load_settings
from agent_core.tools import create_server
from agent_core.workspace import CURRENT_TAB, Store

TURN_REQUESTS = 10
TURN_TOOL_CALLS = 30
_QUESTIONS_ADAPTER = TypeAdapter(tuple[Question, ...])


class HealthResponse(BaseModel):
    status: str


def providers(
    settings: Settings, model: Model | None
) -> tuple[Model | str | None, bool, str | None]:
    # Level 0 is the console with no agent, whatever model is configured.
    wanted = settings.model if settings.level > Level.HUMAN else None
    provider = model or (
        demo_model()
        if wanted == "demo"
        else resolve_model(wanted)
        if wanted is not None
        else None
    )
    if settings.level == Level.HUMAN:
        provider = None
    local_lab = model is None and (
        "model" not in settings.model_fields_set or wanted == "demo"
    )
    label = LOW_EFFORT_LABEL if provider == LOW_EFFORT_MODEL else None
    if wanted == "demo":
        label = "Local demo"
    return provider, local_lab, label


async def bind_tab(
    request: Request, call_next: Callable[[Request], Awaitable[Response]]
) -> Response:
    """Both transports carry a document ID so agents follow the initiating tab."""
    origins = request.headers.getlist("origin")
    if (
        request.url.path.startswith("/mcp")
        and origins
        and (len(origins) != 1 or not origins[0])
    ):
        return Response(status_code=403)
    key = request.headers.get("X-Fieldwork-Tab")
    if key is None:
        return await call_next(request)
    try:
        tab = str(UUID(key))
    except ValueError:
        return Response(status_code=400)
    with CURRENT_TAB.set(tab):
        return await call_next(request)


async def turn_scope(
    request: Request, scope: Scope | None
) -> tuple[str, str, PendingAnswer | None]:
    """Only the server's open application can grant access to its agent."""
    try:
        payload = RunAgentInput.model_validate_json(await request.body())
        thread = payload.thread_id
        state = Cursor.model_validate(
            payload.state if payload.state is not None else {}
        )
        target = state.application
        panel = scope.panel if scope else None
        if panel:
            if target is None:
                raise ValueError("Choose an application before asking.")
            panel.resolve(target)
            if panel.private_chat and thread != panel.thread_id():
                raise ValueError("Your role changed. Start from the current chat.")
        elif target is not None or str(thread).startswith("ongoing-private-"):
            raise ValueError("The page changed. Open the record and ask again.")
        if (scope is None or panel is not None) and state.incident is not None:
            raise ValueError("The page changed. Open the incident before asking again.")
        if state.explain:
            return thread, "observer", state.answer
        return thread, "simple" if not state.builder else "tour", state.answer
    except (ValueError, AttributeError) as exc:
        raise HTTPException(
            409, "Your page, role or selection changed. Check it and ask again."
        ) from exc


def chat_stores(
    store: Store,
    scope: Scope | None,
    history: SqliteConversationStore,
    steps: SqliteStepStore,
    memories: SqliteMemoryStore,
) -> tuple[SqliteConversationStore, SqliteStepStore, SqliteMemoryStore, str]:
    if scope and scope.panel and scope.panel.private_chat:
        path = private_path(store)
        return (
            SqliteConversationStore(database=path),
            SqliteStepStore(database=path),
            SqliteMemoryStore(database=path),
            scope.panel.thread_id(),
        )
    namespace = f"app:{scope.panel.key}" if scope and scope.panel else "workspace"
    return history, steps, memories, namespace


async def resolve_deferred_answer(
    history: SqliteConversationStore, thread: str, answer: PendingAnswer | None
) -> DeferredToolResults | None:
    """Validate and resolve a deferred `ask_user_question` response from the browser."""
    if answer is None:
        return None
    stored = await history.load(thread)
    if stored is None:
        raise HTTPException(409, "The pending question is no longer available.")
    returned = {
        part.tool_call_id
        for message in stored.messages
        for part in message.parts
        if isinstance(part, ToolReturnPart)
    }
    pending = next(
        (
            part
            for message in stored.messages
            for part in message.parts
            if isinstance(part, ToolCallPart)
            and part.tool_name == ASK_USER_TOOL_NAME
            and part.tool_call_id == answer.call_id
            and part.tool_call_id not in returned
        ),
        None,
    )
    if pending is None:
        raise HTTPException(409, "This question was already answered or expired.")
    try:
        questions = _QUESTIONS_ADAPTER.validate_python(
            pending.args_as_dict().get("questions", [])
        )
        req = AskUserRequest(questions=questions, id=pending.tool_call_id)
        response = AskUserResponse(
            answers=tuple(
                AskUserAnswer(
                    header=item.header,
                    selected=tuple(item.selected),
                    custom_answer=item.custom_answer,
                )
                for item in answer.answers
            ),
            cancelled=answer.cancelled,
        )
        resolved = ask_user_result(req, response)
    except (ValidationError, ValueError) as exc:
        raise HTTPException(409, f"Invalid answer: {exc}") from exc
    return DeferredToolResults(calls={pending.tool_call_id: resolved})


def build_console_agents(
    server: Any,
    provider: Model | str | None,
    settings: Settings,
    *,
    store: Store,
    history: SqliteConversationStore,
    steps: SqliteStepStore,
    memories: SqliteMemoryStore,
) -> tuple[dict[str, Any], AgentOptions, AgentOptions]:
    base_options = AgentOptions.from_settings(settings, model=provider)
    observer_options = AgentOptions.from_settings(
        settings, model=provider, observer=True
    )
    if provider is None:
        return {}, base_options, observer_options
    build = partial(
        create_agent,
        server,
        store=store,
        history=history,
        step_store=steps,
        memory_store=memories,
    )
    agents = {
        "tour": build(provider, level=settings.level, options=base_options),
        "simple": build(
            provider, level=settings.level, simple=True, options=base_options
        ),
        "observer": build(
            provider,
            level=Level.ASSISTED,
            allow_ask_user=False,
            options=observer_options,
        ),
    }
    return agents, base_options, observer_options


@dataclass(frozen=True)
class _ChatRuntime:
    settings: Settings
    provider: Model | str | None
    local_lab: bool
    store: Store
    server: Any
    history: SqliteConversationStore
    steps: SqliteStepStore
    memories: SqliteMemoryStore
    agents: dict[str, Any]
    base_options: AgentOptions
    observer_options: AgentOptions


async def _dispatch_chat(runtime: _ChatRuntime, request: Request) -> Response:
    if not runtime.agents or runtime.provider is None:
        raise HTTPException(503, "Configure AGENT_CORE_MODEL to enable chat.")
    initial = runtime.store.read()
    app = active_application(initial)
    policy = app.scope(initial, runtime.settings.level) if app else None
    thread, mode, answer = await turn_scope(request, policy)
    turn_history, turn_steps, turn_memories, memory_ns = chat_stores(
        runtime.store, policy, runtime.history, runtime.steps, runtime.memories
    )
    deferred = await resolve_deferred_answer(turn_history, thread, answer)
    chosen = runtime.agents[mode]
    if app and policy:
        level = (
            Level.ASSISTED
            if mode == "observer" or app.guide
            else runtime.settings.level
        )
        scoped_model = (
            app.demo() if runtime.local_lab or app.guide else runtime.provider
        )
        chosen = create_agent(
            runtime.server,
            scoped_model,
            store=runtime.store,
            history=turn_history,
            step_store=turn_steps,
            memory_store=turn_memories,
            memory_namespace=memory_ns,
            level=level,
            scope=app.scope(initial, level),
            allow_ask_user=mode != "observer" and not app.guide,
            options=(
                runtime.observer_options if mode == "observer" else runtime.base_options
            ),
        )
    assert chosen is not None
    deps = StateDeps(Cursor())
    # The harness counts usage per conversation. Budget each turn instead.
    stored = await turn_history.load(thread)
    used = stored.usage.requests if stored is not None else 0
    used_tools = stored.usage.tool_calls if stored is not None else 0

    async def publish(
        result: AgentRunResult[Any],
    ) -> AsyncIterator[StateSnapshotEvent]:
        # End the run with the workspace as it now is, read through the same
        # tool the browser polls, so the page and the chat cannot disagree.
        await record_turn(
            turn_history,
            runtime.store,
            result,
            initial.location_label,
            deps.state.title,
            initial.revision,
            automatic=mode == "observer",
        )
        async with Client(runtime.server) as client:
            snap = await client.call_tool("read_console")
        yield StateSnapshotEvent(snapshot=snap.structured_content)

    return await AGUIAdapter.dispatch_request(
        request,
        agent=chosen,
        deps=deps,
        deferred_tool_results=deferred,
        conversation_store=turn_history,
        on_complete=publish,
        usage_limits=UsageLimits(
            request_limit=used + TURN_REQUESTS,
            tool_calls_limit=used_tools + TURN_TOOL_CALLS,
        ),
    )


def create_app(settings: Settings, model: Model | None = None) -> FastAPI:
    provider, local_lab, label = providers(settings, model)
    store = Store(settings.database)
    server = create_server(
        store,
        provider is not None,
        label,
        settings.level,
        local_lab=local_lab,
        interrupt=settings.interrupt_after_save,
        study=settings.study is not None,
    )
    history = SqliteConversationStore(database=settings.database)
    steps = SqliteStepStore(database=settings.database)
    memories = SqliteMemoryStore(database=settings.database)
    agents, base_options, observer_options = build_console_agents(
        server,
        provider,
        settings,
        store=store,
        history=history,
        steps=steps,
        memories=memories,
    )
    runtime = _ChatRuntime(
        settings=settings,
        provider=provider,
        local_lab=local_lab,
        store=store,
        server=server,
        history=history,
        steps=steps,
        memories=memories,
        agents=agents,
        base_options=base_options,
        observer_options=observer_options,
    )
    transport = server.http_app(
        path="/",
        json_response=True,
        stateless_http=True,
        host_origin_protection=True,
    )
    worker = (
        Worker(
            AutomationLog(settings.database),
            partial(
                report,
                create_automation_agent(
                    server,
                    provider,
                    step_store=steps,
                    memory_store=memories,
                    options=base_options,
                ),
                history,
                store,
            ),
            server=server,
        )
        if provider is not None and settings.automations
        else None
    )

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncGenerator[None]:
        async with transport.lifespan(app):
            checks = (
                asyncio.create_task(worker.forever(settings.automation_seconds))
                if worker is not None
                else None
            )
            try:
                yield
            finally:
                if checks is not None:
                    checks.cancel()
                    with suppress(asyncio.CancelledError):
                        await checks

    api = FastAPI(title="agent-core", debug=settings.debug, lifespan=lifespan)
    api.middleware("http")(bind_tab)
    api.mount("/mcp", transport)

    @api.get("/health")
    def health() -> HealthResponse:
        return HealthResponse(status="ok")

    @api.post("/ag-ui")
    async def chat(request: Request) -> Response:
        return await _dispatch_chat(runtime, request)

    return api


app = create_app(load_settings())
