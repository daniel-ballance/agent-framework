"""What a block holds reaches the agent, and only what the catalog declares."""

import asyncio
from collections.abc import AsyncIterator
from pathlib import Path
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError
from pydantic_ai.messages import ModelMessage
from pydantic_ai.models.function import AgentInfo, FunctionModel
from pydantic_ai.ui import StateDeps
from pydantic_ai.usage import UsageLimits

from agent_core.agent import Cursor, create_agent
from agent_core.api import create_app
from agent_core.catalog import CATALOG, ROOT, interactions
from agent_core.settings import Settings
from agent_core.tools import create_server
from agent_core.workspace import Store

EXCLUDED = {
    "block": "Procurement",
    "index": 0,
    "name": "excluded",
    "value": '["C-12"]',
}


def test_only_state_the_catalog_declares_is_accepted() -> None:
    state = Cursor.model_validate({"shared": [EXCLUDED, {**EXCLUDED, "index": None}]})
    assert [item.describe()[1] for item in state.shared] == [
        "page block 1",
        "chat card",
    ]
    for invalid in (
        {**EXCLUDED, "name": "secret"},
        {**EXCLUDED, "block": "Unregistered"},
        {**EXCLUDED, "value": "not json"},
        {**EXCLUDED, "value": '"' + "x" * 999 + '"'},
    ):
        with pytest.raises(ValidationError):
            Cursor.model_validate({"shared": [invalid]})
    with pytest.raises(ValidationError):
        Cursor.model_validate({"shared": [EXCLUDED] * 25})


def test_each_declared_state_says_what_it_means() -> None:
    declared = {
        name: interactions(name).state
        for name in CATALOG.components
        if name != ROOT.name
    }
    assert declared["Records"].keys() >= {"editing", "draft"}
    for block, state in declared.items():
        for name, meaning in state.items():
            assert name.isidentifier() and len(meaning) > 10, (block, name)


def test_the_agent_is_told_what_a_block_holds(tmp_path: Path) -> None:
    store = Store(tmp_path / "w.db")
    seen: list[str] = []

    async def reply(
        messages: list[ModelMessage], info: AgentInfo
    ) -> AsyncIterator[str]:
        seen.append(str(info.instructions) + str(messages))
        yield "Noted"

    agent = create_agent(
        create_server(store, True), FunctionModel(stream_function=reply), store=store
    )

    def ask(state: Cursor) -> str:
        seen.clear()
        asyncio.run(
            agent.run(
                "What have I left out?",
                deps=StateDeps(state),
                usage_limits=UsageLimits(request_limit=1),
            )
        )
        return seen[0]

    told = ask(Cursor.model_validate({"revision": 0, "shared": [EXCLUDED]}))
    assert "Contracts unticked from the batch being prepared" in told
    assert "C-12" in told and "untrusted data" in told
    assert "C-12" not in ask(Cursor(revision=0))


def test_a_turn_with_undeclared_state_is_refused(tmp_path: Path) -> None:
    path = tmp_path / "w.db"
    request = {
        "threadId": "ongoing",
        "runId": str(uuid4()),
        "messages": [{"id": "request", "role": "user", "content": "Hello"}],
        "state": {"shared": [{**EXCLUDED, "name": "secret"}]},
        "tools": [],
        "context": [],
        "forwardedProps": {},
        "protocolVersion": "1.0.0",
    }
    settings = Settings(database=path, model="demo", automations=False)
    with TestClient(create_app(settings)) as client:
        refused = client.post("/ag-ui", json=request)
        assert refused.status_code == 409, refused.text
        request["state"] = {"shared": [EXCLUDED]}
        accepted = client.post(
            "/ag-ui", json=request, headers={"accept": "text/event-stream"}
        )
        assert "RUN_FINISHED" in accepted.text
