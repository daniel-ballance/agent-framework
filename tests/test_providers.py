"""Run real CLI subprocess plumbing against local fixtures, with no login or network."""

import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from pydantic_ai.exceptions import UnexpectedModelBehavior, UserError
from pydantic_ai.models import override_allow_model_requests

from agent_core.api import create_app
from agent_core.providers import resolve_model
from agent_core.providers.cli import PROGRAMS, parse_reply
from agent_core.settings import Settings
from agent_core.workspace import Store

_SCRIPT = """
import json, os, sys
assert "OPENAI_API_KEY" not in os.environ
payload = sys.stdin.read()
if "--prompt-file" in sys.argv:
    assert "--json-schema" not in sys.argv
    assert '"additionalProperties": false' in payload
else:
    assert "--json-schema" in sys.argv
if "--input-format" in sys.argv:
    payload = json.loads(payload)["message"]["content"]
context = json.loads(payload.split("\\n", 1)[1])
assert "run_code" in context["tools"] and "filter_stack" not in context["tools"]
done = any(p["part_kind"]=="tool-return" for m in context["history"]
           for p in m["parts"])
answer = ({"tool":"","arguments":"{}","answer":"Web selected."} if done else
    {"tool":"run_code","arguments":json.dumps(
        {"code":'await filter_stack(revision=0, layer="Web")'}),"answer":""})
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
    # PATH contains only the executable fixture created above.
    with (
        override_allow_model_requests(True),
        TestClient(create_app(settings)) as client,
    ):
        response = client.post(
            "/ag-ui",
            json={
                "threadId": "session",
                "runId": "turn",
                "messages": [{"id": "msg", "role": "user", "content": "Show Web"}],
                "state": {"revision": 0},
                "tools": [],
                "context": [],
                "forwardedProps": {},
            },
            headers={"accept": "text/event-stream"},
        )
    assert "Web selected." in response.text, response.text
    assert "TOOL_CALL_RESULT" in response.text
    assert "code_mode_call" in response.text
    assert Store(settings.database).read().layer == "Web"


def test_model_routing() -> None:
    assert resolve_model("chatgpt:demo") == "openai-codex:demo"
    assert resolve_model("openai:demo") == "openai:demo"
    with pytest.raises(UserError):
        resolve_model("x:")
    with pytest.raises(UnexpectedModelBehavior):
        parse_reply("claude", b'{"is_error":true,"result":"sensitive"}')


def test_cursor_managed_grok_uses_local_validation(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    import asyncio

    from agent_core.providers.cli import complete

    executable = tmp_path / "grok"
    executable.write_text(
        f"#!{sys.executable}\n"
        + """
import json,sys
assert "--json-schema" not in sys.argv
assert "--no-subagents" in sys.argv and "--disable-web-search" in sys.argv
assert sys.argv[sys.argv.index("--tools")+1]==""
prompt=sys.stdin.read()
assert prompt.startswith("Return only a JSON object")
reply={"tool":"","arguments":"{}","answer":"ok"} if prompt.endswith("valid") else {}
print(json.dumps({"text":json.dumps(reply)}))
"""
    )
    executable.chmod(0o700)
    monkeypatch.setenv("PATH", str(tmp_path))
    assert asyncio.run(complete("x", "demo", "valid")).answer == "ok"
    with pytest.raises(UnexpectedModelBehavior):
        asyncio.run(complete("x", "demo", "reject"))
