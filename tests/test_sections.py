"""Exercise every built-in tech-showcase group through the shared MCP tools."""

import asyncio
from pathlib import Path

import pytest
from fastmcp import Client
from fastmcp.exceptions import ToolError

from agent_core.catalog import OVERVIEW, REPORTS
from agent_core.surface import Snapshot
from agent_core.tools import create_server
from agent_core.workbench import Activity, Store, Workspace


def test_catalog(tmp_path: Path) -> None:
    store = Store(tmp_path / "workspace.db")
    asyncio.run(visit(store))
    assert Workspace.model_validate({"active": "Inventory"}).active == OVERVIEW
    assert (
        Activity.model_validate({"seq": 1, "actor": "assistant", "text": "x"}).actor
        == "agent"
    )
    migrated = Workspace.model_validate(
        {
            "active": "Asset Inventory & Visibility",
            "platform": "Linux",
            "filters": {"0": "macOS"},
            "reports": {"Alert Triage": {"title": "Old", "columns": [], "rows": []}},
            "saved": {
                "Legacy bench": {
                    "version": 1,
                    "title": "Legacy bench",
                    "pages": [
                        {
                            "title": "Overview",
                            "blocks": [
                                {
                                    "component": "Platforms",
                                    "notify": "stage",
                                    "platform": None,
                                    "text": "",
                                },
                                {
                                    "component": "EndpointTable",
                                    "notify": "stage",
                                    "platform": "Linux",
                                    "text": "",
                                },
                                {
                                    "component": "Records",
                                    "dataset": "Platform Configuration",
                                    "notify": "stage",
                                    "platform": None,
                                    "text": "",
                                },
                            ],
                        }
                    ],
                }
            },
            "archived": {
                "Old scratch": {
                    "version": 1,
                    "title": "Old scratch",
                    "pages": [
                        {
                            "title": "Overview",
                            "blocks": [
                                {
                                    "component": "EndpointTable",
                                    "notify": "stage",
                                    "platform": "Windows",
                                    "text": "",
                                }
                            ],
                        }
                    ],
                }
            },
        }
    )
    assert migrated.active == OVERVIEW
    assert migrated.layer == "All"
    assert migrated.filters == {}
    assert migrated.reports == {}
    assert [b.component for b in migrated.saved["Legacy bench"].pages[0].blocks] == [
        "Layers",
        "StackTable",
        "Note",
    ]
    assert migrated.archived["Old scratch"].pages[0].blocks[0].component == "StackTable"
    assert store.read().active == "Saved showcase"


async def visit(store: Store) -> None:
    async with Client(create_server(store, False)) as client:
        result = await client.call_tool("read_console")
        initial = Snapshot.model_validate(result.structured_content)
        assert list(initial.sections) == [
            "Protocols & Streaming",
            "UI & Web Platform",
            "Agent & Backend",
            "Demos & Tooling",
        ]
        assert initial.datasets == list(REPORTS)
        assert all(len(names) == 3 for names in initial.sections.values())
        assert [
            name for names in initial.sections.values() for name in names
        ] == initial.groups
        for i, name in enumerate(initial.groups):
            opened = await client.call_tool("open_page", {"revision": i, "title": name})
            page = Snapshot.model_validate(opened.structured_content)
            assert page.locked and page.group and page.group.title == name
            assert page.surface and not page.destinations
            first_block = page.group.pages[0].blocks[0]
            assert first_block.component == "Note" and first_block.text
            if name != OVERVIEW:
                assert page.surface.model_dump(by_alias=True)["createSurface"][
                    "dataModel"
                ]["records1"]["rows"]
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
        group.title = "Saved showcase"
        result = await client.call_tool(
            "save_group", {"revision": 12, "group": group.model_dump()}
        )
        custom = Snapshot.model_validate(result.structured_content)
        assert not custom.locked and list(custom.destinations) == ["Saved showcase"]
        assert custom.group == group
