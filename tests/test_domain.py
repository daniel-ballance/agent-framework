"""The built-in subject: every page opens and every reference resolves."""

import asyncio
import json
import re
from collections.abc import Callable, Iterator, Mapping
from pathlib import Path
from typing import Any, override

import pytest
from fastmcp import Client
from fastmcp.exceptions import ToolError

from agent_core.definitions import Block
from agent_core.domain.bets import ALL_BETS, BETS, LEDGERS
from agent_core.domain.datasets import REPORTS, Report
from agent_core.domain.flows import FLOWS
from agent_core.domain.ladder import ALL_LEVELS, LADDERS, RUNGS
from agent_core.domain.pages import BUILT_INS, HOME, SECTIONS
from agent_core.domain.prose import ROOT, excerpt, prose
from agent_core.domain.sources import SOURCES
from agent_core.domain.stack import TECHNOLOGIES
from agent_core.export_contract import CONTRACT, contract
from agent_core.levels import NEEDS
from agent_core.surface import Snapshot, preview
from agent_core.tools import create_server
from agent_core.workspace import Store, Workspace


def test_built_ins_open_locked(tmp_path: Path) -> None:
    store = Store(tmp_path / "workspace.db")
    asyncio.run(visit(store))
    assert store.read().active == "Saved copy"


async def visit(store: Store) -> None:
    async with Client(create_server(store, False)) as client:
        result = await client.call_tool("read_console")
        view = Snapshot.model_validate(result.structured_content)
        assert view.group and view.group.title == view.home == HOME
        listed = [name for section in view.sections for name in section.groups]
        assert listed == view.groups == list(BUILT_INS)
        assert view.sources["Records"] == list(REPORTS)
        revision = 0
        for name, pages in view.built_ins.items():
            for index, title in enumerate(pages):
                opened = await client.call_tool(
                    "open_page", {"revision": revision, "title": name, "page": index}
                )
                revision += 1
                page = Snapshot.model_validate(opened.structured_content)
                assert page.locked and page.surface and page.group
                assert page.group.pages[index].title == title
                assert page.group.pages[index].blocks
            with pytest.raises(ToolError, match="locked"):
                await client.call_tool(
                    "save_group",
                    {
                        "revision": revision,
                        "group": BUILT_INS[name].model_dump(),
                        "replace": name,
                    },
                )
        copy = BUILT_INS[HOME].model_copy(update={"title": "Saved copy"})
        result = await client.call_tool(
            "save_group", {"revision": revision, "group": copy.model_dump()}
        )
        custom = Snapshot.model_validate(result.structured_content)
        assert not custom.locked and list(custom.destinations) == ["Saved copy"]
        assert custom.group == copy


def test_content_references_resolve() -> None:
    for name, report in REPORTS.items():
        assert all(len(row) == len(report.columns) for row in report.rows), name
        keys = [row[0] for row in report.rows]
        assert len(keys) == len(set(keys)), name
    # A bet is only a bet with its price attached: every part must be filled in.
    assert [bet.number for bet in BETS] == list(range(1, len(BETS) + 1))
    assert LEDGERS[ALL_BETS].bets == BETS
    for bet in BETS:
        assert LEDGERS[bet.title].bets == [bet]
        prose_parts = [bet.area, bet.claim, bet.objection, bet.answer, bet.wrong_if]
        assert all(prose_parts) and bet.buys and bet.costs, bet.title
        assert 0 <= bet.page < len(BUILT_INS[bet.workbench].pages), bet.title
        assert all((ROOT / path).exists() for path in bet.proof), bet.title
    titles = {bet.title for bet in BETS}
    assert [rung.number for rung in RUNGS] == [0, 1, 2, 3]
    assert LADDERS[ALL_LEVELS].rungs == RUNGS
    for rung in RUNGS:
        written = [rung.name, rung.summary, rung.forces, rung.without, rung.try_it]
        assert all(written) and rung.builds and rung.gap, rung.name
        assert set(rung.bets) <= titles, rung.name
        assert all((ROOT / path).exists() for path in rung.proof), rung.name
    for name, flow in FLOWS.items():
        assert flow.title == name and flow.caption
        for track in flow.tracks:
            for step in track.steps:
                assert step.title and step.detail
                assert (ROOT / step.where).exists(), f"{name}: {step.where}"
    assert all((ROOT / row["where"]).exists() for row in TECHNOLOGIES)
    assert SECTIONS[0].groups[0] == HOME
    for name, group in BUILT_INS.items():
        for page in group.pages:
            for block in page.blocks:
                where = f"{name} / {page.title}"
                # An excerpt whose anchor has gone degrades to a "See" pointer.
                assert "\nSee `" not in f"\n{block.text}", where
                # Notes have **bold** but no *italic*; a lone asterisk shows as typed.
                written = re.sub(r"```.*?```|`[^`\n]+`", "", block.text, flags=re.S)
                assert "*" not in written.replace("**", ""), where


def test_prose_helpers() -> None:
    assert prose("One\n  two\n\n## Head\nbody\n- a\n  b\n> c\n  d") == (
        "One two\n\n## Head\nbody\n- a b\n> c d"
    )
    quoted = excerpt("src/agent_core/console.py", "def read(", "return snapshot")
    assert quoted.startswith("```src/agent_core/console.py\ndef read(self)")
    assert quoted.endswith("```")
    assert excerpt("src/agent_core/console.py", "no such line", "x").startswith("See")


def test_definitions_advertise_and_enforce_sources() -> None:
    names = Block.model_json_schema()["properties"]["dataset"]["anyOf"][0]["enum"]
    assert "All bets" in names and "Recipes" in names
    with pytest.raises(ValueError, match="does not take"):
        Block(component="Note", dataset="Recipes")
    with pytest.raises(ValueError, match="Choose a dataset"):
        Block(component="Flow", dataset="Recipes")
    assert Block(component="Flow", dataset="One write").dataset == "One write"


def test_workspace_survives_domain_changes() -> None:
    stale = {"component": "Records", "dataset": "Retired table"}
    loaded = Workspace.model_validate(
        {
            "active": "A removed built-in",
            "page": 3,
            "layer": "Linux",
            "filters": {"0": "macOS", "1": "Web"},
            "reports": {
                "Retired table": {"title": "x", "columns": [], "rows": []},
                "Recipes": {"title": "x", "columns": ["Old", "Shape"], "rows": []},
                "Sync Channels": REPORTS["Sync Channels"].model_dump(),
            },
            "saved": {
                "Mine": {
                    "title": "Mine",
                    "pages": [
                        {"title": "One", "blocks": [stale, {"component": "Summary"}]}
                    ],
                }
            },
        }
    )
    assert (loaded.active, loaded.page, loaded.layer) == (HOME, 0, "All")
    assert loaded.filters == {} and list(loaded.reports) == ["Sync Channels"]
    blocks = loaded.saved["Mine"].pages[0].blocks
    assert [b.component for b in blocks] == ["Note", "Summary"]
    assert "no longer available" in blocks[0].text
    assert Workspace.model_validate({"active": HOME, "page": 9}).page == 0


class Fetched(Mapping[str, Report]):
    """A source that asks another system for its rows each time a page is built.

    This is the shape to copy when a table should come from your own backend:
    the names are fixed, the contents are loaded on read. Cache inside ``load``
    if the backend is slow, because open pages are re-read every few seconds.
    """

    def __init__(self, load: dict[str, Callable[[], Report]]) -> None:
        self.load = load

    @override
    def __getitem__(self, name: str) -> Report:
        return self.load[name]()

    @override
    def __iter__(self) -> Iterator[str]:
        return iter(self.load)

    @override
    def __len__(self) -> int:
        return len(self.load)

    @override
    def __contains__(self, name: object) -> bool:
        # Checking a name must not cost a fetch.
        return name in self.load


def test_a_source_can_fetch_when_read(monkeypatch: pytest.MonkeyPatch) -> None:
    fetches: list[int] = []

    def tickets() -> Report:
        fetches.append(len(fetches) + 1)
        rows = [[f"T-{fetches[-1]}", "Open"]]
        return Report(title="Open tickets", columns=["Ticket", "State"], rows=rows)

    monkeypatch.setitem(SOURCES, "Records", Fetched({"Tickets": tickets}))
    block = Block(component="Records", dataset="Tickets")
    assert fetches == []
    for expected in ("T-1", "T-2"):
        data = preview(block, None).surface.create_surface.data_model or {}
        assert data["data0"]["rows"] == [[expected, "Open"]]
    with pytest.raises(ValueError, match="Choose a dataset"):
        Block(component="Records", dataset="MCP Form Demos")


def test_every_tool_declares_one_level_and_the_content_agrees(tmp_path: Path) -> None:
    server = create_server(Store(tmp_path / "w.db"), True)

    @server.tool(tags={"observe", "person"}, annotations={"readOnlyHint": True})
    def additional_read() -> Report:
        """An extension not mentioned in the built-in pages."""
        return REPORTS["MCP Form Demos"]

    async def discover() -> None:
        async with Client(server) as client:

            async def data(component: str, dataset: str) -> dict[str, Any]:
                result = await client.call_tool(
                    "render_inline",
                    {"block": {"component": component, "dataset": dataset}},
                )
                assert result.structured_content
                return result.structured_content["surface"]["createSurface"][
                    "dataModel"
                ]["data0"]

            tools = {tool.name: tool for tool in await client.list_tools()}
            table = {
                row[0]: row for row in (await data("Records", "Tools by Level"))["rows"]
            }
            directory = (await data("Records", "MCP Tool Registry"))["rows"]
            rungs = (await data("Ladder", ALL_LEVELS))["rungs"]
            assert "additional_read" in table
            assert set(table) == set(tools) == {row[0] for row in directory}
            assert not RUNGS[0].unlocks
            assert sum(len(rung["unlocks"]) for rung in rungs) == len(tools)
            for tool in await server.list_tools():
                (tag,) = tool.tags & set(NEEDS)
                needed = NEEDS[tag]
                assert table[tool.name][1:3] == [
                    f"Level {int(needed)}",
                    tag.capitalize(),
                ]
                assert tool.name in rungs[needed]["unlocks"]
                assert (tool.name in rungs[needed]["person_only"]) == (
                    "person" in tool.tags
                )
            for name, _, args, description in directory:
                tool = tools[name]
                assert args == (
                    ", ".join(tool.input_schema.get("required", [])) or "None"
                )
                assert description == " ".join((tool.description or "").split())

    asyncio.run(discover())
    # A request's discovered tools must not leak to the next server or task.
    assert all(not rung.unlocks and not rung.person_only for rung in RUNGS)


def test_legacy_blocks_survive_a_real_workspace_round_trip(tmp_path: Path) -> None:
    import sqlite3
    from contextlib import closing

    from agent_core.definitions import Group
    from agent_core.workspace import WORKSPACE_TABLE

    raw = (Path(__file__).parent / "fixtures/legacy-workspace.json").read_text()
    store = Store(tmp_path / "legacy.db")
    with closing(sqlite3.connect(store.path)) as db, db:
        db.execute(WORKSPACE_TABLE)
        db.execute("INSERT INTO workspace VALUES(1, ?)", (raw,))
    loaded = store.read()
    assert loaded.revision == 7
    blocks = loaded.saved["Legacy bench"].pages[0].blocks
    assert [block.component for block in blocks] == ["Layers", "StackTable", "Note"]
    assert blocks[1].notify == "wake" and blocks[1].layer is None
    old = loaded.archived["Old scratch"].pages[0].blocks
    assert old[0].component == "StackTable" and old[1].layer == "Web"
    saved = store.transact(7, lambda ws: ws.navigate("Legacy bench", 0))
    assert Store(store.path).read() == saved
    assert saved.saved == loaded.saved and saved.archived == loaded.archived
    with pytest.raises(ValueError):
        Group.model_validate(json.loads(raw)["saved"]["Legacy bench"])


def test_shared_contract_matches_registered_mcp_and_models(tmp_path: Path) -> None:
    actual = asyncio.run(contract(Store(tmp_path / "contract.db")))
    assert json.loads(CONTRACT.read_text()) == actual, "Run make generate-contract"
