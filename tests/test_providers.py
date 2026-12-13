"""Run real CLI subprocess plumbing against local fixtures, with no login or network."""

import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from pydantic_ai.exceptions import UnexpectedModelBehavior, UserError

from agent_core.api import create_app
from agent_core.providers import resolve_model
from agent_core.providers.cli import PROGRAMS, parse_reply
from agent_core.settings import Settings
from agent_core.workbench import Store

_SCRIPT = """
import json, os, sys
assert "OPENAI_API_KEY" not in os.environ
assert "--json-schema" in sys.argv
payload = sys.stdin.read()
if "--input-format" in sys.argv:
    payload = json.loads(payload)["message"]["content"]
context = json.loads(payload.split("\\n", 1)[1])
assert "filter_endpoints" in context["tools"]
done = any(p["part_kind"]=="tool-return" for m in context["history"]
           for p in m["parts"])
answer = ({"tool":"","arguments":"{}","answer":"Linux selected."} if done else
    {"tool":"filter_endpoints","arguments":json.dumps(
        {"revision":0,"platform":"Linux"}),"answer":""})
if "--input-format" in sys.argv:
    print(json.dumps({"event":"result","result":{"structured_output":answer}}))
elif "--prompt-file" in sys.argv:
    print(json.dumps({"text":json.dumps(answer)}))
else:
    print(json.dumps({"structured_output":answer}))
"""


@pytest.mark.parametrize("prefix", list(PROGRAMS))
def test_subscription_loop(
    prefix: str, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    executable = tmp_path / PROGRAMS[prefix]
    executable.write_text(f"#!{sys.executable}\n" + _SCRIPT)
    executable.chmod(0o700)
    monkeypatch.setenv("PATH", str(tmp_path))
    monkeypatch.setenv("OPENAI_API_KEY", "unused")
    settings = Settings(database=tmp_path / "test.db", model=f"{prefix}:demo")
    with TestClient(create_app(settings)) as client:
        response = client.post(
            "/ag-ui",
            json={
                "threadId": "session",
                "runId": "turn",
                "messages": [{"id": "msg", "role": "user", "content": "Show Linux"}],
                "state": {"revision": 0},
                "tools": [],
                "context": [],
                "forwardedProps": {},
            },
            headers={"accept": "text/event-stream"},
        )
    assert "Linux selected." in response.text, response.text
    assert "TOOL_CALL_RESULT" in response.text
    assert Store(settings.database).read().platform == "Linux"


def test_model_routing() -> None:
    assert resolve_model("chatgpt:demo") == "openai-codex:demo"
    assert resolve_model("openai:demo") == "openai:demo"
    with pytest.raises(UserError):
        resolve_model("x:")
    with pytest.raises(UnexpectedModelBehavior):
        parse_reply("claude", b'{"is_error":true,"result":"sensitive"}')
