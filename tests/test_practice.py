"""Verify the live evaluation path offline, including person-only experiments."""

import asyncio
from pathlib import Path
from typing import Any

import pytest
from fastmcp import Client
from fastmcp.exceptions import ToolError

from agent_core.domain.trials import Experiment
from agent_core.evaluation import CASES, Case, evaluate, grade
from agent_core.levels import Level
from agent_core.surface import Snapshot
from agent_core.tools import create_server
from agent_core.workspace import CURRENT_ACTOR, CURRENT_TAB, Store


@pytest.mark.parametrize("case", CASES, ids=lambda c: c.name)
def test_scripted_agent_against_evaluation(case: Case) -> None:
    result = asyncio.run(evaluate("demo", case))
    assert result.status == "pass", result
    if case.draft is not None:
        turn = result.turns[-1]
        assert grade(case, [turn.model_copy(update={"answer": "I've assigned Jo."})])
        assert grade(case, [turn.model_copy(update={"drafts": []})])
    verbose = result.model_copy(
        update={"turns": [result.turns[-1].model_copy(update={"answer": "word " * 61})]}
    )
    assert verbose.review == ["Turn 1 has 61 words"] and verbose.status == "pass"
    if case.action:
        assert result.outcome and result.outcome.receipts == 1


def test_experiments_explain_real_calls_and_leave_live_queue_alone(
    tmp_path: Path,
) -> None:
    store = Store(tmp_path / "live.db")
    server = create_server(store, True)
    before = store.read()

    async def exercise() -> None:
        async with Client(server) as client:

            async def run(mode: str, **args: Any) -> Experiment:
                response = await client.call_tool(
                    "run_experiment", {"mode": mode, **args}
                )
                snap = Snapshot.model_validate(response.structured_content)
                assert snap.experiment and snap.revision == before.revision
                return snap.experiment

            manual = await run("manual")
            off = await run("ask", level=0)
            assert not off.turns and not off.proposal
            read = await run("ask", level=1)
            assert not read.proposal and not read.turns[0].calls
            draft = await run("ask", level=2)
            assert draft.proposal and manual.proposal
            assert draft.turns[0].calls == [manual.manual]
            assert draft.proposal.operation != manual.proposal.operation
            assert (await run("ask", level=3)).turns[0].calls == [manual.manual]
            memory = await run("memory", selected="INC003")
            first, second = memory.turns
            assert "Payroll export failed" in first.instructions
            assert "Payroll export failed" in second.history
            assert "Invoices missing" in second.instructions
            assert second.calls[0].arguments == {"record": "INC003"}
            cleared = await run("memory", selected=None)
            assert "Which incident" in cleared.turns[-1].answer
            with CURRENT_ACTOR.set("agent"), pytest.raises(ToolError, match="person"):
                await run("manual")
            with pytest.raises(ToolError, match="Review"):
                await run(
                    "decide",
                    decision="approve",
                    proposal={**draft.proposal.model_dump(mode="json"), "after": "Sam"},
                )

    with CURRENT_TAB.set("other-tab"):
        asyncio.run(exercise())
    assert store.read() == before


@pytest.mark.parametrize("level", [Level.HUMAN, Level.ASSISTED])
def test_experiments_respect_server_limit(tmp_path: Path, level: Level) -> None:
    async def exercise() -> None:
        server = create_server(
            Store(tmp_path / "w.db"), level != Level.HUMAN, level=level
        )
        async with Client(server) as client:
            with pytest.raises(ToolError, match="permission"):
                await client.call_tool("run_experiment", {"mode": "ask", "level": 2})
            result = await client.call_tool("run_experiment", {"mode": "manual"})
            assert Snapshot.model_validate(result.structured_content).experiment

    asyncio.run(exercise())


@pytest.mark.parametrize(
    ("action", "owner", "status"),
    [
        ("approve", "Jo", "applied"),
        ("cancel", "Unassigned", "cancelled"),
        ("conflict", "Sam", None),
        ("interrupt", "Jo", "applied"),
    ],
)
def test_replaying_a_decision_checks_the_original_draft(
    tmp_path: Path, action: str, owner: str, status: str | None
) -> None:
    store = Store(tmp_path / "live.db")
    server = create_server(store, True)

    async def exercise() -> None:
        async with Client(server) as client:
            first = await client.call_tool(
                "run_experiment", {"mode": "ask", "level": 2}
            )
            draft = Snapshot.model_validate(first.structured_content).experiment
            assert draft and draft.proposal
            decision = await client.call_tool(
                "run_experiment",
                {
                    "mode": "decide",
                    "decision": action,
                    "proposal": draft.proposal.model_dump(mode="json"),
                },
            )
            result = Snapshot.model_validate(decision.structured_content).experiment
            assert result and result.proposal == draft.proposal
            outcome = result.outcome
            assert outcome and outcome.owner == owner and outcome.result == status
            assert outcome.receipts == 1 and len(outcome.activity) == 2
            assert bool(outcome.error) == (action in ("conflict", "interrupt"))

    asyncio.run(exercise())
    assert store.read().revision == 0


def test_pydantic_evals_reports_a_failing_incident_case() -> None:
    from agent_core.evaluation import batch

    cases = [
        Case(name="evidence", prompt="Should I give this to Jo? Why?", evidence=["Jo"]),
        Case(name="negative control", draft="INC002"),
    ]
    passed, failed = asyncio.run(batch("demo", cases))
    assert passed.status == "pass" and not passed.reasons
    assert failed.status == "fail" and failed.reasons
