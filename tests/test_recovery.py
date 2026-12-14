"""Restore view context and archived workbenches through the shared tools."""

import asyncio
from pathlib import Path

import pytest
from fastmcp import Client
from fastmcp.exceptions import ToolError

from agent_core.catalog import OVERVIEW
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
                "title": "Catalog",
                "blocks": [
                    {"component": "StackTable"},
                    {"component": "StackTable", "layer": "Python"},
                ],
            }
        ],
    }
    async with Client(create_server(store, False)) as client:
        await client.call_tool("save_group", {"revision": 0, "group": group})
        await client.call_tool("filter_stack", {"revision": 1, "layer": "Web"})
        await client.call_tool(
            "filter_stack", {"revision": 2, "layer": "Protocols", "scope": 1}
        )
        selected = await client.call_tool(
            "select_technology", {"revision": 3, "name": "React 19"}
        )
        assert selected.structured_content
        context = selected.structured_content["pageContext"]
        await client.call_tool("open_page", {"revision": 4, "title": OVERVIEW})
        await client.call_tool(
            "open_page", {"revision": 5, "title": "Review", "context": context}
        )
        state = store.read()
        assert state.layer == "Web"
        assert state.selected == "React 19" and state.scope(1) == "Protocols"
        with pytest.raises(ToolError):
            await client.call_tool("archive_group", {"revision": 6, "title": OVERVIEW})
        with pytest.raises(ToolError, match="changed"):
            await client.call_tool("archive_group", {"revision": 5, "title": "Review"})
        await client.call_tool("archive_group", {"revision": 6, "title": "Review"})
        assert store.read().active == OVERVIEW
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
        assert restored.layer == "All"
        assert restored.selected is None and restored.scope(1) == "Python"
