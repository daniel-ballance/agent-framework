"""HTTP transports for the local console and optional agent."""

from collections.abc import AsyncIterator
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

from agent_core.agent import Cursor, create_agent
from agent_core.conversations import record_turn
from agent_core.providers import resolve_model
from agent_core.settings import Settings, load_settings
from agent_core.tools import create_server
from agent_core.workbench import Store

TURN_REQUESTS = 10


class HealthResponse(BaseModel):
    status: str


def create_app(settings: Settings, model: Model | None = None) -> FastAPI:
    provider = model or (
        resolve_model(settings.model) if settings.model is not None else None
    )
    label = "GPT-6.1 Terra · Low" if provider == "openai-codex:gpt-6.1-terra" else None
    store = Store(settings.database)
    server = create_server(store, provider is not None, label)
    history = SqliteConversationStore(database=settings.database)
    steps = SqliteStepStore(database=settings.database)
    agent = (
        create_agent(server, provider, store=store, history=history)
        if provider is not None
        else None
    )
    transport = server.http_app(path="/", json_response=True, stateless_http=True)
    api = FastAPI(title="agent-core", debug=settings.debug, lifespan=transport.lifespan)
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
        # The store limits usage for a whole conversation. Budget each turn instead,
        # so Ongoing and its branches never run out.
        try:
            thread = (await request.json()).get("threadId")
        except ValueError, AttributeError:
            thread = None
        stored = await history.load(thread) if isinstance(thread, str) else None
        used = stored.usage.requests if stored is not None else 0

        async def publish(
            result: AgentRunResult[Any],
        ) -> AsyncIterator[StateSnapshotEvent]:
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
