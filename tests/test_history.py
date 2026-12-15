"""Round-trip server-held AG-UI history, Ongoing continuity, and older topic ids."""

import asyncio
import json
import sqlite3
from collections.abc import AsyncIterator, Callable
from contextlib import closing
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from fastmcp import Client
from fastmcp.exceptions import ToolError
from pydantic_ai.messages import ModelMessage
from pydantic_ai.models.function import AgentInfo, DeltaToolCall, FunctionModel
from pydantic_ai_harness.step_persistence import SqliteStepStore

from agent_core.agent import latest_turn_data
from agent_core.api import create_app
from agent_core.conversations import Directory, History, Thread
from agent_core.definitions import Block, Group, Page
from agent_core.settings import Settings
from agent_core.surface import Snapshot
from agent_core.tools import create_server
from agent_core.workspace import Store


def run_turn(path: Path, thread: str, prompt: str, expected: int) -> None:
    async def respond(
        messages: list[ModelMessage], info: AgentInfo
    ) -> AsyncIterator[str | dict[int, DeltaToolCall]]:
        assert len(messages) in (expected, expected + 2)
        if len(messages) == 1:
            yield {
                0: DeltaToolCall(
                    name="render_inline",
                    json_args='{"block":{"component":"StackTable","layer":"Web"}}',
                )
            }
        else:
            yield "Saved reply"

    app = create_app(Settings(database=path), FunctionModel(stream_function=respond))
    with TestClient(app) as client:
        result = client.post(
            "/ag-ui",
            json={
                "threadId": thread,
                "runId": prompt,
                "messages": [{"id": prompt, "role": "user", "content": prompt}],
                "state": {},
                "tools": [],
                "context": [],
                "forwardedProps": {},
                "protocolVersion": "1.0.0",
            },
            headers={"accept": "text/event-stream"},
        )
    events = [
        json.loads(line[5:])
        for line in result.text.splitlines()
        if line.startswith("data:")
    ]
    assert events[-1]["type"] == "RUN_FINISHED", result.text
    assert any(e.get("name") == "pydantic_ai_conversation_saved" for e in events)


def tool_client(path: Path) -> Callable[..., dict[str, Any]]:
    """Reuse the registry across requests, as a running API does."""
    server = create_server(Store(path), True)

    async def request(name: str, args: dict[str, Any]) -> dict[str, Any]:
        async with Client(server) as client:
            result = await client.call_tool(name, args)
            assert result.structured_content is not None
            return result.structured_content

    def call(name: str, /, **kwargs: Any) -> dict[str, Any]:
        return asyncio.run(request(name, kwargs))

    return call


def test_ongoing_fork_in_place_and_previews(tmp_path: Path) -> None:
    path = tmp_path / "nested" / "workspace.db"

    call = tool_client(path)

    def load(thread: str) -> History:
        return History.model_validate(call("read_conversation", thread_id=thread))

    initial = Snapshot.model_validate(call("read_console"))
    assert initial.ongoing_id == "ongoing"
    assert initial.group is not None
    start_page = initial.group.title

    run_turn(path, "ongoing", "Initial request", 1)
    steps = SqliteStepStore(database=path)
    runs = asyncio.run(steps.list_runs(conversation_id="ongoing"))
    assert len(runs) == 1
    assert asyncio.run(steps.list_snapshots(run_id=runs[0].run_id))

    original = load("ongoing")
    assert original.messages is not None and len(original.messages) == 4
    assert original.title == "Ongoing"
    assert original.earlier == []
    key = original.messages[2]["toolCallId"]
    assert (
        call("read_conversation", thread_id="ongoing", version=original.version)[
            "messages"
        ]
        is None
    )
    call(
        "update_preview",
        thread_id="ongoing",
        call_id=key,
        layer="Python",
        selected="FastAPI",
    )
    assert load("ongoing").changes[key].selected == "FastAPI"

    # Fork opens a purpose-driven conversation without changing location.
    updated_ongoing = load("ongoing")
    assert updated_ongoing.content_version is not None
    # Stale expected_version is rejected.
    with pytest.raises(ToolError, match="changed"):
        call(
            "fork_conversation",
            thread_id="ongoing",
            expected_version=original.content_version,
        )
    # Unrelated workspace filter edits do not invalidate a valid fork.
    call("filter_stack", revision=0, layer="Web")
    fork = Thread.model_validate(
        call(
            "fork_conversation",
            thread_id="ongoing",
            expected_version=updated_ongoing.content_version,
        )
    )
    assert fork.id.startswith("chat-") and fork.source == "ongoing"
    assert Store(path).read().active == start_page
    assert load(fork.id).changes[key].block.layer == "Python"
    call("update_preview", thread_id=fork.id, call_id=key, layer="Protocols")
    run_turn(path, fork.id, "Chat follow-up", 5)
    assert len(load(fork.id).messages or []) == 6
    assert len(load("ongoing").messages or []) == 4
    assert load("ongoing").changes[key].block.layer == "Python"
    call("update_preview", thread_id=fork.id, call_id=key, reset=True)
    assert not load(fork.id).changes
    assert load("ongoing").changes[key].selected == "FastAPI"


def test_new_topic_and_purpose_driven_directory(tmp_path: Path) -> None:
    path = tmp_path / "topics.db"

    call = tool_client(path)

    def load(thread: str) -> History:
        return History.model_validate(call("read_conversation", thread_id=thread))

    start_page = Snapshot.model_validate(call("read_console")).group
    assert start_page is not None
    run_turn(path, "ongoing", "Initial request", 1)
    fork = Thread.model_validate(call("fork_conversation"))

    # New topic resets model context while surfacing earlier topics on any screen.
    call("open_page", revision=0, title=None)
    with pytest.raises(ToolError, match="changed"):
        call("new_topic", revision=0)
    fresh = Snapshot.model_validate(call("new_topic", revision=1))
    assert fresh.ongoing_id != "ongoing" and fresh.group is None
    # Forking the superseded Ongoing topic is rejected.
    with pytest.raises(ToolError, match="new topic"):
        call("fork_conversation", thread_id="ongoing")
    fresh_history = load(fresh.ongoing_id)
    assert fresh_history.messages == []
    assert [t.id for t in fresh_history.earlier] == ["ongoing"]
    assert fresh_history.earlier[0].title == "Initial request"

    # Updating a preview inside an earlier topic invalidates the active Ongoing version.
    earlier_history = load("ongoing")
    assert earlier_history.messages is not None
    preview_call_id = earlier_history.messages[2]["toolCallId"]
    call(
        "update_preview",
        thread_id="ongoing",
        call_id=preview_call_id,
        layer="Protocols",
    )
    refreshed = History.model_validate(
        call(
            "read_conversation",
            thread_id=fresh.ongoing_id,
            version=fresh_history.version,
        )
    )
    assert refreshed.version != fresh_history.version
    assert refreshed.earlier[0].version != fresh_history.earlier[0].version
    assert load("ongoing").changes[preview_call_id].block.layer == "Protocols"
    run_turn(path, fresh.ongoing_id, "New topic prompt", 1)

    # Start a purpose-driven conversation without changing location.
    call("open_page", revision=2, title=start_page.title, page=0)
    chat = Thread.model_validate(call("start_conversation"))
    assert chat.id.startswith("chat-") and chat.id != fork.id
    assert Store(path).read().active == start_page.title
    assert load(chat.id).messages == []
    assert load(chat.id).exists is True
    assert load("chat-does-not-exist").exists is False
    run_turn(path, chat.id, "Purpose driven", 1)

    # Directory lists purpose-driven conversations only (no Ongoing topics).
    directory = Directory.model_validate(call("list_conversations"))
    chats = {r.id: r.source for r in directory.conversations}
    assert chats == {fork.id: "ongoing", chat.id: None}


def test_older_console_ids_remain_ongoing_topics(tmp_path: Path) -> None:
    path = tmp_path / "older.db"

    call = tool_client(path)

    # Ongoing topics minted before the "ongoing-" prefix used "console" ids.
    run_turn(path, "console", "Old console session", 1)
    run_turn(path, "console-2", "Second console session", 1)
    run_turn(path, "chat-older", "Older purpose chat", 1)
    workspace = json.dumps({"revision": 3, "ongoing_id": "console-2"})
    with closing(sqlite3.connect(path)) as db, db:
        db.execute(
            "CREATE TABLE IF NOT EXISTS workspace (id INTEGER PRIMARY KEY, body TEXT)"
        )
        db.execute("REPLACE INTO workspace VALUES(1, ?)", (workspace,))

    snap = Snapshot.model_validate(call("read_console"))
    assert snap.ongoing_id == "console-2"
    assert snap.group is not None and snap.group.title == "The Bets"

    active_history = History.model_validate(
        call("read_conversation", thread_id=snap.ongoing_id)
    )
    assert active_history.title == "Ongoing"
    assert len(active_history.messages or []) == 4
    assert [t.id for t in active_history.earlier] == ["console"]
    assert active_history.earlier[0].version

    # Directory lists only the saved purpose-driven conversation (no console*).
    directory = Directory.model_validate(call("list_conversations"))
    assert [c.id for c in directory.conversations] == ["chat-older"]

    # A new topic keeps both older topics readable above the divider.
    fresh = Snapshot.model_validate(call("new_topic", revision=3))
    assert fresh.ongoing_id.startswith("ongoing-")
    after_reset = History.model_validate(
        call("read_conversation", thread_id=fresh.ongoing_id)
    )
    assert {t.id for t in after_reset.earlier} == {"console", "console-2"}
    assert (
        len(
            History.model_validate(
                call("read_conversation", thread_id="console")
            ).messages
            or []
        )
        == 4
    )


def test_any_thread_sees_active_page_and_can_act_on_it(tmp_path: Path) -> None:
    path = tmp_path / "active-page.db"
    store = Store(path)
    group = Group(
        title="Ops",
        pages=[Page(title="Overview", blocks=[Block(component="StackTable")])],
    )
    store.transact(0, lambda ws: ws.save(group, None))

    async def add_summary(
        messages: list[ModelMessage], info: AgentInfo
    ) -> AsyncIterator[str | dict[int, DeltaToolCall]]:
        del info
        step = sum(m.kind == "response" for m in messages)
        if step == 0:
            yield {
                0: DeltaToolCall(
                    name="run_code",
                    json_args=json.dumps({"code": "await read_console()"}),
                )
            }
        elif step == 1:
            code = 'await add_component(revision=1, block={"component": "Summary"})'
            yield {
                0: DeltaToolCall(name="run_code", json_args=json.dumps({"code": code}))
            }
        else:
            yield "Added a summary to Ops."

    app = create_app(
        Settings(database=path), FunctionModel(stream_function=add_summary)
    )
    with TestClient(app) as client:
        response = client.post(
            "/ag-ui",
            json={
                "threadId": "chat-purpose-1",
                "runId": "r1",
                "messages": [
                    {"id": "m1", "role": "user", "content": "Add a summary here"}
                ],
                "state": {"revision": 1},
                "tools": [],
                "context": [],
                "forwardedProps": {},
                "protocolVersion": "1.0.0",
            },
            headers={"accept": "text/event-stream"},
        )
    assert "RUN_FINISHED" in response.text
    updated = store.read().group
    assert updated and updated.title == "Ops"
    assert [b.component for b in updated.pages[0].blocks] == [
        "StackTable",
        "Summary",
    ]


def send_simple_turn(
    path: Path,
    thread: str,
    prompt: str,
    run_id: str,
    *,
    state: dict[str, Any] | None = None,
) -> tuple[str, str]:
    captured: list[tuple[str, str]] = []

    async def respond(
        messages: list[ModelMessage], info: AgentInfo
    ) -> AsyncIterator[str | dict[int, DeltaToolCall]]:
        captured.append((str(info.instructions), latest_turn_data(messages)))
        yield "Noted."

    app = create_app(Settings(database=path), FunctionModel(stream_function=respond))
    with TestClient(app) as client:
        res = client.post(
            "/ag-ui",
            json={
                "threadId": thread,
                "runId": run_id,
                "messages": [{"id": f"m-{run_id}", "role": "user", "content": prompt}],
                "state": state or {},
                "tools": [],
                "context": [],
                "forwardedProps": {},
                "protocolVersion": "1.0.0",
            },
            headers={"accept": "text/event-stream"},
        )
    assert "RUN_FINISHED" in res.text, res.text
    return captured[-1]


def test_per_turn_locations_and_activity_since_last_turn(tmp_path: Path) -> None:
    path = tmp_path / "phase2-activity.db"

    call = tool_client(path)

    def load(thread: str) -> History:
        return History.model_validate(call("read_conversation", thread_id=thread))

    # Turn 0 on The Bets > Thesis.
    send_simple_turn(path, "ongoing", "Can you explain how FastMCP works here?", "t0")
    # Run > 8 actions so a short log would evict the navigation trail.
    rev = 0
    call("open_page", revision=rev, title="Web Platform")
    rev += 1
    call("open_page", revision=rev, title="The Bets", page=0)
    rev += 1
    for layer in (
        "Web",
        "Python",
        "Protocols",
        "All",
        "Web",
        "Python",
        "Protocols",
        "Web",
    ):
        call("filter_stack", revision=rev, layer=layer)
        rev += 1
    call("select_technology", revision=rev, name="React 19")
    rev += 1
    call("open_page", revision=rev, title="Web Platform")

    # Turn 1 on Web Platform gets the full trail since Turn 0 with actor + time.
    # Untrusted activity data stays out of operator instructions.
    inst, turn_data = send_simple_turn(
        path, "ongoing", "What have I been doing since we last spoke?", "t1"
    )
    assert "Opened Web Platform" not in inst
    assert "Opened Web Platform" in turn_data
    assert "Filtered to Web" in turn_data
    assert "Selected React 19" in turn_data
    assert "'person'" in turn_data
    assert "UTC" in turn_data

    ongoing = load("ongoing")
    assert [(t.index, t.location) for t in ongoing.turns] == [
        (0, "The Bets \u203a Thesis"),
        (1, "Web Platform"),
    ]


def test_branch_off_rename_and_purposeful_titles(tmp_path: Path) -> None:
    path = tmp_path / "phase2-branch.db"

    call = tool_client(path)

    def load(thread: str) -> History:
        return History.model_validate(call("read_conversation", thread_id=thread))

    send_simple_turn(path, "ongoing", "Check FastMCP setup", "b0")
    call("open_page", revision=0, title="Web Platform")
    send_simple_turn(path, "ongoing", "Review the open demos", "b1")
    ongoing = load("ongoing")

    branched = Thread.model_validate(
        call(
            "fork_conversation",
            thread_id="ongoing",
            expected_version=ongoing.content_version,
            title="Explore FastMCP form demos",
        )
    )
    assert branched.title == "Explore FastMCP form demos"
    assert branched.source == "ongoing"
    assert branched.source_label == "Ongoing"
    assert branched.origin_location == "Web Platform"
    assert Store(path).read().active == "Web Platform"

    ongoing_after = load("ongoing")
    assert len(ongoing_after.branches) == 1
    assert ongoing_after.branches[0].id == branched.id
    assert ongoing_after.branches[0].title == "Explore FastMCP form demos"
    assert ongoing_after.branches[0].after_turn == 2

    branch_history = load(branched.id)
    assert branch_history.source_label == "Ongoing"
    assert branch_history.origin_location == "Web Platform"
    assert len(branch_history.turns) == 2

    # Rename updates both the branch and Ongoing's marker; Ongoing cannot rename.
    renamed = Thread.model_validate(
        call(
            "rename_conversation",
            thread_id=branched.id,
            title="FastMCP form notes",
        )
    )
    assert renamed.title == "FastMCP form notes"
    assert load("ongoing").branches[0].title == "FastMCP form notes"
    with pytest.raises(ToolError, match="Ongoing"):
        call("rename_conversation", thread_id="ongoing", title="Nope")

    # New conversations derive a clean title or preserve an explicit draft title.
    send_simple_turn(
        path, "chat-auto", "Could you please check the Python stack?", "c0"
    )
    assert load("chat-auto").title == "Check the Python stack"
    send_simple_turn(
        path,
        "chat-explicit",
        "Let's begin",
        "c1",
        state={"title": "A2UI catalog review"},
    )
    assert load("chat-explicit").title == "A2UI catalog review"


def test_each_turn_gets_its_own_request_budget(tmp_path: Path) -> None:
    path = tmp_path / "workspace.sqlite3"

    async def respond(
        messages: list[ModelMessage], info: AgentInfo
    ) -> AsyncIterator[str]:
        yield "Reply"

    app = create_app(Settings(database=path), FunctionModel(stream_function=respond))
    with TestClient(app) as client:
        for turn in range(12):
            result = client.post(
                "/ag-ui",
                json={
                    "threadId": "ongoing",
                    "runId": f"run-{turn}",
                    "messages": [
                        {"id": f"m-{turn}", "role": "user", "content": "Hello"}
                    ],
                    "state": {},
                    "tools": [],
                    "context": [],
                    "forwardedProps": {},
                    "protocolVersion": "1.0.0",
                },
                headers={"accept": "text/event-stream"},
            )
            assert '"RUN_FINISHED"' in result.text, f"turn {turn}: {result.text}"


def test_automatic_explanation_and_an_edit_during_the_reply(tmp_path: Path) -> None:
    path = tmp_path / "activity.db"
    store = Store(path)
    store.transact(0, lambda ws: ws.navigate("Live Forms", 0))
    offered: set[str] = set()

    async def explain(
        messages: list[ModelMessage], info: AgentInfo
    ) -> AsyncIterator[str | dict[int, DeltaToolCall]]:
        del messages
        offered.update(t.name for t in info.function_tools)
        assert "automatic explanation" in str(info.instructions)
        # A person changes pages after the model has received its context.
        store.transact(1, lambda ws: ws.navigate("The Bets", 1))
        yield "The form changed."

    with TestClient(
        create_app(Settings(database=path), FunctionModel(stream_function=explain))
    ) as client:
        result = client.post(
            "/ag-ui",
            json={
                "threadId": "ongoing",
                "runId": "explain",
                "state": {"explain": True},
                "messages": [
                    {"id": "auto", "role": "user", "content": "Explain my action"}
                ],
                "tools": [],
                "context": [],
                "forwardedProps": {},
                "protocolVersion": "1.0.0",
            },
            headers={"accept": "text/event-stream"},
        )
    assert "RUN_FINISHED" in result.text
    saved = History.model_validate(
        tool_client(path)("read_conversation", thread_id="ongoing")
    )
    assert saved.turns[-1].automatic
    assert "render_inline" in offered and "update_demo_status" not in offered
    assert "save_group" not in offered and "open_page" not in offered
    next_inst, next_turn = send_simple_turn(path, "ongoing", "What changed?", "after")
    assert "Opened The Bets" not in next_inst and "Opened The Bets" in next_turn
    for i in range(2, 54):
        store.transact(i, lambda ws: ws.navigate("Live Forms", 0))
    later_inst, later = send_simple_turn(path, "ongoing", "What changed?", "later")
    assert "activity is incomplete" not in later_inst
    assert "activity is incomplete" in later


def test_the_server_resolves_a_table_selection_on_the_current_page(
    tmp_path: Path,
) -> None:
    path = tmp_path / "selection.db"
    store = Store(path)
    store.transact(0, lambda ws: ws.navigate("Live Forms", 0))
    state = {
        "record": {"dataset": "MCP Form Demos", "key": "Layer filter"},
        "builder": False,
    }
    instructions, turn_data = send_simple_turn(
        path, "ongoing", "What is this?", "row", state=state
    )
    assert "Selected row" not in instructions
    assert "Selected row" in turn_data and "A2UI + FastMCP" in turn_data
    assert "delete_group" not in instructions and "delete_group" not in turn_data
    store.transact(1, lambda ws: ws.navigate("The Bets", 0))
    instructions, turn_data = send_simple_turn(
        path, "ongoing", "What is this?", "gone", state=state
    )
    assert "unavailable or ambiguous" not in instructions
    assert "unavailable or ambiguous" in turn_data


def test_agent_resolves_a_selected_row_from_mcp_discovery(tmp_path: Path) -> None:
    path = tmp_path / "registry.db"
    Store(path).transact(0, lambda ws: ws.navigate("MCP Drives the UI", 1))
    instructions, turn_data = send_simple_turn(
        path,
        "ongoing",
        "What is this?",
        "row",
        state={"record": {"dataset": "MCP Tool Registry", "key": "filter_stack"}},
    )
    assert "Selected row" not in instructions
    assert "Selected row" in turn_data
    assert "Filter the stack by layer" in turn_data
