"""Check MCP-discovered operations against live reports and stored data."""

import asyncio
from pathlib import Path

import pytest
from fastmcp import Client
from fastmcp.exceptions import ToolError

from agent_core.catalog import REPORTS
from agent_core.tools import create_server
from agent_core.workbench import Store


def test_environment(tmp_path: Path) -> None:
    path = tmp_path / "workspace.db"
    asyncio.run(exercise(Store(path)))
    state = Store(path).read()
    assert state.revision == 4
    assert state.reports["Alert Triage"].rows[2][-2:] == ["Low", "Resolved"]
    assert state.reports["Incident Response"].rows[0][-2:] == ["Security", "Monitoring"]
    assert state.reports["Client Configuration"].rows[0][-2:] == ["Preview", "20"]
    assert REPORTS["Client Configuration"].rows[0][-2:] == ["Stable", "15"]
    assert "15 → 20" in state.recent[-1].text
    assert state.recent[-1].actor == "person"


async def exercise(store: Store) -> None:
    async with Client(create_server(store, False)) as client:
        tools = {t.name: t for t in await client.list_tools()}
        tool = tools["update_client_profile"]
        assert tool.meta and tool.meta["agent-core/form"]["key"] == "profile"
        properties = tool.input_schema["properties"]
        assert properties["channel"]["enum"] == ["Stable", "Preview"]
        assert properties["minutes"]["minimum"] == 5
        assert properties["minutes"]["maximum"] == 120

        await client.call_tool(
            "triage_alert",
            {
                "revision": 0,
                "device": "LON-011",
                "priority": "Low",
                "state": "Resolved",
            },
        )
        await client.call_tool(
            "update_case",
            {
                "revision": 1,
                "case": "IR-104",
                "owner": "Security",
                "state": "Monitoring",
            },
        )
        await client.call_tool(
            "open_page", {"revision": 2, "title": "Client Configuration"}
        )
        args = {"revision": 3, "profile": "Office", "channel": "Preview", "minutes": 20}
        with pytest.raises(ToolError):
            await client.call_tool(tool.name, {**args, "minutes": 121})
        with pytest.raises(ToolError):
            await client.call_tool(tool.name, {**args, "profile": "Unknown"})
        with pytest.raises(ToolError, match="changed"):
            await client.call_tool(tool.name, {**args, "revision": 2})
        result = (await client.call_tool(tool.name, args)).structured_content
        assert result and result["locked"]
        model = result["surface"]["createSurface"]["dataModel"]["records0"]
        assert model["revision"] == 4 and model["rows"][0][-1] == "20"
        card = await client.call_tool(
            "render_inline",
            {"block": {"component": "Records", "dataset": "Client Configuration"}},
        )
        assert card.structured_content
        data = card.structured_content["surface"]["createSurface"]["dataModel"]
        assert data["records0"]["rows"] == model["rows"]
        assert data["records0"].get("revision") is None
