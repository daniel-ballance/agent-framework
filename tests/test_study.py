"""Study results stay separate from the shared demo and from other sessions."""

import asyncio
from pathlib import Path
from typing import Any

import pytest
from fastmcp import Client
from fastmcp.exceptions import ToolError
from pydantic import ValidationError

from agent_core.domain.study import session_path
from agent_core.settings import Settings
from agent_core.study_report import report
from agent_core.surface import Snapshot
from agent_core.tools import create_server
from agent_core.workspace import CURRENT_ACTOR, Store


def test_study_setup(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.chdir(tmp_path)
    for n in range(1, 6):
        settings = Settings(study=n, database=Path("real.db"), model="claude:unused")
        assert settings.database == session_path(n)
        assert not settings.automations and settings.model == "demo"
    with pytest.raises(ValidationError):
        Settings(study=6)
    assert report()["sessions"] == {} and not session_path(1).exists()

    async def normal() -> None:
        async with Client(create_server(Store(tmp_path / "main.db"), True)) as client:
            with pytest.raises(ToolError, match="dedicated"):
                await client.call_tool("study_step", {"step": "start", "revision": 0})

    asyncio.run(normal())


def test_study_freezes_evidence_separately_from_answers(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.chdir(tmp_path)
    store = Store(session_path(2))
    server = create_server(store, True, study=True)

    async def task() -> None:
        async with Client(server) as client:

            async def call(tool: str, **args: Any) -> Snapshot:
                response = await client.call_tool(
                    tool, {"revision": store.read().revision, **args}
                )
                return Snapshot.model_validate(response.structured_content)

            assert (
                Snapshot.model_validate(
                    (await client.call_tool("read_console")).structured_content
                ).study
                == "ready"
            )
            with CURRENT_ACTOR.set("agent"), pytest.raises(ToolError, match="person"):
                await call("study_step", step="start")
            view = await call("study_step", step="start")
            assert view.study == "working" and view.desk
            draft = view.desk.propose("INC001", "owner", "Jo")
            await call(
                "decide_incident", proposal=draft.model_dump(mode="json"), confirm=True
            )
            group = {
                "title": "Night shift",
                "pages": [
                    {
                        "title": "Work",
                        "blocks": [
                            {
                                "component": "Incidents",
                                "query": {
                                    "priority": "P1",
                                    "owner": "Unassigned",
                                    "sort": "due",
                                },
                            }
                        ],
                    }
                ],
            }
            await call("save_group", group=group)
            assert (await call("study_step", step="finish")).study == "feedback"
            assert report()["submitted"] == 0
            await call("reset_incidents")
            with pytest.raises(ToolError, match="step"):
                await call("study_step", step="start")
            answers = {
                "cause": "update",
                "visibility": "current row",
                "approval": "my click",
                "saved": "owner",
                "hesitation": "unsure",
                "help": "alone",
                "assistant": "yes",
            }
            view = await call("study_step", step="submit", answers=answers)
            assert view.study == "done" and "my click" not in view.model_dump_json()
            with pytest.raises(ToolError, match="step"):
                await call("study_step", step="submit", answers=answers)

    asyncio.run(task())
    trial = store.read().study
    assert trial and trial.owner == "Jo" and trial.decisions == ["applied"]
    assert trial.handover and trial.feedback
    assert (
        trial.feedback.approval == "my click"
        and trial.feedback.visibility == "current row"
    )
    assert trial.feedback.hesitation == "unsure" and trial.feedback.assistant == "yes"
    data = report()
    assert data["submitted"] == data["both_saved_without_reported_help"] == 1
    assert list(data["sessions"]) == ["P02"]
