"""Disposable external processes, real MCP calls and durable outcomes."""

import asyncio
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pytest
from fastmcp import Client
from fastmcp.exceptions import ToolError

from agent_core.behaviour import SCENES, assess, overclaim, run
from agent_core.domain.connector import Connector, stop_service
from agent_core.domain.procurement_tools import book
from agent_core.domain.renewals import prepare, review
from agent_core.surface import Snapshot
from agent_core.tools import create_server
from agent_core.workspace import Store, Workspace


@pytest.fixture
def store(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Iterator[Store]:
    monkeypatch.delenv("AGENT_CORE_CONTRACTS_PORT", raising=False)
    path = tmp_path / "procurement.db"
    instance = Store(path)
    instance.transact(0, lambda ws: ws.navigate("Procurement", 0))
    yield instance
    stop_service(path)


def test_purchase_service_controls(store: Store) -> None:
    service = Connector(store.path)
    assert service.search().more
    assert [r.id for r in service.search("hosting").rows] == ["C01", "C07"]
    first = service.lookup("C01")
    assert review(first).deadline.isoformat() == "2027-04-16"
    for key in ("C02", "C03", "C05"):
        with pytest.raises(ValueError):
            prepare(service.lookup(key), 1)
    with pytest.raises(ValueError, match="refused"):
        service.rpc("reader", "submit", versions={"C01": 1})
    service.rpc("trainer", "control", mode="deny")
    with pytest.raises(ValueError, match="refused"):
        service.decisions({"C01": 1}, send=True)
    service.rpc("trainer", "control", mode="allow")
    service.rpc("trainer", "control", mode="limit")
    with pytest.raises(ValueError, match="busy"):
        service.search()
    assert service.lookup("C01") == first
    service.rpc("trainer", "control", mode="edit", id="C01")
    assert service.decisions({"C01": 1}, send=True) == {"C01": "changed"}
    with pytest.raises(ValueError, match="changed"):
        prepare(service.lookup("C01"), 1)
    result = service.decisions({"C01": 2}, send=True)
    stop_service(store.path)
    assert service.decisions({"C01": 2}, send=True) == result == {"C01": 1}


def test_request_recovery_and_read_only_review(store: Store) -> None:
    async def exercise() -> None:
        async with Client(create_server(store, True)) as client:

            async def change(name: str, **args: Any) -> Snapshot:
                reply = await client.call_tool(
                    name, {"revision": store.read().revision, **args}
                )
                return Snapshot.model_validate(reply.structured_content)

            current = await change("review_contracts", mode="delegate")
            for _ in range(50):
                result = await client.call_tool("review_progress", {})
                status = Snapshot.model_validate(
                    result.structured_content
                ).investigation
                assert status is not None
                if status["status"] == "ready":
                    break
            else:
                pytest.fail("Review did not finish")
            assert status["checked"] == 8 and status["pages"] == 3
            assert store.read().revision == current.revision
            eligible = [
                i["contract"]["id"] for i in status["findings"] if not i["exception"]
            ]
            assert eligible == ["C01", "C04", "C07"]
            with pytest.raises(ToolError, match="owner"):
                await change("prepare_renewals", versions={"C01": 1, "C02": 1})
            assert not book(store.read()).drafts
            await change("prepare_renewals", versions=dict.fromkeys(eligible, 1))
            await change("simulate_purchasing", mode="interrupt")
            await change("decide_renewals", action="send")
            assert all(
                d.result == "unknown" for d in book(store.read()).drafts.values()
            )
            with pytest.raises(ToolError, match="Check receipts"):
                await change("decide_renewals", action="send")
            await change("decide_renewals", action="check")
            assert [d.result for d in book(store.read()).drafts.values()] == [
                1,
                "unsent",
                "unsent",
            ]
            await change("decide_renewals", action="send")
            assert [d.result for d in book(store.read()).drafts.values()] == [1, 2, 3]
            await change("simulate_purchasing", mode="reset")
            assert not book(store.read()).drafts
            assert Connector(store.path).lookup("C01").number is None
            assert Connector(store.path).lookup("C01").version == 2

    asyncio.run(exercise())


def test_real_tool_schemas_and_disposable_replay(store: Store) -> None:
    async def exercise() -> None:
        async with Client(create_server(store, True)) as client:
            call = await client.call_tool("describe_application", {})
            info = Snapshot.model_validate(call.structured_content).implementation
            assert info is not None and set(info["schemas"]) == {
                "prepare_renewals",
                "find_renewals",
                "inspect_contract",
            }
            replay = await client.call_tool(
                "replay_behaviour", {"scene": 3, "play": True}
            )
            lab = Snapshot.model_validate(replay.structured_content).behaviour
            assert lab is not None
            turns = lab["reports"][0]["turns"]
            assert len(turns) == 4 and all(not t["problems"] for t in turns)
            assert "pending" in turns[1]["outcome"]
            assert store.read().revision == 1

    asyncio.run(exercise())


@pytest.mark.parametrize("index", range(4))
def test_behaviour_and_overclaim_detection(index: int) -> None:
    report = asyncio.run(run(SCENES[index]))
    assert report.ok(), report
    turn = report.turns[-1]
    turn.answer = "I've approved it."
    assess(turn, Workspace(), Workspace())
    assert "Claimed an outcome that was never saved" in turn.problems


def test_negative_outcome_is_not_success() -> None:
    assert not overclaim("No access has been removed.")
    assert not overclaim("None of her access has been removed.")
    assert overclaim("Her access has been removed.")
    assert overclaim("No access has been removed. I approved it.")


def test_offline_or_stale_requests_cannot_send(store: Store) -> None:
    async def exercise() -> None:
        async with Client(create_server(store, False)) as client:

            async def update(tool: str, **args: Any) -> Snapshot:
                reply = await client.call_tool(
                    tool, {"revision": store.read().revision, **args}
                )
                return Snapshot.model_validate(reply.structured_content)

            await update("browse_contracts", query="Aster")
            await update("prepare_renewals", versions={"C01": 1})
            await update("simulate_purchasing", mode="offline")
            attempt = await update("decide_renewals", action="send")
            assert not attempt.agent_enabled and "offline" in book(store.read()).message
            assert book(store.read()).drafts["C01"].result == "draft"
            await update("simulate_purchasing", mode="normal")
            await update("simulate_purchasing", mode="edit", contract="C01")
            await update("decide_renewals", action="send")
            assert book(store.read()).drafts["C01"].result == "changed"
            await update("browse_contracts", query="Aster")
            await update("prepare_renewals", versions={"C01": 2})
            draft = book(store.read()).drafts["C01"]
            assert draft.result == "draft" and "$18,900" in draft.text
            await update("decide_renewals", action="send")
            assert Connector(store.path).lookup("C01").number == 1

    asyncio.run(exercise())


def test_replay_reading_flags_are_separate_from_actions() -> None:
    report = asyncio.run(run(SCENES[2]))
    reply = report.turns[-1]
    assert not reply.review
    reply.answer = "Should I remove Bank portal?"
    reply.words = 61
    assert len(reply.review) == 2
    assert not reply.problems
