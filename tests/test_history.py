"""Round-trip server-held AG-UI history through multiple app lifetimes."""

import asyncio
import json
from collections.abc import AsyncIterator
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
from agent_core.conversations import Directory, History
from agent_core.settings import Settings
from agent_core.surface import Snapshot
from agent_core.tools import create_server
from agent_core.workbench import Store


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


def test_restart_and_fork(tmp_path: Path) -> None:
    path = tmp_path / "nested" / "workspace.db"

    def call(name: str, **kwargs: Any) -> dict[str, Any]:
        return asyncio.run(tool(path, name, **kwargs))

    def load(thread: str) -> History:
        return History.model_validate(call("read_conversation", thread_id=thread))

    run_turn(path, "console", "Initial request", 1)
    steps = SqliteStepStore(database=path)
    runs = asyncio.run(steps.list_runs(conversation_id="console"))
    assert len(runs) == 1
    assert asyncio.run(steps.list_snapshots(run_id=runs[0].run_id))
    original = load("console")
    assert original.messages is not None and len(original.messages) == 4
    assert original.title == "Initial request"
    key = original.messages[2]["toolCallId"]
    assert (
        call("read_conversation", thread_id="console", version=original.version)[
            "messages"
        ]
        is None
    )
    call(
        "update_preview",
        thread_id="console",
        call_id=key,
        platform="macOS",
        selected="SEA-024",
    )
    assert load("console").changes[key].selected == "SEA-024"
    with pytest.raises(ToolError, match="latest"):
        call("fork_conversation", revision=1)
    fork = Snapshot.model_validate(call("fork_conversation", revision=0))
    assert fork.thread_id is not None and fork.group is None
    assert load(fork.thread_id).changes[key].block.platform == "macOS"
    call("update_preview", thread_id=fork.thread_id, call_id=key, platform="Windows")
    run_turn(path, fork.thread_id, "Chat follow-up", 5)
    assert len(load(fork.thread_id).messages or []) == 6
    assert len(load("console").messages or []) == 4
    assert load("console").changes[key].block.platform == "macOS"
    call("update_preview", thread_id=fork.thread_id, call_id=key, reset=True)
    assert not load(fork.thread_id).changes
    assert load("console").changes[key].selected == "SEA-024"
    call("open_conversation", revision=1, thread_id="console")
    fresh = Snapshot.model_validate(call("restart_console", revision=2))
    assert fresh.thread_id is not None and fresh.thread_id != "console" and fresh.group
    assert load(fresh.thread_id).messages == []
    run_turn(path, fresh.thread_id, "New session", 1)
    assert load("console").title == "Initial request"
    chat = Snapshot.model_validate(call("open_conversation", revision=3))
    assert chat.thread_id is not None and chat.thread_id != fork.thread_id
    call("open_page", revision=4, title=None)
    resumed = Snapshot.model_validate(
        call("open_conversation", revision=5, thread_id=chat.thread_id)
    )
    assert resumed.thread_id == chat.thread_id
    assert load(chat.thread_id).messages == []
    run_turn(path, chat.thread_id, "Ad hoc", 1)
    directory = Directory.model_validate(call("list_conversations"))
    assert len(directory.conversations) == 4
    chats = {r.id: r.source for r in directory.conversations if r.mode == "Chat"}
    assert chats == {fork.thread_id: "console", chat.thread_id: None}
