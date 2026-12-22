"""Exercise the lint command against fixtures and Pydantic against real files."""

import subprocess
import sys
from pathlib import Path

import pytest
from pydantic import ValidationError

from agent_core.definitions import Group


def test_protocol_lint_rejects_unsafe_examples() -> None:
    example = """
from fastapi import FastAPI
import uvicorn.config
from agent_core.tools import _hidden

@server.tool(tags={OPERATE})
def edit(revision):
    return console.change(0,apply)

@server.tool(tags={OBSERVE})
def bypass():
    return console.store.transact(revision,apply)

@server.tool(tags={COMPOSE})
def missing(revision):
    return console.read()

agent.run('question')
agent.run('question', usage_limits=UsageLimits(request_limit=None))
agent.run('question', usage_limits=UsageLimits(request_limit=4))
Group.model_construct(title="unchecked")
"""
    script = Path(__file__).resolve().parents[1] / "scripts" / "lint_protocols.py"
    result = subprocess.run(
        [sys.executable, str(script), "-"],
        input=example,
        text=True,
        capture_output=True,
    )
    assert result.returncode == 1
    assert "caller's revision" in result.stderr
    assert "bypasses Console.change" in result.stderr
    assert "exactly once" in result.stderr
    assert result.stderr.count("UsageLimits") == 2
    assert "model_construct" in result.stderr
    assert result.stderr.count("Only api.py") == 2
    assert "private one" in result.stderr


@pytest.mark.parametrize(
    ("message", "complaint"),
    [
        ("feat(web): add a page\n\nWhy it helps.\n# git comment\n", ""),
        ("fix!: drop a field\n", ""),
        ("Add a page\n", "type(scope)"),
        ("feat: add a page.\n", "type(scope)"),
        ("wip: add a page\n", "type(scope)"),
        (f"feat: {'a' * 100}\n", "100 characters"),
        ("feat: add a page\nNo gap\n", "blank line"),
    ],
)
def test_commit_messages(message: str, complaint: str, tmp_path: Path) -> None:
    draft = tmp_path / "COMMIT_EDITMSG"
    draft.write_text(message)
    script = Path(__file__).resolve().parents[1] / "scripts" / "commit_message.py"
    result = subprocess.run(
        [sys.executable, str(script), str(draft)], text=True, capture_output=True
    )
    assert result.returncode == bool(complaint), result.stderr
    assert complaint in result.stderr


def test_pydantic_boundaries_use_v2_validation() -> None:
    doc = {
        "title": "Valid",
        "pages": [{"title": "Page", "blocks": [{"component": "Note"}]}],
    }
    group = Group.model_validate(doc)
    assert Group.model_validate_json(group.model_dump_json()) == group
    for invalid in (
        {**doc, "extra": True},
        {**doc, "pages": [{"title": "Page", "tools": []}]},
        {
            **doc,
            "pages": [
                {"title": "Page", "blocks": [{"component": "Note", "tool": "act"}]}
            ],
        },
    ):
        with pytest.raises(ValidationError, match="extra_forbidden"):
            Group.model_validate(invalid)
