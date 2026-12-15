"""A chat preview can become a durable component without copying the result rows."""

import asyncio
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from fastmcp import Client
from fastmcp.exceptions import ToolError
from pydantic_ai.capabilities import CombinedCapability, Thinking

from agent_core.agent import create_agent
from agent_core.api import create_app
from agent_core.definitions import Block
from agent_core.providers import resolve_model
from agent_core.settings import Settings
from agent_core.surface import Preview, Snapshot
from agent_core.tools import create_server
from agent_core.workspace import Store


def test_terra_and_manual_mode(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("AGENT_CORE_MODEL", raising=False)
    monkeypatch.chdir(tmp_path)
    settings = Settings(database=tmp_path / "db")
    assert settings.model == "chatgpt:gpt-6.1-terra"
    server = create_server(Store(settings.database), True)
    agent = create_agent(server, resolve_model(settings.model))
    assert isinstance(agent.root_capability, CombinedCapability)
    assert any(
        isinstance(cap, Thinking) and cap.effort == "low"
        for cap in agent.root_capability.capabilities
    )
    monkeypatch.setenv("AGENT_CORE_MODEL", "")
    with TestClient(create_app(Settings())) as client:
        assert client.post("/ag-ui", json={}).status_code == 503


def test_promotion(tmp_path: Path) -> None:
    asyncio.run(promotion(Store(tmp_path / "db")))


async def promotion(store: Store) -> None:
    async with Client(create_server(store, True, "Terra")) as client:
        args = {"block": {"component": "StackTable", "layer": "Web"}}
        result = await client.call_tool("render_inline", args)
        card = Preview.model_validate(result.structured_content)
        assert card.kind == "inline"
        assert card.block == Block(component="StackTable", layer="Web")
        assert (
            card.surface.model_dump(by_alias=True)["createSurface"]["dataModel"][
                "stack"
            ]["runtime"]
            == 3
        )
        assert store.read().revision == 0
        with pytest.raises(ToolError, match="visible"):
            await client.call_tool("render_inline", {**args, "selected": "FastMCP"})
        with pytest.raises(ToolError, match="editable"):
            await client.call_tool("add_component", {**args, "revision": 0})
        await client.call_tool("open_page", {"title": None, "revision": 0})
        with pytest.raises(ToolError, match="editable"):
            await client.call_tool("add_component", {**args, "revision": 1})
        group = {
            "title": "Architecture",
            "pages": [
                {"title": title, "blocks": [{"component": "Summary"}]}
                for title in ("First", "Second")
            ],
        }
        await client.call_tool("save_group", {"revision": 1, "group": group})
        await client.call_tool(
            "open_page", {"revision": 2, "title": "Architecture", "page": 1}
        )
        await client.call_tool("filter_stack", {"revision": 3, "layer": "Protocols"})
        add = {"block": card.block.model_dump()}
        with pytest.raises(ToolError, match="changed"):
            await client.call_tool("add_component", {**add, "revision": 3})
        response = await client.call_tool("add_component", {**add, "revision": 4})
        view = Snapshot.model_validate(response.structured_content)
        assert view.page == 1 and view.agent_label == "Terra"
        assert view.destinations == {"Architecture": ["First", "Second"]}
        assert view.group and view.surface
        assert view.group.pages[1].blocks[-1] == card.block
        data = view.surface.model_dump(by_alias=True)["createSurface"]["dataModel"]
        assert data["stack"]["layer"] == "Protocols"
        assert data["scope1"]["layer"] == "Web"
        with pytest.raises(ToolError, match="already"):
            await client.call_tool("add_component", {**add, "revision": 5})
        await client.call_tool(
            "filter_stack", {"revision": 5, "layer": "Python", "scope": 1}
        )
        await client.call_tool(
            "select_technology", {"revision": 6, "name": "FastAPI", "scope": 1}
        )
        assert store.read().layer == "Protocols"
        assert store.read().scope(1) == "Python"
        view.group.pages[1].title = "Renamed"
        await client.call_tool(
            "save_group",
            {
                "revision": 7,
                "group": view.group.model_dump(),
                "replace": "Architecture",
            },
        )
        state = store.read()
        assert state.page == 1 and state.group == view.group
        assert state.scope(1) == "Web"
        assert state.layer == "Protocols"
        await client.call_tool("open_page", {"revision": 8, "title": None})
        with pytest.raises(ToolError, match="already"):
            await client.call_tool(
                "add_component",
                {**add, "revision": 9, "title": "Architecture", "page": 1},
            )
        assert store.read().active is None
        await client.call_tool(
            "add_component",
            {**add, "revision": 9, "title": "Architecture", "page": 0},
        )
        assert store.read().active == "Architecture"
        assert store.read().page == 0
