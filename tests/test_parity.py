"""Evaluate direct and model-driven actions against identical isolated workspaces."""

import asyncio
import json
from collections.abc import AsyncIterator
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Any

import pytest
from fastmcp import Client, FastMCP
from pydantic import BaseModel
from pydantic_ai.messages import ModelMessage
from pydantic_ai.models.function import AgentInfo, DeltaToolCall, FunctionModel
from pydantic_ai.ui import StateDeps
from pydantic_ai.usage import UsageLimits
from pydantic_evals import Case, Dataset
from pydantic_evals.evaluators import EqualsExpected

from agent_core.agent import Cursor, create_agent
from agent_core.levels import Level, agent_view
from agent_core.surface import Snapshot
from agent_core.tools import create_server
from agent_core.workspace import Store


class Command(BaseModel):
    name: str
    arguments: dict[str, Any]
    # What a person did first, on both workspaces, so the command has a target.
    setup: list[tuple[str, dict[str, Any]]] = []


async def prepare(store: Store, command: Command) -> FastMCP:
    server = create_server(store, True)
    async with Client(server) as client:
        for name, arguments in command.setup:
            await client.call_tool(
                name, {"revision": store.read().revision, **arguments}
            )
    return server


async def same_view(command: Command) -> bool:
    with TemporaryDirectory() as directory:
        human = Store(Path(directory) / "direct.db")
        automated = Store(Path(directory) / "model.db")
        direct_server = await prepare(human, command)
        server = await prepare(automated, command)
        before = human.read()
        assert before.model_copy(update={"recent": []}) == automated.read().model_copy(
            update={"recent": []}
        )
        arguments = {"revision": before.revision, **command.arguments}

        async def reply(
            messages: list[ModelMessage], info: AgentInfo
        ) -> AsyncIterator[str | dict[int, DeltaToolCall]]:
            assert "run_code" in {t.name for t in info.function_tools}
            assert f"async def {command.name}(" in str(info.instructions)
            if len(messages) == 1:
                kwargs = ", ".join(f"{k}={v!r}" for k, v in arguments.items())
                code = f"await {command.name}({kwargs})"
                yield {
                    0: DeltaToolCall(
                        name="run_code", json_args=json.dumps({"code": code})
                    )
                }
            else:
                yield "Done"

        async with Client(direct_server) as client:
            direct = await client.call_tool(command.name, arguments)
        agent = create_agent(server, FunctionModel(stream_function=reply))
        result_run = await agent.run(
            command.name,
            deps=StateDeps(Cursor(revision=before.revision)),
            usage_limits=UsageLimits(request_limit=2),
        )
        assert result_run.usage.requests == 2 and result_run.usage.tool_calls == 2
        async with Client(server) as client:
            result = await client.call_tool("read_console")
        direct_snap = Snapshot.model_validate(direct.structured_content)
        model_snap = Snapshot.model_validate(result.structured_content)
        direct_ws = human.read()
        model_ws = automated.read()
        # A refused call would leave both workspaces equal and prove nothing.
        assert direct_ws.revision == model_ws.revision == before.revision + 1
        mine = [e for e in direct_ws.recent if e.seq > before.revision]
        theirs = [e for e in model_ws.recent if e.seq > before.revision]
        same_events = [(e.seq, e.text) for e in mine] == [
            (e.seq, e.text) for e in theirs
        ]
        actors_attributed = (
            bool(mine)
            and all(e.actor == "person" for e in mine)
            and all(e.actor == "agent" for e in theirs)
        )
        # A new topic gets a fresh identifier on each workspace.
        fresh = before.ongoing_id not in (direct_ws.ongoing_id, model_ws.ongoing_id)
        topic = {"ongoing_id": None} if fresh else {}

        # IDs are fresh for each independently replayable response. Compare
        # the entire graph, bindings and data, including the stable layout key.
        def normalized(view: Snapshot) -> dict[str, Any]:
            wire = view.model_dump(mode="json", exclude={"recent"})
            if wire["surface"] is not None:
                del wire["surface"]["createSurface"]["surfaceId"]
            if fresh:
                del wire["ongoingId"]
            return wire

        return (
            same_events
            and actors_attributed
            and normalized(direct_snap) == normalized(model_snap)
            and direct_ws.model_copy(update={"recent": [], **topic})
            == model_ws.model_copy(update={"recent": [], **topic})
        )


LAB = {
    "title": "Stack Lab",
    "pages": [
        {"title": "Catalog", "blocks": [{"component": "StackTable", "notify": "wake"}]}
    ],
}
SAVED = [("save_group", {"group": LAB})]
ARCHIVED = [*SAVED, ("archive_group", {"title": "Stack Lab"})]
WATCH = {
    "title": "Manual polling",
    "prompt": "Explain what manual polling means for this channel.",
    "schedule": {"every_seconds": 60},
    "condition": {
        "dataset": "Sync & Polling Sandbox",
        "where": [{"column": "Mode", "op": "equals", "value": "Manual"}],
    },
}
# A person switched it on. The agent may run it and may not switch it on.
WATCHING = [("save_automation", {"automation": {**WATCH, "enabled": True}})]
COMMANDS = [
    Command(name="open_page", arguments={"title": None}),
    Command(name="filter_stack", arguments={"layer": "Python"}),
    Command(name="select_technology", arguments={"name": "FastMCP"}),
    Command(name="save_group", arguments={"group": LAB}),
    Command(
        name="add_component",
        arguments={"block": {"component": "Summary"}},
        setup=SAVED,
    ),
    Command(name="archive_group", arguments={"title": "Stack Lab"}, setup=SAVED),
    Command(name="restore_group", arguments={"title": "Stack Lab"}, setup=ARCHIVED),
    Command(name="delete_group", arguments={"title": "Stack Lab"}, setup=ARCHIVED),
    Command(name="new_topic", arguments={}),
    Command(name="save_automation", arguments={"automation": WATCH}),
    Command(
        name="delete_automation",
        arguments={"title": "Manual polling"},
        setup=WATCHING,
    ),
    Command(
        name="run_automation_now",
        arguments={"title": "Manual polling"},
        setup=WATCHING,
    ),
    Command(
        name="update_demo_status",
        arguments={"demo": "Layer filter", "focus": "Agent", "status": "Explored"},
    ),
    Command(
        name="update_eval_scenario",
        arguments={"scenario": "EVAL-01", "runner": "Pytest", "state": "Verified"},
    ),
    Command(
        name="update_sync_demo",
        arguments={"channel": "Active thread", "mode": "Manual", "seconds": 7},
    ),
]


def shared_writes() -> set[str]:
    """Every tool that changes the workspace for both callers outside an application."""
    with TemporaryDirectory() as directory:
        server = create_server(Store(Path(directory) / "w.db"), True)
        tools = asyncio.run(agent_view(server, Level.AGENT).list_tools())
    return {t.name for t in tools if "revision" in t.parameters["properties"]}


def test_every_shared_write_has_a_parity_case() -> None:
    # A tool added without a case fails here. Add its case to COMMANDS.
    assert shared_writes() == {c.name for c in COMMANDS}


@pytest.mark.parametrize("command", COMMANDS, ids=lambda c: c.name)
def test_parity(command: Command) -> None:
    dataset = Dataset[Command, bool, None](
        name="Console tool parity",
        cases=[Case(name=command.name, inputs=command, expected_output=True)],
        evaluators=[EqualsExpected()],
    )
    report = dataset.evaluate_sync(same_view, progress=False)
    assert not report.failures and not report.report_evaluator_failures
    assert [c.name for c in report.cases] == [command.name]
    for case in report.cases:
        assert not case.evaluator_failures
        assert case.assertions and all(a.value for a in case.assertions.values()), (
            case.name
        )
