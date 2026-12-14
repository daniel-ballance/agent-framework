"""The level dial: what the agent can reach at each of the four levels."""

import asyncio
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from fastmcp import Client
from pydantic_ai.messages import ModelMessage, ModelResponse, TextPart
from pydantic_ai.models.function import AgentInfo, FunctionModel
from pydantic_ai.models.test import TestModel
from pydantic_ai.ui import StateDeps

from agent_core.agent import Cursor, create_agent
from agent_core.api import create_app
from agent_core.levels import NEEDS, Level, agent_view
from agent_core.settings import Settings
from agent_core.surface import Snapshot
from agent_core.tools import create_server
from agent_core.workspace import Store


@pytest.mark.parametrize("level", list(Level))
def test_the_agent_reaches_only_its_level(tmp_path: Path, level: Level) -> None:
    store = Store(tmp_path / "w.db")
    server = create_server(store, level > Level.HUMAN, level=level)

    async def tools_seen() -> tuple[set[str], set[str], Snapshot]:
        async with Client(agent_view(server, level)) as agent:
            mine: set[str] = {tool.name for tool in await agent.list_tools()}
        async with Client(server) as person:
            theirs: set[str] = {tool.name for tool in await person.list_tools()}
            view = (await person.call_tool("read_console")).structured_content
        return mine, theirs, Snapshot.model_validate(view)

    mine, theirs, view = asyncio.run(tools_seen())
    tools = asyncio.run(server.list_tools())
    assert mine == {
        tool.name
        for tool in tools
        if any(tag in tool.tags and needed <= level for tag, needed in NEEDS.items())
        and not tool.tags.intersection({"application", "person"})
    }
    # The person keeps every tool at every level.
    assert theirs == {tool.name for tool in tools}
    assert view.level.number == level and view.agent_enabled == (level > 0)
    # An empty conversation suggests only what this level can honour.
    assert {starter.needs for starter in view.starters} == set(range(1, level + 1))


def test_a_level_one_agent_is_told_its_reach_and_cannot_change_anything(
    tmp_path: Path,
) -> None:
    store = Store(tmp_path / "w.db")
    server = create_server(store, True, level=Level.ASSISTED)
    offered: list[str] = []

    def reply(messages: list[ModelMessage], info: AgentInfo) -> ModelResponse:
        del messages
        offered.extend(tool.name for tool in info.function_tools)
        assert "level 1 of 3" in str(info.instructions)
        return ModelResponse(parts=[TextPart("Click the Web bar.")])

    agent = create_agent(server, FunctionModel(reply), level=Level.ASSISTED)
    asyncio.run(agent.run("Filter to Web", deps=StateDeps(Cursor(revision=0))))
    assert set(offered) == {
        tool.name
        for tool in asyncio.run(agent_view(server, Level.ASSISTED).list_tools())
    }
    assert store.read().revision == 0


def test_level_zero_runs_without_an_agent_whatever_model_is_set(
    tmp_path: Path,
) -> None:
    settings = Settings(database=tmp_path / "w.db", level=Level.HUMAN)
    with TestClient(create_app(settings, None)) as client:
        assert client.post("/ag-ui", json={}).status_code == 503
    supervised = Settings(database=tmp_path / "w.db", level=Level.SUPERVISED)
    with TestClient(create_app(supervised, TestModel())) as client:
        body = {
            "jsonrpc": "2.0",
            "id": 1,
            "method": "tools/call",
            "params": {"name": "read_console", "arguments": {}},
        }
        headers = {"accept": "application/json, text/event-stream"}
        answer = client.post("/mcp/", json=body, headers=headers).json()
    level = answer["result"]["structuredContent"]["level"]
    assert level == {"number": 2, "name": "Agent driven, human supervised"}
