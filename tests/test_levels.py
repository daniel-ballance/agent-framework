"""The level dial: what the agent can reach at each of the four levels."""

import asyncio
import re
from collections.abc import AsyncIterator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from fastmcp import Client
from pydantic_ai.messages import ModelMessage
from pydantic_ai.models.function import AgentInfo, FunctionModel
from pydantic_ai.models.test import TestModel
from pydantic_ai.ui import StateDeps

from agent_core.agent import AUTOMATION_INSTRUCTIONS, Cursor, create_agent, guidance
from agent_core.api import create_app
from agent_core.domain.pages import APPLICATIONS
from agent_core.export_contract import contract
from agent_core.levels import BUILDER, CARD, NEEDS, OPERATE, Level, agent_view
from agent_core.protocols import IN_PLACE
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
    seen_instructions: list[str] = []

    async def reply(
        messages: list[ModelMessage], info: AgentInfo
    ) -> AsyncIterator[str]:
        del messages
        offered.extend(tool.name for tool in info.function_tools)
        instructions = str(info.instructions)
        seen_instructions.append(instructions)
        assert "level 1 of 3" in instructions
        yield "Click the Web bar."

    agent = create_agent(
        server, FunctionModel(stream_function=reply), level=Level.ASSISTED
    )
    asyncio.run(agent.run("Filter to Web", deps=StateDeps(Cursor(revision=0))))
    level_one = asyncio.run(agent_view(server, Level.ASSISTED).list_tools())
    all_tools = asyncio.run(server.list_tools())
    level_one_names = {tool.name for tool in level_one}
    card_names = {tool.name for tool in level_one if CARD in tool.tags}
    sandboxed_names = level_one_names - card_names
    forbidden_names = {tool.name for tool in all_tools} - level_one_names
    assert "run_code" in offered and card_names <= set(offered)
    assert not (forbidden_names & set(offered))
    assert "write_memory" not in offered and "delete_memory" not in offered
    catalog = seen_instructions[0]
    for name in sandboxed_names:
        assert f"async def {name}(" in catalog
    for name in forbidden_names:
        assert f"async def {name}(" not in catalog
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


def test_a_trait_follows_the_tool_through_a_new_name(tmp_path: Path) -> None:
    server = create_server(Store(tmp_path / "w.db"), True)

    @server.tool(tags={OPERATE, BUILDER})
    def rearrange_everything() -> str:
        """A layout tool this build has never heard of."""
        return "done"

    @server.tool(tags={OPERATE, CARD})
    def show_something() -> str:
        """A card for someone who is present."""
        return "shown"

    @server.tool(tags={OPERATE})
    def press_a_control() -> str:
        """An ordinary control."""
        return "pressed"

    async def seen(simple: bool = False, unattended: bool = False) -> set[str]:
        view = agent_view(server, Level.AGENT, simple=simple, unattended=unattended)
        return {tool.name for tool in await view.list_tools()}

    async def discover() -> None:
        tools = await server.list_tools()
        tagged = {
            tag: {t.name for t in tools if tag in t.tags} for tag in (BUILDER, CARD)
        }
        everything, simple, unattended = (
            await seen(),
            await seen(simple=True),
            await seen(unattended=True),
        )
        assert {"rearrange_everything", "save_group"} <= tagged[BUILDER] <= everything
        assert {"show_something", "render_inline"} <= tagged[CARD]
        assert simple == everything - tagged[BUILDER]
        assert unattended == everything - tagged[CARD]
        assert "press_a_control" in simple & unattended
        # A stale name is ignored by FastMCP. This is why no rule matches names.
        assert await seen() == {
            tool.name
            for tool in await agent_view(server, Level.AGENT)
            .disable(names={"renamed_long_ago"})
            .list_tools()
        }

    asyncio.run(discover())


def test_in_place_metadata_names_a_real_argument(tmp_path: Path) -> None:
    server = create_server(Store(tmp_path / "w.db"), True)

    async def discover() -> dict[str, object]:
        async with Client(server) as client:
            return {
                tool.name: tool.meta[IN_PLACE]
                for tool in await client.list_tools()
                if tool.meta and IN_PLACE in tool.meta
            }

    assert asyncio.run(discover()) == {
        "archive_group": True,
        "delete_group": True,
        "new_topic": True,
        "save_group": "replace",
    }

    @server.tool(tags={OPERATE}, meta={IN_PLACE: "missing"})
    def rename_something(revision: int) -> Snapshot:
        """Names an argument it does not take."""
        raise NotImplementedError

    with pytest.raises(ValueError, match="rename_something has no argument"):
        asyncio.run(contract(Store(tmp_path / "c.db"), server))


TOOL_LIKE = re.compile(r"\b[a-z]+(?:_[a-z]+)+\b")


@pytest.mark.parametrize("level", [Level.ASSISTED, Level.SUPERVISED, Level.AGENT])
@pytest.mark.parametrize("simple", [False, True])
def test_instructions_name_only_tools_the_agent_can_reach(
    tmp_path: Path, level: Level, simple: bool
) -> None:
    store = Store(tmp_path / "w.db")
    server = create_server(store, True, level=level)

    async def names(
        reach: Level, simple: bool = False, unattended: bool = False
    ) -> set[str]:
        view = agent_view(server, reach, simple=simple, unattended=unattended)
        return {tool.name for tool in await view.list_tools()}

    text = " ".join(guidance(level, scope=None, simple=simple))
    assert set(TOOL_LIKE.findall(text)) <= asyncio.run(names(level, simple=simple))
    assert set(TOOL_LIKE.findall(AUTOMATION_INSTRUCTIONS)) <= asyncio.run(
        names(Level.ASSISTED, unattended=True)
    )
    # An application's prompt may mention a tool its role lacks. It must exist.
    registered = {tool.name for tool in asyncio.run(server.list_tools())}
    for app in APPLICATIONS:
        scope = app.scope(store.read(), level)
        assert scope.tools <= registered, app.key
        assert set(TOOL_LIKE.findall(scope.instructions)) <= registered, app.key
