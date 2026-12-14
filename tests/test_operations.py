"""Check MCP-discovered demo operations against live reports and stored data."""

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
    assert state.reports["Demo Walkthroughs"].rows[1][-2:] == [
        "Assistant",
        "Explored",
    ]
    assert state.reports["Testing & Evals"].rows[0][-2:] == [
        "Pydantic Evals",
        "Verified",
    ]
    assert state.reports["Sync & Polling Sandbox"].rows[1][-2:] == ["Manual", "15"]
    assert REPORTS["Sync & Polling Sandbox"].rows[1][-2:] == ["Auto", "4"]
    assert "4 → 15" in state.recent[-1].text
    assert state.recent[-1].actor == "person"


async def exercise(store: Store) -> None:
    async with Client(create_server(store, False)) as client:
        tools = {t.name: t for t in await client.list_tools()}
        tool = tools["update_sync_demo"]
        assert tool.meta and tool.meta["agent-core/form"]["key"] == "channel"
        properties = tool.input_schema["properties"]
        assert properties["mode"]["enum"] == ["Auto", "On focus", "Manual"]
        assert properties["seconds"]["minimum"] == 1
        assert properties["seconds"]["maximum"] == 60

        await client.call_tool(
            "update_demo_status",
            {
                "revision": 0,
                "demo": "Inline preview",
                "focus": "Assistant",
                "status": "Explored",
            },
        )
        await client.call_tool(
            "update_eval_scenario",
            {
                "revision": 1,
                "scenario": "EVAL-01",
                "runner": "Pydantic Evals",
                "state": "Verified",
            },
        )
        await client.call_tool(
            "open_page", {"revision": 2, "title": "Sync & Polling Sandbox"}
        )
        args = {
            "revision": 3,
            "channel": "Active thread",
            "mode": "Manual",
            "seconds": 15,
        }
        with pytest.raises(ToolError):
            await client.call_tool(tool.name, {**args, "seconds": 61})
        with pytest.raises(ToolError):
            await client.call_tool(tool.name, {**args, "channel": "Unknown"})
        with pytest.raises(ToolError, match="changed"):
            await client.call_tool(tool.name, {**args, "revision": 2})
        result = (await client.call_tool(tool.name, args)).structured_content
        assert result and result["locked"]
        model = result["surface"]["createSurface"]["dataModel"]["records1"]
        assert model["revision"] == 4 and model["rows"][1][-1] == "15"
        card = await client.call_tool(
            "render_inline",
            {"block": {"component": "Records", "dataset": "Sync & Polling Sandbox"}},
        )
        assert card.structured_content
        data = card.structured_content["surface"]["createSurface"]["dataModel"]
        assert data["records0"]["rows"] == model["rows"]
        assert data["records0"].get("revision") is None
