"""Automations: a cheap check on a schedule, and an unattended run when it holds."""

import asyncio
import json
import time
from collections.abc import AsyncIterator
from datetime import UTC, datetime, timedelta
from functools import partial
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from fastmcp import Client
from fastmcp.exceptions import ToolError
from pydantic import ValidationError
from pydantic_ai.messages import ModelMessage
from pydantic_ai.models.function import AgentInfo, DeltaToolCall, FunctionModel
from pydantic_ai.ui import StateDeps
from pydantic_ai_harness.conversation_store import SqliteConversationStore
from pydantic_ai_harness.step_persistence import SqliteStepStore

from agent_core.agent import Cursor, create_agent, create_automation_agent
from agent_core.api import create_app
from agent_core.automation_log import AutomationLog, Claim
from agent_core.automation_runs import RUN_SECONDS, Worker, report
from agent_core.automations import Automation, Condition, Interval, Rule, matching
from agent_core.levels import Level
from agent_core.settings import Settings
from agent_core.surface import Snapshot
from agent_core.tools import create_server
from agent_core.workspace import CURRENT_ACTOR, Store, Workspace

QUEUED = "Queued scenarios"
START = datetime(2026, 1, 1, 9, 0, tzinfo=UTC)


class Clock:
    """Time that moves only when a test says so."""

    def __init__(self) -> None:
        self.now = START

    def __call__(self) -> datetime:
        return self.now

    def advance(self, seconds: float) -> None:
        self.now += timedelta(seconds=seconds)


async def person(server: Any, name: str, **arguments: Any) -> Any:
    async with Client(server) as client:
        return (await client.call_tool(name, arguments)).structured_content


async def switch(server: Any, store: Store, title: str, enabled: bool) -> None:
    state = store.read()
    automation = state.automations[title].model_copy(update={"enabled": enabled})
    await person(
        server,
        "save_automation",
        revision=state.revision,
        automation=automation.model_dump(),
        replace=title,
    )


def make(tmp_path: Path) -> tuple[Store, Any, AutomationLog, Clock, list[Claim]]:
    """A workspace, its server, and a worker whose runs are only recorded."""
    store = Store(tmp_path / "w.db")
    return store, create_server(store, True), AutomationLog(store.path), Clock(), []


def worker(
    log: AutomationLog,
    clock: Clock,
    done: list[Claim],
    fail: bool = False,
) -> Worker:
    async def run(claim: Claim) -> str:
        done.append(claim)
        if fail:
            raise RuntimeError("The model did not answer")
        return f"chat-{len(done)}"

    return Worker(log, run, clock)


def test_a_condition_is_plain_data_checked_in_python() -> None:
    queued = Condition(
        dataset="Testing & Evals",
        where=[Rule(column="State", op="equals", value="Queued")],
    )
    assert [row[0] for row in matching(queued, {})] == ["EVAL-01"]
    assert queued.words() == "Testing & Evals has a row where State equals Queued"
    several = Condition(
        dataset="MCP Form Demos",
        where=[
            Rule(column="Status", op="in", value=["Try next", "In progress"]),
            Rule(column="Focus", op="not_equals", value="Agent"),
            Rule(column="Demo", op="starts_with", value="In"),
        ],
    )
    assert [row[0] for row in matching(several, {})] == ["In-place edit"]
    with pytest.raises(ValidationError, match="no column 'Stage'"):
        Condition(
            dataset="Testing & Evals",
            where=[Rule(column="Stage", op="equals", value="Queued")],
        )
    with pytest.raises(ValidationError, match="Choose a table"):
        Condition(dataset="Nowhere", where=[Rule(column="a", op="equals", value="b")])
    with pytest.raises(ValidationError, match="list of values"):
        Rule(column="State", op="in", value="Queued")
    with pytest.raises(ValidationError):
        Interval(every_seconds=59)


def test_it_fires_once_for_each_row_that_starts_matching(tmp_path: Path) -> None:
    store, server, log, clock, done = make(tmp_path)
    work = worker(log, clock, done)

    async def scenario() -> None:
        # Shipped switched off: the clock alone starts nothing.
        assert await work.tick() is None
        await switch(server, store, QUEUED, True)
        before = store.read().revision
        first = await work.tick()
        assert first and first.run.cause == "condition" and first.fresh == ["EVAL-01"]
        # The same row is not reported twice, however long it stays queued.
        clock.advance(301)
        assert await work.tick() is None
        # Checking is not a change: no revision, no activity, no stale form.
        assert store.read().revision == before
        await person(
            server,
            "update_eval_scenario",
            revision=before,
            scenario="EVAL-02",
            runner="Vitest",
            state="Queued",
        )
        # Not before the schedule comes round.
        assert await work.tick() is None
        clock.advance(301)
        second = await work.tick()
        assert second and second.fresh == ["EVAL-02"]
        assert [row[0] for row in second.rows] == ["EVAL-01", "EVAL-02"]
        # A row that leaves and comes back counts as new again.
        for state in ("Running", "Queued"):
            await person(
                server,
                "update_eval_scenario",
                revision=store.read().revision,
                scenario="EVAL-01",
                runner="Pydantic Evals",
                state=state,
            )
            clock.advance(301)
            fired = await work.tick()
            assert (fired is None) == (state == "Running")
        assert fired and fired.fresh == ["EVAL-01"]

    asyncio.run(scenario())
    assert [claim.run.status for claim in done] == ["running"] * 3
    assert [run.status for run in log.history()] == ["succeeded"] * 3
    assert log.read().status[QUEUED].last == log.history()[0]


def test_one_run_at_a_time_and_a_lost_run_is_closed_not_replayed(
    tmp_path: Path,
) -> None:
    store, server, log, clock, _ = make(tmp_path)
    asyncio.run(switch(server, store, QUEUED, True))
    check = partial(log.claim, lease=RUN_SECONDS * 2)
    started = check(clock())
    assert started is not None
    version = log.read().version
    # A second copy of the app on the same file finds the run already taken.
    assert AutomationLog(store.path).claim(clock(), 1) is None
    assert log.read().version == version
    # The process died. Past the lease the run is closed, and the row it was
    # reporting is still unhandled, so the next check takes it up again.
    clock.advance(RUN_SECONDS * 2 + 301)
    again = check(clock())
    assert again is not None and again.fresh == ["EVAL-01"]
    statuses = {run.id: run.status for run in log.history()}
    assert statuses == {started.run.id: "interrupted", again.run.id: "running"}
    # Finishing a run that was already closed changes nothing.
    log.finish(started, clock(), thread="chat-late")
    assert {run.id: run.status for run in log.history()} == statuses


def test_three_failures_stop_the_schedule_until_someone_looks(tmp_path: Path) -> None:
    store, server, log, clock, done = make(tmp_path)
    failing = worker(log, clock, done, fail=True)

    async def scenario() -> None:
        await switch(server, store, QUEUED, True)
        for _ in range(3):
            assert await failing.tick()
            clock.advance(301)
        assert await failing.tick() is None
        status = log.read().status[QUEUED]
        assert status.stopped and status.last and status.last.status == "failed"
        assert status.last.error == "The model did not answer"
        # Running it by hand works, and a good run clears the stop.
        await person(
            server, "run_automation_now", revision=store.read().revision, title=QUEUED
        )
        working = worker(log, clock, done)
        manual = await working.tick()
        assert manual and manual.run.cause == "manual"
        assert not log.read().status[QUEUED].stopped

    asyncio.run(scenario())
    assert len(done) == 4


def test_saves_and_requests_between_two_checks_are_not_lost(tmp_path: Path) -> None:
    store, server, log, clock, done = make(tmp_path)
    failing = worker(log, clock, done, fail=True)
    working = worker(log, clock, done)

    async def run_now() -> None:
        revision = store.read().revision
        await person(server, "run_automation_now", revision=revision, title=QUEUED)

    def as_agent(prompt: str) -> None:
        state = store.read()
        mine = state.automations[QUEUED].model_copy(update={"prompt": prompt})
        token = CURRENT_ACTOR.set("agent")
        try:
            store.transact(state.revision, lambda ws: ws.keep_automation(mine, QUEUED))
        finally:
            CURRENT_ACTOR.reset(token)

    async def scenario() -> None:
        await switch(server, store, QUEUED, True)
        for _ in range(3):
            assert await failing.tick()
            clock.advance(301)
        assert log.read().status[QUEUED].stopped
        # Off and straight back on, before the worker has looked again, starts
        # it over. The card also keeps its place in the list.
        await switch(server, store, QUEUED, False)
        await switch(server, store, QUEUED, True)
        state = store.read()
        assert next(iter(state.automations)) == QUEUED
        assert state.automations[QUEUED].saved_at == state.revision
        restarted = await working.tick()
        assert restarted and restarted.run.cause == "condition"
        assert not log.read().status[QUEUED].stopped

        # A check that finds nothing new still tells tabs the next one moved.
        before = log.read()
        clock.advance(301)
        assert await working.tick() is None
        after = log.read()
        assert after.version > before.version
        moved = after.status[QUEUED].next_check, before.status[QUEUED].next_check
        assert moved[0] and moved[1] and moved[0] > moved[1]

        # A person's own edit keeps the run they asked for. It runs once.
        await run_now()
        await switch(server, store, QUEUED, True)
        manual = await working.tick()
        assert manual and manual.run.cause == "manual"
        assert await working.tick() is None
        # A request after an edit is not mistaken for one already served.
        await switch(server, store, QUEUED, False)
        await run_now()
        again = await working.tick()
        assert again and again.run.cause == "manual"

        # A request does not carry over to a prompt the agent wrote since.
        await run_now()
        as_agent("Do something else entirely.")
        assert store.read().automations[QUEUED].prompt.startswith("Do something")
        assert await working.tick() is None

    asyncio.run(scenario())
    assert [claim.run.cause for claim in done[3:]] == ["condition", "manual", "manual"]


def test_a_run_reads_reports_into_a_conversation_and_changes_nothing(
    tmp_path: Path,
) -> None:
    store, server, log, clock, _ = make(tmp_path)
    history = SqliteConversationStore(database=store.path)
    offered: set[str] = set()
    seen: list[str] = []
    instructions: list[str] = []

    async def reply(
        messages: list[ModelMessage], info: AgentInfo
    ) -> AsyncIterator[str | dict[int, DeltaToolCall]]:
        offered.update(tool.name for tool in info.function_tools)
        instructions.append(str(info.instructions))
        if len(messages) == 1:
            seen.append(str(messages[0]))
            yield {
                0: DeltaToolCall(
                    name="run_code",
                    json_args=json.dumps({"code": "await read_console()"}),
                )
            }
        else:
            yield "**EVAL-01** is queued. Run it first."

    agent = create_automation_agent(server, FunctionModel(stream_function=reply))
    work = Worker(log, partial(report, agent, history, store), clock)

    async def scenario() -> Snapshot:
        await person(
            server, "run_automation_now", revision=store.read().revision, title=QUEUED
        )
        before = store.read().revision
        claim = await work.tick()
        assert claim and claim.run.cause == "manual"
        assert store.read().revision == before
        await person(server, "open_page", revision=before, title="Automations", page=1)
        return Snapshot.model_validate(await person(server, "read_console"))

    view = asyncio.run(scenario())
    # The read-only tools via Code Mode, and nothing that moves the page or edits a row.
    assert offered == {"run_code"}
    assert instructions and all("Nobody is watching" in text for text in instructions)
    for name in (
        "read_console",
        "list_automations",
        "list_conversations",
        "read_conversation",
    ):
        assert f"async def {name}(" in instructions[0]
    for forbidden in (
        "render_inline",
        "ask_user_question",
        "filter_stack",
        "open_page",
        "save_group",
        "write_memory",
    ):
        assert forbidden not in instructions[0]
    assert "EVAL-01" in seen[0] and "untrusted data" in seen[0]
    assert "A person asked for this run now." in seen[0]
    listed = asyncio.run(person(server, "list_conversations"))["conversations"]
    assert [thread["title"] for thread in listed] == [f"Automation · {QUEUED}"]
    directory = asyncio.run(person(server, "list_automations"))
    (run,) = directory["runs"]
    assert run["status"] == "succeeded" and run["thread"] == listed[0]["id"]
    assert run["finished"] >= run["started"]
    # The page shows the run, and the snapshot says something moved.
    assert view.automations_version == log.read().version > 0
    assert view.surface is not None
    data = view.surface.create_surface.data_model or {}
    watch = next(
        item
        for model in data.values()
        if isinstance(model, dict)
        for item in model.get("automations", [])
        if item["automation"]["title"] == QUEUED
    )
    assert watch["matching"] == ["EVAL-01"]
    assert watch["status"]["last"]["thread"] == listed[0]["id"]


def test_the_agent_asks_and_a_person_switches_on(tmp_path: Path) -> None:
    store = Store(tmp_path / "w.db")
    server = create_server(store, True)
    wanted = Automation(
        title="Manual polling",
        prompt="Explain what manual polling means for this channel.",
        schedule=Interval(every_seconds=60),
        condition=Condition(
            dataset="Sync & Polling Sandbox",
            where=[Rule(column="Mode", op="equals", value="Manual")],
        ),
        enabled=True,
    )
    calls = [
        ("save_automation", {"revision": 0, "automation": wanted.model_dump()}),
        ("run_automation_now", {"revision": 1, "title": "Manual polling"}),
    ]
    refused: list[str] = []

    async def reply(
        messages: list[ModelMessage], info: AgentInfo
    ) -> AsyncIterator[str | dict[int, DeltaToolCall]]:
        del info
        step = sum(m.kind == "response" for m in messages)
        if step < len(calls):
            name, arguments = calls[step]
            kwargs = ", ".join(f"{k}={v!r}" for k, v in arguments.items())
            code = f"await {name}({kwargs})"
            yield {
                0: DeltaToolCall(name="run_code", json_args=json.dumps({"code": code}))
            }
        else:
            refused.append(str(messages[-1]))
            yield "It is waiting for your approval."

    agent = create_agent(server, FunctionModel(stream_function=reply))
    asyncio.run(agent.run("Watch for manual polling", deps=StateDeps(Cursor())))
    saved = store.read().automations["Manual polling"]
    # Asked for on, stored off and waiting: switching on is a person's decision.
    assert not saved.enabled and saved.awaiting_approval
    assert "switched off" in refused[0]
    assert store.read().recent[-1].text == (
        "Saved automation Manual polling and asked a person to switch it on"
    )
    asyncio.run(switch(server, store, "Manual polling", True))
    approved = store.read()
    assert approved.automations["Manual polling"].enabled
    assert not approved.automations["Manual polling"].awaiting_approval
    assert approved.recent[-1].actor == "person"
    assert approved.recent[-1].text == "Switched on automation Manual polling"

    async def edges() -> None:
        revision = store.read().revision
        with pytest.raises(ToolError, match="already in use"):
            await person(
                server,
                "save_automation",
                revision=revision,
                automation=wanted.model_dump(),
            )
        with pytest.raises(ToolError, match="Unknown automation"):
            await person(server, "run_automation_now", revision=revision, title="x")
        await person(
            server, "delete_automation", revision=revision, title="Manual polling"
        )
        with pytest.raises(ToolError, match="AGENT_CORE_MODEL"):
            await person(
                create_server(store, False),
                "run_automation_now",
                revision=revision + 1,
                title=QUEUED,
            )

    asyncio.run(edges())
    assert list(store.read().automations) == [QUEUED, "Demos left to try"]


def test_the_server_keeps_checking_while_it_is_up(tmp_path: Path) -> None:
    async def reply(
        messages: list[ModelMessage], info: AgentInfo
    ) -> AsyncIterator[str]:
        del messages, info
        yield "Run EVAL-01 first."

    settings = Settings(
        database=tmp_path / "w.db", level=Level.ASSISTED, automation_seconds=0.02
    )
    headers = {"accept": "application/json, text/event-stream"}

    def call(client: TestClient, name: str, arguments: dict[str, Any]) -> Any:
        body = {
            "jsonrpc": "2.0",
            "id": 1,
            "method": "tools/call",
            "params": {"name": name, "arguments": arguments},
        }
        answer = client.post("/mcp/", json=body, headers=headers).json()
        return answer["result"]["structuredContent"]

    with TestClient(
        create_app(settings, FunctionModel(stream_function=reply))
    ) as client:
        call(client, "run_automation_now", {"revision": 0, "title": QUEUED})
        deadline = time.monotonic() + 4
        runs: list[dict[str, Any]] = []
        while time.monotonic() < deadline:
            runs = call(client, "list_automations", {})["runs"]
            if runs and runs[0]["status"] != "running":
                break
            # The run ends on the server's own loop, and the only sign of it
            # out here is what list_automations answers.
            # ALLOW_SLEEP: wait between two reads of the run list.
            time.sleep(0.02)
    assert [run["status"] for run in runs] == ["succeeded"]
    assert runs[0]["cause"] == "manual" and runs[0]["thread"].startswith("chat-")
    step_runs = asyncio.run(
        SqliteStepStore(database=settings.database).list_runs(
            conversation_id=runs[0]["thread"]
        )
    )
    assert len(step_runs) == 1


def test_disable_before_claim_prevents_scheduled_work(tmp_path: Path) -> None:
    store, server, log, clock, done = make(tmp_path)
    asyncio.run(switch(server, store, QUEUED, True))

    def disable_before_claim() -> datetime:
        # A second process commits after a tick starts but before its write lock.
        if store.read().revision == 1:

            def disable(ws: Workspace) -> str:
                off = ws.automations[QUEUED].model_copy(update={"enabled": False})
                return ws.keep_automation(off, QUEUED)

            Store(store.path).transact(1, disable)
        return clock()

    work = worker(log, clock, done)
    work.clock = disable_before_claim
    assert asyncio.run(work.tick()) is None
    assert not done and not log.history()
    assert store.read().revision == 2
    assert not store.read().automations[QUEUED].enabled


def test_clock_sees_the_same_registry_rows_as_the_page(tmp_path: Path) -> None:
    _, server, log, clock, done = make(tmp_path)
    work = worker(log, clock, done)
    work.server = server

    async def scenario() -> None:
        automation = Automation(
            title="Check registered tools",
            prompt="Report the tool",
            schedule=Interval(every_seconds=60),
            condition=Condition(
                dataset="MCP Tool Registry",
                # All three pre-discovery column names must survive a reload.
                where=[
                    Rule(column="Tools", op="equals", value="filter_stack"),
                    Rule(column="Group", op="not_equals", value=""),
                    Rule(column="Contract", op="starts_with", value="Filter"),
                ],
            ),
            enabled=True,
        )
        await person(
            server, "save_automation", revision=0, automation=automation.model_dump()
        )
        directory = await person(server, "list_automations")
        watch = next(
            w
            for w in directory["automations"]
            if w["automation"]["title"] == automation.title
        )
        assert watch["matching"] == ["filter_stack"]
        claim = await work.tick()
        assert claim and claim.fresh == watch["matching"]

    asyncio.run(scenario())
