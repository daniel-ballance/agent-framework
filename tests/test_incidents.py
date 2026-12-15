"""Exercise the same service desk through chat, browser tools and saved views."""

import asyncio
import json
from pathlib import Path
from typing import Any
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from fastmcp import Client, FastMCP
from fastmcp.exceptions import ToolError
from pydantic_ai.ui import StateDeps

from agent_core.agent import Cursor, create_agent
from agent_core.api import create_app
from agent_core.definitions import Block
from agent_core.domain.demo import demo_model
from agent_core.domain.incidents import Desk, Query, Review, Selection
from agent_core.domain.scenarios import incident_scope
from agent_core.levels import Level, agent_view
from agent_core.settings import Settings
from agent_core.surface import Snapshot, preview
from agent_core.tools import create_server
from agent_core.workspace import CURRENT_ACTOR, CURRENT_TAB, Store

URGENT = Query(owner="Unassigned", priority="P1")


def test_local_model_distinguishes_advice_ambiguity_and_a_request(
    tmp_path: Path,
) -> None:
    store = Store(tmp_path / "demo.db")
    store.transact(0, lambda ws: ws.navigate("Incident lab", 0))
    server = create_server(store, True)
    agent = create_agent(
        server,
        demo_model(),
        store=store,
        scope=incident_scope(store.read(), Level.AGENT),
    )

    def ask(prompt: str, selected: str | None) -> tuple[str, list[str]]:
        state = Cursor(incident=Selection(selected=selected, query=URGENT))
        assert not state.explain
        result = asyncio.run(agent.run(prompt, deps=StateDeps(state)))
        names = [
            part.tool_name
            for message in result.all_messages()
            for part in message.parts
            if part.part_kind == "tool-call"
        ]
        assert isinstance(result.output, str)
        return result.output, names

    advice, calls = ask("Who could take this?", "INC001")
    assert "Jo" in advice and "09:42" in advice and calls == ["inspect_incident"]
    question, calls = ask("Give this to Jo.", None)
    assert "Which incident" in question and not calls
    assert ask("Give this to Jo.", "INC001")[1] == ["propose_incident"]
    assert store.read().revision == 1
    assert store.read().desk.get("INC001").owner == "Unassigned"


def test_chat_proposal_survives_reload_and_an_interrupted_decision(
    tmp_path: Path,
) -> None:
    path = tmp_path / "demo.db"
    store = Store(path)
    store.transact(0, lambda ws: ws.navigate("Incident lab", 0))
    request = {
        "threadId": "ongoing",
        "runId": str(uuid4()),
        "messages": [{"id": "request", "role": "user", "content": "Give this to Jo."}],
        "state": {"incident": {"selected": "INC001", "query": {}}},
        "tools": [],
        "context": [],
        "forwardedProps": {},
        "protocolVersion": "1.0.0",
    }
    settings = Settings(database=path, model="demo", automations=False)
    with TestClient(create_app(settings)) as client:
        result = client.post(
            "/ag-ui", json=request, headers={"accept": "text/event-stream"}
        )
        assert "RUN_FINISHED" in result.text and "propose_incident" in result.text

    async def exercise() -> None:
        async with Client(create_server(store, True, interrupt=True)) as person:

            async def call(name: str, **kwargs: Any) -> dict[str, Any]:
                value = (await person.call_tool(name, kwargs)).structured_content
                assert value is not None
                return value

            history = await call("read_conversation", thread_id="ongoing")
            (card,) = [
                Review.model_validate_json(m["content"])
                for m in history["messages"]
                if m["role"] == "tool"
            ]
            p = card.proposal
            assert (p.record, p.before, p.after) == ("INC001", "Unassigned", "Jo")
            manual = await call(
                "propose_incident", record="INC001", field="owner", value="Jo"
            )
            assert p.model_dump(mode="json", exclude={"operation"}) == {
                k: v for k, v in manual["proposal"].items() if k != "operation"
            }
            assert store.read().revision == 1
            args = {"proposal": p.model_dump(mode="json"), "confirm": True}
            with CURRENT_ACTOR.set("agent"), pytest.raises(ToolError, match="person"):
                await call("decide_incident", revision=1, **args)
            with pytest.raises(ToolError, match="interruption"):
                await call("decide_incident", revision=1, **args)
            saved = Snapshot.model_validate(await call("read_console"))
            assert saved.desk and not saved.pending_checks
            assert saved.desk.receipts[p.operation].result == "applied"
            assert saved.revision == 2 and saved.recent[-1].actor == "person"
            with pytest.raises(ToolError, match="already"):
                await call("decide_incident", revision=2, **args)
            matches = await call("find_incidents", query=URGENT.model_dump())
            assert [row["id"] for row in matches["rows"]] == ["INC003"]
            block = Block(component="Incidents", query=URGENT)
            group = {
                "title": "Pending",
                "pages": [
                    {"title": "Queue", "blocks": [block.model_dump(mode="json")]}
                ],
            }
            await call("save_group", revision=2, group=group)
            assert "INC003" not in json.dumps(group)
            await call("undo_incident", revision=3, operation=str(p.operation))
            assert len(store.read().desk.find(URGENT)) == 2
            receipt = store.read().desk.receipts[p.operation]
            assert receipt.revision == 2 and receipt.undone_revision == 4
            assert receipt.actor == "person" and receipt.undone_at is not None
            with pytest.raises(ToolError, match="changed"):
                await call(
                    "decide_incident",
                    revision=4,
                    confirm=True,
                    proposal=manual["proposal"],
                )
            await call("reset_incidents", revision=4)
            assert store.read().desk.receipts[p.operation].result == "undone"
            assert preview(block, None).created_at.tzinfo is not None

    asyncio.run(exercise())


def test_status_cancel_note_and_stale_undo() -> None:
    desk = Desk()
    status = desk.propose("INC001", "status", "In progress")
    desk.decide(status, False, 1)
    assert desk.get("INC001").status == "Open"
    assert desk.receipts[status.operation].result == "cancelled"
    with pytest.raises(ValueError, match="already"):
        desk.decide(status, True, 2)
    status = desk.propose("INC001", "status", "In progress")
    desk.decide(status, True, 2)
    note = desk.propose("INC001", "note", "  Called Payroll.  ")
    desk.decide(note, True, 3)
    assert desk.get("INC001").notes[-1].text == "Called Payroll."
    with pytest.raises(ValueError, match="updated"):
        desk.undo(status.operation, 4)
    with pytest.raises(ValueError, match="Only"):
        desk.undo(note.operation, 4)
    p = desk.propose("INC001", "owner", "Jo")
    with pytest.raises(ValueError, match="details"):
        desk.decide(p.model_copy(update={"before": "Sam"}), True, 4)


def test_tabs_share_data_and_keep_their_own_page(tmp_path: Path) -> None:
    store = Store(tmp_path / "tabs.db")
    with CURRENT_TAB.set("lab"):
        store.transact(0, lambda ws: ws.navigate("Incident lab", 0))
    with CURRENT_TAB.set("tour"):
        store.transact(1, lambda ws: ws.navigate("The Bets", 1))
    with CURRENT_TAB.set("lab"):
        assert store.read().in_lab
        p = store.read().desk.propose("INC001", "owner", "Jo")
        store.transact(2, lambda ws: ws.desk.decide(p, True, 3))
    with CURRENT_TAB.set("tour"):
        assert store.read().page == 1 and store.read().desk.get("INC001").owner == "Jo"


def test_untagged_mounted_tool_and_person_only_decisions_stay_private(
    tmp_path: Path,
) -> None:
    server = create_server(Store(tmp_path / "roles.db"), True)
    extra = FastMCP("extension")

    @extra.tool
    def untagged() -> str:
        return "private"

    server.mount(extra)

    async def inspect() -> None:
        assert "untagged" in {t.name for t in await server.list_tools()}
        for level in Level:
            for unattended in [True, False]:
                view = agent_view(server, level, unattended=unattended)
                assert "untagged" not in {t.name for t in await view.list_tools()}
            lab = agent_view(
                server,
                level,
                tools=incident_scope(Store(tmp_path / "w.db").read(), level).tools,
            )
            expected = set()
            if level >= 1:
                expected.update(["inspect_incident", "find_incidents"])
            if level >= 2:
                expected.add("propose_incident")
            assert {t.name for t in await lab.list_tools()} == expected

    asyncio.run(inspect())
