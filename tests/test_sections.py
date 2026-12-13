"""Exercise every built-in group through the same public tools as the browser."""

import asyncio
from pathlib import Path

import pytest
from fastmcp import Client
from fastmcp.exceptions import ToolError

from agent_core.catalog import ASSETS
from agent_core.surface import Snapshot
from agent_core.tools import create_server
from agent_core.workbench import Store, Workspace


def test_catalog(tmp_path: Path) -> None:
    store = Store(tmp_path / "workspace.db")
    asyncio.run(visit(store))
    assert Workspace.model_validate({"active": "Inventory"}).active == ASSETS
    assert store.read().active == "Saved report"


async def visit(store: Store) -> None:
    async with Client(create_server(store, False)) as client:
        result = await client.call_tool("read_console")
        initial = Snapshot.model_validate(result.structured_content)
        assert list(initial.sections) == [
            "Endpoint Management",
            "Exposure Management",
            "Security Operations",
            "Platform Management",
        ]
        assert initial.datasets == initial.groups[1:]
        assert all(len(names) == 3 for names in initial.sections.values())
        assert [
            name for names in initial.sections.values() for name in names
        ] == initial.groups
        for i, name in enumerate(initial.groups):
            opened = await client.call_tool("open_page", {"revision": i, "title": name})
            page = Snapshot.model_validate(opened.structured_content)
            assert page.locked and page.group and page.group.title == name
            assert page.surface and not page.destinations
            if name != ASSETS:
                assert page.surface.model_dump(by_alias=True)["createSurface"][
                    "dataModel"
                ]["records0"]["rows"]
            with pytest.raises(ToolError, match="locked"):
                await client.call_tool(
                    "save_group",
                    {
                        "revision": i + 1,
                        "group": page.group.model_dump(),
                        "replace": name,
                    },
                )
        group = store.read().group
        assert group
        group.title = "Saved report"
        result = await client.call_tool(
            "save_group", {"revision": 12, "group": group.model_dump()}
        )
        custom = Snapshot.model_validate(result.structured_content)
        assert not custom.locked and list(custom.destinations) == ["Saved report"]
        assert custom.group == group
