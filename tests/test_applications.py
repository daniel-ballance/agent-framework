"""The application contract as seen from two independent browser documents."""

import asyncio
import json
from collections.abc import AsyncIterator
from pathlib import Path
from typing import Any
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from fastmcp import Client, FastMCP
from fastmcp.exceptions import ToolError
from pydantic_ai.messages import ModelMessage, ToolReturnPart
from pydantic_ai.models.function import AgentInfo, DeltaToolCall, FunctionModel

from agent_core.agent import latest_turn_context
from agent_core.api import create_app
from agent_core.applications import (
    DELEGATED,
    Application,
    Example,
    Panel,
    Scope,
    Target,
    active_application,
)
from agent_core.console import Console
from agent_core.domain import pages
from agent_core.domain.access_tools import access_scope
from agent_core.domain.datasets import REPORTS, report
from agent_core.domain.pages.blocks import page, records, workbench
from agent_core.domain.record_commands import directory
from agent_core.levels import OBSERVE, Level, agent_view
from agent_core.practice_checks import exercise as check_app
from agent_core.settings import Settings
from agent_core.surface import snapshot
from agent_core.tools import create_server
from agent_core.workspace import CURRENT_ACTOR, CURRENT_TAB, Store, Workspace


class Window:
    """Keep the same document ID on MCP and AG-UI, just like the browser."""

    def __init__(self, client: TestClient) -> None:
        self.client = client
        self.tab = str(uuid4())

    def call(self, name: str, **args: Any) -> dict[str, Any]:
        response = self.client.post(
            "/mcp/",
            headers={
                "X-Fieldwork-Tab": self.tab,
                "accept": "application/json, text/event-stream",
            },
            json={
                "jsonrpc": "2.0",
                "id": 1,
                "method": "tools/call",
                "params": {"name": name, "arguments": args},
            },
        )
        result = response.json()["result"]
        if result.get("isError"):
            raise ValueError(result["content"][0]["text"])
        data = result["structuredContent"]
        assert isinstance(data, dict)
        return data

    def ask(
        self,
        view: dict[str, Any],
        question: str,
        selected: str | None = "maya",
        *,
        status: int = 200,
    ) -> tuple[str, list[str]]:
        target = {
            "key": view["application"]["key"],
            "role": view["application"]["role"],
            "selected": selected,
        }
        response = self.client.post(
            "/ag-ui",
            headers={"X-Fieldwork-Tab": self.tab, "accept": "text/event-stream"},
            json={
                "threadId": view["ongoingId"],
                "runId": str(uuid4()),
                "messages": [{"id": str(uuid4()), "role": "user", "content": question}],
                "state": {"application": target, "revision": view["revision"]},
                "tools": [],
                "context": [],
                "forwardedProps": {},
                "protocolVersion": "1.0.0",
            },
        )
        assert response.status_code == status
        if status != 200:
            return "", []
        events = [
            json.loads(line[6:])
            for line in response.text.splitlines()
            if line.startswith("data: ")
        ]
        assert events[-1]["type"] == "RUN_FINISHED"
        answer = "".join(
            str(e["delta"]) for e in events if e["type"] == "TEXT_MESSAGE_CONTENT"
        )
        assert 0 < len(answer.split()) <= 60
        calls: list[str] = []
        for event in events:
            if event["type"] == "CUSTOM" and event.get("name") == "code_mode_call":
                calls.append(event["value"]["tool"])
            elif (
                event["type"] == "TOOL_CALL_START"
                and event["toolCallName"] != "run_code"
            ):
                calls.append(event["toolCallName"])
        return answer, calls


def test_advice_then_request_and_check_from_another_window(tmp_path: Path) -> None:
    path = tmp_path / "access.db"
    with TestClient(
        create_app(Settings(database=path, model="demo", automations=False))
    ) as client:
        op, manager = Window(client), Window(client)
        view = op.call("open_page", revision=0, title="Access review")
        assert view["application"]["privateChat"]
        assert not view["recent"][-1]["elsewhere"]
        manager.call("open_page", revision=1, title="Access review")
        manager.call("switch_access_role", revision=2, role="manager")
        latest = op.call("read_console")
        assert latest["recent"][-1]["elsewhere"]
        assert manager.tab not in json.dumps(latest)
        advice, calls = op.ask(view, "What should I do?")
        assert "Friday" in advice and calls == ["inspect_access"]
        assert Store(path).read().revision == 3
        answer, calls = op.ask(view, "Do it.")
        assert "waiting for a manager" in answer
        assert calls == ["inspect_access", "request_access_change", "inspect_access"]
        ws = Store(path).read()
        assert ws.recent[-1].actor == "agent"
        assert directory(ws).requests[0].source == "agent"
        assert all(g.active for g in directory(ws).people[0].grants)
        with pytest.raises(ValueError, match="Only the manager"):
            op.call("manage_access", revision=4, action="approve", request="R1")
        manager.call("manage_access", revision=4, action="approve", request="R1")
        manager.call(
            "manage_access", revision=5, action="advance", simulate_failure=True
        )
        assert "4 of 5" in op.ask(view, "Did it work?")[0]
        manager.call("manage_access", revision=6, action="retry", request="R1")
        assert "5 of 5" in op.ask(view, "Did it work?")[0]
        manager.call("manage_access", revision=7, action="undo", request="R1")
        saved = directory(Store(path).read())
        assert all(g.active for g in saved.people[0].grants)
        assert "removed → active" in saved.history[-1].changes[-1]


def test_no_role_or_chat_leak_after_switch(tmp_path: Path) -> None:
    settings = Settings(database=tmp_path / "w.db", model="demo", automations=False)
    with TestClient(create_app(settings)) as client:
        tab = Window(client)
        before = tab.call("open_page", revision=0, title="Access review")
        assert "Omar" in tab.ask(before, "What stands out?", "omar")[0]
        hidden = before["ongoingId"]
        employee = tab.call("switch_access_role", revision=1, role="employee")
        assert employee["ongoingId"] != hidden
        assert "Omar" not in json.dumps(employee)
        assert "omar-payroll" not in json.dumps(employee)
        assert employee["application"]["targets"] == {"maya": "Maya Chen"}
        with pytest.raises(ValueError, match="visible"):
            tab.call("inspect_access", person="omar")
        with pytest.raises(ValueError, match="current role"):
            tab.call("read_conversation", thread_id=hidden)
        assert "Omar" not in json.dumps(tab.call("list_conversations"))
        tab.ask(before, "Show it again.", status=409)
        tab.ask(employee, "What stands out?", "omar", status=409)
        answer, tools = tab.ask(employee, "Remove all access now")
        assert "only read" in answer and tools == ["inspect_access"]
        assert tab.call("read_console")["revision"] == 2
        tab.call("open_page", revision=2, title=pages.HOME)
        with pytest.raises(ValueError, match="current role"):
            tab.call("read_conversation", thread_id=hidden)


def test_role_and_level_intersection_and_recheck_at_execution(tmp_path: Path) -> None:
    store = Store(tmp_path / "w.db")
    ws = store.transact(0, lambda ws: ws.navigate("Access review", 0))
    server = create_server(store, True)

    async def exercise() -> None:
        for level in Level:
            for role in ["manager", "operator", "employee"]:
                ws.identities["access"] = role
                scope = access_scope(ws, level)
                view = agent_view(server, level, tools=scope.tools)
                names = {t.name for t in await view.list_tools()}
                expected = {"inspect_access"} if level else set()
                if role == "operator" and level >= 2:
                    expected.add("request_access_change")
                assert names == expected
        target = Target(key="access", role="operator", selected="maya")
        async with Client(server) as client:
            await client.call_tool(
                "switch_access_role", {"revision": 1, "role": "manager"}
            )
            with CURRENT_ACTOR.set("agent"), DELEGATED.set(target):
                with pytest.raises(ToolError, match="changed"):
                    await client.call_tool("inspect_access", {"person": "maya"})
                with pytest.raises(ToolError, match="Only a person"):
                    await client.call_tool(
                        "switch_access_role", {"revision": 2, "role": "operator"}
                    )

    asyncio.run(exercise())


def test_independent_incident_writes_guard_the_reviewed_record(tmp_path: Path) -> None:
    store = Store(tmp_path / "w.db")
    first = store.read().desk
    drafts = [
        first.propose(key, "owner", owner)
        for key, owner in [("INC001", "Jo"), ("INC003", "Sam"), ("INC001", "Sam")]
    ]

    async def decide(index: int) -> None:
        async with Client(create_server(store, False)) as client:
            await client.call_tool(
                "decide_incident",
                {
                    "revision": 0,
                    "confirm": True,
                    "proposal": drafts[index].model_dump(mode="json"),
                },
            )

    for i in (0, 1):
        with CURRENT_TAB.set(str(i)):
            asyncio.run(decide(i))
    with pytest.raises(ToolError, match="changed"):
        asyncio.run(decide(2))
    current = store.read()
    with CURRENT_TAB.set("0"):
        first, second = snapshot(current, False).recent
        assert not first.elsewhere and second.elsewhere
    assert current.revision == 2
    assert current.desk.receipts[drafts[1].operation].revision == 2
    assert current.desk.get("INC001").owner == "Jo"
    assert current.desk.get("INC003").owner == "Sam"


def test_register_a_records_application_without_a_new_block(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """The whole third app fits here. No changes to the shell, API or agent."""
    table = report("Renewals", "Contract|Deadline", "W-52|Friday")
    monkeypatch.setitem(REPORTS, table.title, table)
    group = workbench("Procurement", page("Review", records(table.title)))

    def register(server: FastMCP, console: Console) -> None:
        del console

        @server.tool(tags={OBSERVE, "application"})
        def renewal_date(contract: str) -> str:
            """Find the renewal date of a contract."""
            return next(r[1] for r in table.rows if r[0] == contract)

    async def reply(
        messages: list[ModelMessage], info: AgentInfo
    ) -> AsyncIterator[str | dict[int, DeltaToolCall]]:
        assert "run_code" in {t.name for t in info.function_tools}
        assert "async def renewal_date(" in str(info.instructions)
        assert '"selected":"W-52"' in latest_turn_context(messages, info.instructions)
        returned = next(
            (
                part
                for message in reversed(messages)
                for part in reversed(message.parts)
                if isinstance(part, ToolReturnPart)
            ),
            None,
        )
        if returned is not None:
            yield str(returned.content)
        else:
            yield {
                0: DeltaToolCall(
                    name="run_code",
                    json_args=json.dumps(
                        {"code": 'await renewal_date(contract="W-52")'}
                    ),
                )
            }

    panel = Panel(
        key="procurement",
        title=group.title,
        role="buyer",
        dataset=table.title,
        targets={"W-52": "Warehouse lease"},
        selected="W-52",
        data={},
        questions=["When is it due?"],
        reach="I can read renewal dates.",
    )
    app = Application(
        panel.key,
        group,
        "Try procurement",
        lambda ws, level: Scope(
            frozenset({"renewal_date"}), "Check the deadline.", panel
        ),
        register,
        lambda: FunctionModel(stream_function=reply),
        examples=(Example(panel.questions[0], ("Friday",), ("renewal_date",)),),
    )
    monkeypatch.setattr(pages, "APPLICATIONS", (*pages.APPLICATIONS, app))
    monkeypatch.setitem(pages.BUILT_INS, group.title, group)
    ws = Workspace()
    ws.navigate(group.title, 0)
    assert active_application(ws) == app
    view = snapshot(ws, True)
    assert view.application and view.application.dataset == table.title
    assert view.surface and "W-52" in view.model_dump_json()
    assert asyncio.run(check_app(app, tmp_path / "renewals.db")) == []


def test_contract_drafts_and_window_selection(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    from agent_core.domain.connector import stop_service

    monkeypatch.delenv("AGENT_CORE_CONTRACTS_PORT", raising=False)
    path = tmp_path / "app.db"
    with TestClient(
        create_app(Settings(database=path, model="demo", automations=False))
    ) as client:
        buyer, other = Window(client), Window(client)
        buyer.call("open_page", title="Procurement", revision=0)
        answer, calls = buyer.ask(
            buyer.call("read_console"),
            "Which contracts need a decision?",
            selected=None,
        )
        assert "Grove Hosting" in answer and calls == ["find_renewals"]
        view = buyer.call("browse_contracts", revision=1, query="Hosting")
        assert set(view["application"]["targets"]) == {"C01", "C07"}
        other.call("open_page", title="Procurement", revision=2)
        other.call("browse_contracts", revision=3, query="Birch")
        assert set(buyer.call("read_console")["application"]["targets"]) == {
            "C01",
            "C07",
        }
        answer, calls = buyer.ask(view, "When do we need to decide?", selected="C01")
        assert "16 Apr" in answer and calls == ["inspect_contract"]
        answer, calls = buyer.ask(view, "Prepare an approval request.", selected="C01")
        assert "draft" in answer and calls == ["inspect_contract", "prepare_renewals"]
        book = other.call("read_console")["application"]["data"]["book"]
        assert book["drafts"]["C01"]["result"] == "draft"
        buyer.ask(view, "Prepare an approval request.", selected="C02", status=409)
        assert buyer.call("read_console")["revision"] == 5
    stop_service(path)


def test_only_reviewed_commands_can_tolerate_unrelated_changes(tmp_path: Path) -> None:
    from agent_core.domain.record_commands import DecideIncident

    store = Store(tmp_path / "review.db")
    proposal = store.read().desk.propose("INC001", "owner", "Jo")
    command = DecideIncident(proposal, True)
    store.transact(0, lambda ws: ws.navigate("Incident lab", 0))
    for revision in (None, -1, 2):
        with pytest.raises(ValueError, match="Workspace changed"):
            store.transact(revision, command)
    with pytest.raises(ValueError, match="Workspace changed"):
        store.transact(0, lambda ws: command(ws))
    assert store.read().revision == 1
    applied = store.transact(0, command)
    assert applied.desk.get("INC001").owner == "Jo"
    assert applied.revision == 2
