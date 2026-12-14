"""HTTP transports. The only module that imports FastAPI.

``/mcp``     the FastMCP server over stateless Streamable HTTP, for the browser
``/ag-ui``   one agent turn as an AG-UI event stream; 503 when no model is set
``/health``  readiness probe

Everything the console does happens in MCP tools. This file only connects
them to HTTP, runs the agent, and keeps the automation worker alive for as
long as the server is.
"""

import asyncio
from collections.abc import AsyncGenerator, AsyncIterator
from contextlib import asynccontextmanager, suppress
from functools import partial
from typing import Any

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
from agent_core.levels import Level
from agent_core.providers import LOW_EFFORT_LABEL, LOW_EFFORT_MODEL, resolve_model
from agent_core.settings import Settings, load_settings
from agent_core.tools import create_server
from agent_core.workspace import Store

TURN_REQUESTS = 10


class HealthResponse(BaseModel):
    status: str


def create_app(settings: Settings, model: Model | None = None) -> FastAPI:
    # Level 0 is the console with no agent, whatever model is configured.
    wanted = settings.model if settings.level > Level.HUMAN else None
    provider = model or (resolve_model(wanted) if wanted is not None else None)
    label = LOW_EFFORT_LABEL if provider == LOW_EFFORT_MODEL else None
    store = Store(settings.database)
    server = create_server(store, provider is not None, label, settings.level)
    history = SqliteConversationStore(database=settings.database)
    steps = SqliteStepStore(database=settings.database)
    agent = (
        create_agent(
            server, provider, store=store, history=history, level=settings.level
        )
        if provider is not None
        else None
    )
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
    api.mount("/mcp", transport)

    @api.get("/health")
    def health() -> HealthResponse:
        return HealthResponse(status="ok")

    @api.post("/ag-ui")
    async def chat(request: Request) -> Response:
        if agent is None:
            raise HTTPException(503, "Configure AGENT_CORE_MODEL to enable chat.")
        start_location = store.read().location_label
        deps = StateDeps(Cursor())
        # The harness counts usage per conversation. Budget each turn instead, so a
        # long-lived thread such as Ongoing never runs out.
        try:
            thread = (await request.json()).get("threadId")
        except ValueError, AttributeError:
            thread = None
        stored = await history.load(thread) if isinstance(thread, str) else None
        used = stored.usage.requests if stored is not None else 0

        async def publish(
            result: AgentRunResult[Any],
        ) -> AsyncIterator[StateSnapshotEvent]:
            # End the run with the workspace as it now is, read through the same
            # tool the browser polls, so the page and the chat cannot disagree.
            await record_turn(history, store, result, start_location, deps.state.title)
            async with Client(server) as client:
                snap = await client.call_tool("read_console")
            yield StateSnapshotEvent(snapshot=snap.structured_content)

        return await AGUIAdapter.dispatch_request(
            request,
            agent=agent,
            deps=deps,
            conversation_store=history,
            capabilities=[StepPersistence(store=steps)],
            on_complete=publish,
            usage_limits=UsageLimits(request_limit=used + TURN_REQUESTS),
        )

    return api


app = create_app(load_settings())
