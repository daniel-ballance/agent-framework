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
from functools import partial
from typing import Any
from uuid import UUID

from ag_ui.core import StateSnapshotEvent
from fastapi import FastAPI, HTTPException, Request, Response
from fastmcp import Client
from pydantic import BaseModel
from pydantic_ai import AgentRunResult
from pydantic_ai.models import Model
from pydantic_ai.ui import StateDeps
from pydantic_ai.ui.ag_ui import AGUIAdapter
from pydantic_ai.usage import UsageLimits
from pydantic_ai_harness.conversation_store import SqliteConversationStore
from pydantic_ai_harness.step_persistence import SqliteStepStore, StepPersistence

from agent_core.agent import Cursor, create_agent, create_automation_agent
from agent_core.automation_log import AutomationLog
from agent_core.automation_runs import Worker, report
from agent_core.conversations import record_turn
from agent_core.domain.demo import demo_model, guide_model
from agent_core.levels import Level
from agent_core.providers import LOW_EFFORT_LABEL, LOW_EFFORT_MODEL, resolve_model
from agent_core.settings import Settings, load_settings
from agent_core.tools import create_server
from agent_core.workspace import CURRENT_TAB, Store, Workspace

TURN_REQUESTS = 10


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
    key = request.headers.get("X-Fieldwork-Tab")
    if key is None:
        return await call_next(request)
    try:
        tab = str(UUID(key))
    except ValueError:
        return Response(status_code=400)
    with CURRENT_TAB.set(tab):
        return await call_next(request)


async def turn_scope(request: Request, initial: Workspace) -> tuple[str | None, str]:
    """Pick the agent from the server's page, never from a client tool list."""
    try:
        payload = await request.json()
        thread = payload.get("threadId")
        if not isinstance(thread, str):
            thread = None
        state = payload.get("state") or {}
        if initial.in_experiments:
            return thread, "guide"
        if state.get("explain"):
            return thread, "observer"
        if initial.in_lab:
            return thread, "lab"
        if state.get("incident") is not None:
            raise HTTPException(
                409, "The page changed. Open the incident before asking again."
            )
        return thread, "simple" if state.get("builder") is False else "tour"
    except ValueError, AttributeError:
        return None, "tour"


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
    build = partial(create_agent, server, store=store, history=history)
    agent = lab = observer = simple = guide = None
    if provider is not None:
        agent = build(provider, level=settings.level)
        simple = build(provider, level=settings.level, simple=True)
        lab = build(
            demo_model() if local_lab else provider, level=settings.level, incident=True
        )
        observer = build(provider, level=Level.ASSISTED)
        guide = build(guide_model(), level=Level.ASSISTED)
    transport = server.http_app(path="/", json_response=True, stateless_http=True)
    worker = (
        Worker(
            store,
            AutomationLog(settings.database),
            partial(report, create_automation_agent(server, provider), history, store),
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
        if agent is None:
            raise HTTPException(503, "Configure AGENT_CORE_MODEL to enable chat.")
        initial = store.read()
        thread, scope = await turn_scope(request, initial)
        chosen = {
            "guide": guide,
            "tour": agent,
            "lab": lab,
            "observer": observer,
            "simple": simple,
        }[scope]
        assert chosen is not None
        deps = StateDeps(Cursor())
        # The harness counts usage per conversation. Budget each turn instead.
        stored = await history.load(thread) if isinstance(thread, str) else None
        used = stored.usage.requests if stored is not None else 0

        async def publish(
            result: AgentRunResult[Any],
        ) -> AsyncIterator[StateSnapshotEvent]:
            # End the run with the workspace as it now is, read through the same
            # tool the browser polls, so the page and the chat cannot disagree.
            await record_turn(
                history,
                store,
                result,
                initial.location_label,
                deps.state.title,
                initial.revision,
                automatic=scope == "observer",
            )
            async with Client(server) as client:
                snap = await client.call_tool("read_console")
            yield StateSnapshotEvent(snapshot=snap.structured_content)

        return await AGUIAdapter.dispatch_request(
            request,
            agent=chosen,
            deps=deps,
            conversation_store=history,
            capabilities=[StepPersistence(store=steps)],
            on_complete=publish,
            usage_limits=UsageLimits(request_limit=used + TURN_REQUESTS),
        )

    return api


app = create_app(load_settings())
