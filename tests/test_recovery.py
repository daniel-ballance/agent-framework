"""Restore view context and archived workbenches through the shared tools."""

import asyncio
from pathlib import Path

import pytest
from fastmcp import Client
from fastmcp.exceptions import ToolError

from agent_core.definitions import Group
from agent_core.domain.pages import HOME
from agent_core.tools import create_server
from agent_core.workspace import Store, Workspace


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
        await client.call_tool("open_page", {"revision": 4, "title": HOME})
        await client.call_tool(
            "open_page", {"revision": 5, "title": "Review", "context": context}
        )
        state = store.read()
        assert state.layer == "Web"
        assert state.selected == "React 19" and state.scope(1) == "Protocols"
        with pytest.raises(ToolError):
            await client.call_tool("archive_group", {"revision": 6, "title": HOME})
        with pytest.raises(ToolError, match="changed"):
            await client.call_tool("filter_stack", {"revision": 5, "layer": "Web"})
        # Review last changed at revision 1. Reopening it since does not count.
        await client.call_tool("archive_group", {"revision": 5, "title": "Review"})
        assert store.read().active == HOME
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


def workbench(title: str, *components: str) -> dict[str, object]:
    blocks = [{"component": component} for component in components]
    return {"title": title, "pages": [{"title": "Overview", "blocks": blocks}]}


def test_a_layout_edit_checks_its_own_workbench(tmp_path: Path) -> None:
    store = Store(tmp_path / "workspace.db")
    asyncio.run(collide(store))
    # A document saved before workbenches were versioned counts as just changed.
    old = store.read().model_dump(mode="json", exclude={"group_revisions"})
    assert set(Workspace.model_validate(old).group_revisions.values()) == {
        old["revision"]
    }


async def collide(store: Store) -> None:
    async with Client(create_server(store, False)) as client:
        review = workbench("Review", "Summary")
        notes = workbench("Notes", "Summary")
        await client.call_tool("save_group", {"revision": 0, "group": review})
        await client.call_tool("save_group", {"revision": 1, "group": notes})
        # Someone else filters, then edits Notes. This caller still holds 2.
        await client.call_tool("filter_stack", {"revision": 2, "layer": "Web"})
        edited = workbench("Notes", "Summary", "Layers")
        await client.call_tool(
            "save_group", {"revision": 3, "group": edited, "replace": "Notes"}
        )
        # Nobody touched Review, so the rename is not refused.
        renamed = workbench("Handover", "Summary")
        await client.call_tool(
            "save_group", {"revision": 2, "group": renamed, "replace": "Review"}
        )
        assert list(store.read().saved) == ["Notes", "Handover"]
        # Notes moved on at revision 4. Nothing read before then may change it.
        table = {"component": "StackTable"}
        for tool, stale in (
            ("save_group", {"group": notes, "replace": "Notes"}),
            ("add_component", {"block": table, "title": "Notes"}),
            ("archive_group", {"title": "Notes"}),
            # A filter is not a layout edit. It still needs the latest revision.
            ("filter_stack", {"layer": "Python"}),
        ):
            with pytest.raises(ToolError, match="changed"):
                await client.call_tool(tool, {"revision": 3, **stale})
        with pytest.raises(ToolError, match="changed"):
            await client.call_tool("archive_group", {"revision": 6, "title": "Notes"})
        assert store.read().saved["Notes"] == Group.model_validate(edited)
        # Each of these read after the last change to the workbench it edits.
        await client.call_tool(
            "add_component", {"revision": 4, "block": table, "title": "Notes"}
        )
        await client.call_tool("archive_group", {"revision": 5, "title": "Handover"})
        await client.call_tool("restore_group", {"revision": 7, "title": "Handover"})
        await client.call_tool("archive_group", {"revision": 8, "title": "Handover"})
        await client.call_tool("delete_group", {"revision": 9, "title": "Handover"})
        state = store.read()
        assert state.revision == 10 and list(state.saved) == ["Notes"]
        assert [block.component for block in state.saved["Notes"].pages[0].blocks] == [
            "Summary",
            "Layers",
            "StackTable",
        ]
