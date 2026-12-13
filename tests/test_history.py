"""Round-trip server-held AG-UI history, Ongoing continuity, and legacy migration."""

import asyncio
import json
import sqlite3
from collections.abc import AsyncIterator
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

from agent_core.api import create_app
from agent_core.conversations import Directory, History, Thread
from agent_core.settings import Settings
from agent_core.surface import Snapshot
from agent_core.tools import create_server
from agent_core.workbench import Block, Group, Page, Store


def run_turn(path: Path, thread: str, prompt: str, expected: int) -> None:
    async def respond(
        messages: list[ModelMessage], info: AgentInfo
    ) -> AsyncIterator[str | dict[int, DeltaToolCall]]:
        assert len(messages) in (expected, expected + 2)
        if len(messages) == 1:
            yield {
                0: DeltaToolCall(
                    name="render_inline",
                    json_args='{"block":{"component":"EndpointTable","platform":"Linux"}}',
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


async def tool(path: Path, name: str, **kwargs: Any) -> dict[str, Any]:
    async with Client(create_server(Store(path), True)) as client:
        result = await client.call_tool(name, kwargs)
        assert result.structured_content is not None
        return result.structured_content


def test_ongoing_fork_in_place_and_previews(tmp_path: Path) -> None:
    path = tmp_path / "nested" / "workspace.db"

    def call(name: str, **kwargs: Any) -> dict[str, Any]:
        return asyncio.run(tool(path, name, **kwargs))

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
        platform="macOS",
        selected="SEA-024",
    )
    assert load("ongoing").changes[key].selected == "SEA-024"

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
    call("filter_endpoints", revision=0, platform="Linux")
    fork = Thread.model_validate(
        call(
            "fork_conversation",
            thread_id="ongoing",
            expected_version=updated_ongoing.content_version,
        )
    )
    assert fork.id.startswith("chat-") and fork.source == "ongoing"
    assert Store(path).read().active == start_page
    assert load(fork.id).changes[key].block.platform == "macOS"
    call("update_preview", thread_id=fork.id, call_id=key, platform="Windows")
    run_turn(path, fork.id, "Chat follow-up", 5)
    assert len(load(fork.id).messages or []) == 6
    assert len(load("ongoing").messages or []) == 4
    assert load("ongoing").changes[key].block.platform == "macOS"
    call("update_preview", thread_id=fork.id, call_id=key, reset=True)
    assert not load(fork.id).changes
    assert load("ongoing").changes[key].selected == "SEA-024"


def test_new_topic_and_purpose_driven_directory(tmp_path: Path) -> None:
    path = tmp_path / "topics.db"

    def call(name: str, **kwargs: Any) -> dict[str, Any]:
        return asyncio.run(tool(path, name, **kwargs))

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
        platform="Windows",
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
    assert load("ongoing").changes[preview_call_id].block.platform == "Windows"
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


def test_legacy_database_upgrades_end_to_end(tmp_path: Path) -> None:
    path = tmp_path / "legacy.db"

    def call(name: str, **kwargs: Any) -> dict[str, Any]:
        return asyncio.run(tool(path, name, **kwargs))

    # Seed an old-shape SQLite DB with console*, a saved chat, and legacy workspace.
    run_turn(path, "console", "Old console session", 1)
    run_turn(path, "console-2", "Second console session", 1)
    run_turn(path, "chat-legacy", "Legacy purpose chat", 1)
    legacy_workspace = json.dumps(
        {
            "revision": 3,
            "active": "Inventory",
            "console_id": "console-2",
            "chat_id": "chat-legacy",
            "page": 0,
            "platform": "All",
            "selected": None,
            "filters": {},
            "recent": ["Opened Inventory / Overview"],
        }
    )
    with closing(sqlite3.connect(path)) as db, db:
        db.execute(
            "CREATE TABLE IF NOT EXISTS workspace (id INTEGER PRIMARY KEY, body TEXT)"
        )
        db.execute("REPLACE INTO workspace VALUES(1, ?)", (legacy_workspace,))

    # Reading the upgraded database via MCP maps active & ongoing_id seamlessly.
    snap = Snapshot.model_validate(call("read_console"))
    assert snap.ongoing_id == "console-2"
    assert snap.group is not None and snap.group.title == "Asset Inventory & Visibility"

    active_history = History.model_validate(
        call("read_conversation", thread_id=snap.ongoing_id)
    )
    assert active_history.title == "Ongoing"
    assert len(active_history.messages or []) == 4
    assert [t.id for t in active_history.earlier] == ["console"]
    assert active_history.earlier[0].version

    # Directory lists only the saved purpose-driven conversation (no console*).
    directory = Directory.model_validate(call("list_conversations"))
    assert [c.id for c in directory.conversations] == ["chat-legacy"]

    # New topic after upgrade keeps both legacy console* topics readable above.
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
        pages=[Page(title="Overview", blocks=[Block(component="EndpointTable")])],
    )
    store.transact(0, lambda ws: ws.save(group, None))

    async def add_summary(
        messages: list[ModelMessage], info: AgentInfo
    ) -> AsyncIterator[str | dict[int, DeltaToolCall]]:
        if len(messages) == 1:
            yield {0: DeltaToolCall(name="read_console", json_args="{}")}
        elif len(messages) == 3:
            yield {
                0: DeltaToolCall(
                    name="add_component",
                    json_args=json.dumps(
                        {"revision": 1, "block": {"component": "Summary"}}
                    ),
                )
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
        "EndpointTable",
        "Summary",
    ]
