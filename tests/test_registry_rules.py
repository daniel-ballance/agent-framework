"""Regression cases for saved conditions written before MCP discovery."""

import asyncio
import hashlib
import json
import sqlite3
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from fastmcp import Client
from pydantic import ValidationError

from agent_core.automation_log import AutomationLog, Claim
from agent_core.automation_runs import Worker
from agent_core.automations import Automation, Condition, Interval, Rule
from agent_core.domain.registry_v1 import LEVELS, REGISTRY, old_registry
from agent_core.tools import create_server
from agent_core.workspace import Store, Workspace

NOW = datetime(2026, 12, 1, tzinfo=UTC)


def watch(rule: Rule, *, dataset: str = REGISTRY, threshold: int = 1) -> Automation:
    return Automation(
        title="Registry changes",
        schedule=Interval(every_seconds=60),
        condition=Condition(dataset=dataset, where=[rule], at_least=threshold),
        prompt="Report the matching tools.",
        enabled=True,
        saved_at=4,
    )


def document(item: Automation) -> str:
    return json.dumps({"revision": 4, "automations": {item.title: item.model_dump()}})


def install(store: Store, item: Automation) -> None:
    store.read()
    with sqlite3.connect(store.path) as db:
        db.execute("INSERT INTO workspace VALUES (1, ?)", (document(item),))


def test_old_cells_become_stable_tool_keys() -> None:
    # Both names and prose were user-selectable in the original row filters.
    former = old_registry()
    assert len(former.groups) == 10
    assert len(former.descriptions) == 46
    for label, (tools, contract) in former.groups.items():
        for column, value in (
            ("Group", label),
            ("Contract", contract),
            ("Tools", tools),
        ):
            # The old conversation row exceeded the 120-character filter limit.
            # People could target it with a prefix.
            item = watch(
                Rule(
                    column=column,
                    op="equals" if len(value) <= 120 else "starts_with",
                    value=value[:120],
                )
            )
            state = Workspace.model_validate_json(document(item))
            updated = state.automations[item.title]
            (rule,) = updated.condition.where
            assert rule.column == "Tools"
            keys = rule.value if isinstance(rule.value, list) else [rule.value]
            assert keys == tools.split(", ")
            assert Workspace.model_validate_json(state.model_dump_json()) == state
    for text, tool in former.descriptions.items():
        item = watch(
            Rule(column="What it does", op="equals", value=text), dataset=LEVELS
        )
        updated = Workspace.model_validate_json(document(item)).automations[item.title]
        assert updated.condition.where == [Rule(column="Tool", op="in", value=[tool])]


def test_original_matches_are_scoped_and_current_rules_stay_live() -> None:
    item = watch(Rule(column="Group", op="not_equals", value="Read"))
    state = Workspace.model_validate_json(document(item))
    (rule,) = state.automations[item.title].condition.where
    assert rule.holds("open_page") and rule.holds("filter_stack")
    assert not rule.holds("read_console") and not rule.holds("render_inline")
    assert Workspace.model_validate_json(state.model_dump_json()) == state

    # The old prefix selected two groups. The current prefix selects an audience.
    prefix = watch(Rule(column="Group", op="starts_with", value="A"))
    migrated = Workspace.model_validate_json(document(prefix))
    (rule,) = migrated.automations[prefix.title].condition.where
    assert rule.holds("save_automation") and rule.holds("save_group")
    assert not rule.holds("read_console")
    current = Workspace()
    current.keep_automation(prefix, None)
    current = Workspace.model_validate_json(current.model_dump_json())
    assert current.automations[prefix.title].condition == prefix.condition
    assert not current.registry_upgrades
    with pytest.raises(ValidationError, match="at most 16"):
        watch(
            Rule(column="State", op="in", value=["Queued"] * 17),
            dataset="Testing & Evals",
        )


def test_page_clock_and_resave_preserve_the_original_threshold(tmp_path: Path) -> None:
    item = watch(Rule(column="Group", op="equals", value="Collection"), threshold=2)
    store = Store(tmp_path / "legacy.db")
    install(store, item)
    server = create_server(store, True)
    sent: list[Claim] = []

    async def record(claim: Claim) -> str:
        sent.append(claim)
        return "report"

    work = Worker(store, AutomationLog(store.path), record, lambda: NOW, server)

    async def exercise() -> None:
        async with Client(server) as client:
            directory = await client.call_tool("list_automations")
            assert directory.structured_content is not None
            (entry,) = directory.structured_content["automations"]
            assert set(entry["matching"]) == {"filter_stack", "select_technology"}
            assert "2 original groups" in entry["summary"]
            assert entry["automation"]["condition"]["where"][0]["column"] == "Tools"
            assert await work.tick() is None
            assert store.read().revision == 4
            with sqlite3.connect(store.path) as db:
                assert db.execute("SELECT body FROM workspace").fetchone() == (
                    document(item),
                )
            await client.call_tool("open_page", {"revision": 4, "title": "The Bets"})
            assert await work.tick() is None
            saved = store.read()
            assert saved.automations[item.title].saved_at == 4
            assert len(saved.recent) == 1 and not sent
            # Editing the filter to select two old groups makes it eligible.
            updated = watch(
                Rule(column="Group", op="in", value=["Read", "Collection"]), threshold=2
            )
            await client.call_tool(
                "save_automation",
                {
                    "automation": updated.model_dump(),
                    "replace": item.title,
                    "revision": 5,
                },
            )
            claim = await work.tick()
            assert claim and set(claim.fresh) == {
                "read_console",
                "render_inline",
                "filter_stack",
                "select_technology",
            }
            assert len(sent) == 1

    asyncio.run(exercise())


def test_already_reported_groups_are_not_sent_again(tmp_path: Path) -> None:
    item = watch(
        Rule(
            column="Contract",
            op="equals",
            value="Read-only. Return the snapshot or a preview card.",
        )
    )
    store = Store(tmp_path / "already-handled.db")
    install(store, item)
    log = AutomationLog(store.path)
    log.read()
    old_hash = hashlib.sha256(item.model_dump_json().encode()).hexdigest()
    with sqlite3.connect(store.path) as db:
        db.execute(
            "INSERT INTO automation_state VALUES (?, ?, ?, ?, ?, 0, 0)",
            (item.title, old_hash, NOW.timestamp() + 60, NOW.timestamp(), '["Read"]'),
        )

    async def unexpected(claim: Claim) -> str:
        pytest.fail(f"A reported group was replayed: {claim.fresh}")

    async def exercise() -> None:
        now = NOW
        work = Worker(store, log, unexpected, lambda: now, create_server(store, True))
        assert await work.tick() is None
        assert log.read().status[item.title].next_check == NOW + timedelta(seconds=60)
        for _ in range(2):
            now += timedelta(seconds=61)
            assert await work.tick() is None
        assert log.history() == [] and store.read().revision == 4

    asyncio.run(exercise())


def test_migration_cannot_register_a_missing_tool_or_approve_a_draft(
    tmp_path: Path,
) -> None:
    item = watch(Rule(column="Group", op="equals", value="Collection")).model_copy(
        update={"enabled": False, "awaiting_approval": True}
    )
    store = Store(tmp_path / "waiting.db")
    install(store, item)
    server = create_server(store, True)
    server.local_provider.remove_tool("select_technology")

    async def exercise() -> None:
        async with Client(server) as client:
            directory = await client.call_tool("list_automations")
            assert directory.structured_content is not None
            (entry,) = directory.structured_content["automations"]
            assert entry["matching"] == ["filter_stack"]
            assert entry["automation"]["awaiting_approval"]
            assert not entry["automation"]["enabled"]
            # Replacing the migrated rule returns to ordinary live filtering.
            replacement = watch(
                Rule(column="Group", op="equals", value="Shared · Observe")
            )
            await client.call_tool(
                "save_automation",
                {
                    "automation": replacement.model_dump(),
                    "replace": item.title,
                    "revision": 4,
                },
            )
            state = store.read()
            assert not state.registry_upgrades
            assert state.automations[item.title].condition == replacement.condition

    asyncio.run(exercise())
