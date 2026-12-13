"""Restore view context and archived workbenches through the shared tools."""

import asyncio
from pathlib import Path

import pytest
from fastmcp import Client
from fastmcp.exceptions import ToolError

from agent_core.catalog import ASSETS
from agent_core.tools import create_server
from agent_core.workbench import Store


def test_recovery(tmp_path: Path) -> None:
    store = Store(tmp_path / "workspace.db")
    asyncio.run(exercise(store))


async def exercise(store: Store) -> None:
    group = {
        "title": "Review",
        "pages": [
            {
                "title": "Endpoints",
                "blocks": [
                    {"component": "EndpointTable"},
                    {"component": "EndpointTable", "platform": "macOS"},
                ],
            }
        ],
    }
    async with Client(create_server(store, False)) as client:
        await client.call_tool("save_group", {"revision": 0, "group": group})
        await client.call_tool("filter_endpoints", {"revision": 1, "platform": "Linux"})
        await client.call_tool(
            "filter_endpoints", {"revision": 2, "platform": "Windows", "scope": 1}
        )
        selected = await client.call_tool(
            "select_endpoint", {"revision": 3, "name": "LON-006"}
        )
        assert selected.structured_content
        context = selected.structured_content["pageContext"]
        await client.call_tool("open_page", {"revision": 4, "title": ASSETS})
        await client.call_tool(
            "open_page", {"revision": 5, "title": "Review", "context": context}
        )
        state = store.read()
        assert state.platform == "Linux"
        assert state.selected == "LON-006" and state.scope(1) == "Windows"
        with pytest.raises(ToolError):
            await client.call_tool("archive_group", {"revision": 6, "title": ASSETS})
        with pytest.raises(ToolError, match="changed"):
            await client.call_tool("archive_group", {"revision": 5, "title": "Review"})
        await client.call_tool("archive_group", {"revision": 6, "title": "Review"})
        assert store.read().active == ASSETS
        assert not store.read().saved
    async with Client(create_server(store, False)) as client:
        read = await client.call_tool("read_console")
        assert read.structured_content and read.structured_content["archived"] == [
            "Review"
        ]
        with pytest.raises(ToolError, match="archived"):
            await client.call_tool("save_group", {"revision": 7, "group": group})
        await client.call_tool("restore_group", {"revision": 7, "title": "Review"})
        assert store.read().active == "Review"
        assert store.read().saved == state.saved
        assert not store.read().archived
        await client.call_tool(
            "open_page",
            {
                "revision": 8,
                "title": "Review",
                "context": {**context, "layout": "outdated"},
            },
        )
        restored = store.read()
        assert restored.platform == "All"
        assert restored.selected is None and restored.scope(1) == "macOS"
