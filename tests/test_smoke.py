import os
import re
import subprocess
import sys
from pathlib import Path

import httpx2
import pytest
from fastapi.testclient import TestClient
from hypothesis import given
from hypothesis import strategies as st

from agent_core.api import HealthResponse, app
from agent_core.settings import load_settings

client = TestClient(app)


def test_health_endpoint_returns_ok() -> None:
    response = client.get("/health")
    assert response.status_code == 200
    payload = HealthResponse.model_validate(response.json())
    assert payload.status == "ok"


def test_a_real_server_starts_and_answers_health(tmp_path: Path) -> None:
    settings = {
        "AGENT_CORE_DATABASE": str(tmp_path / "health.db"),
        "AGENT_CORE_MODEL": "",
        "AGENT_CORE_AUTOMATIONS": "false",
    }
    command = [sys.executable, "-m", "uvicorn", "agent_core.api:app", "--port", "0"]
    with subprocess.Popen(
        command, env={**os.environ, **settings}, stderr=subprocess.PIPE, text=True
    ) as server:
        try:
            log = iter(server.stderr or ())
            address = next(filter(None, (re.search(r"http://[\d.:]+", x) for x in log)))
            response = httpx2.get(f"{address[0]}/health")
        finally:
            server.terminate()
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


def test_debug_setting(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("AGENT_CORE_DEBUG", "1")
    assert load_settings().debug is True


@given(slug=st.from_regex(r"[a-z0-9-]{1,20}", fullmatch=True))
def test_unknown_routes_return_404(slug: str) -> None:
    response = client.get(f"/__missing__/{slug}")
    assert response.status_code == 404


def test_only_health_and_agent_transports_are_exposed() -> None:
    from fastapi.routing import APIRoute, Mount

    routes = {
        (route.path, method)
        for route in app.routes
        if isinstance(route, APIRoute)
        for method in (route.methods or ())
    }
    assert routes == {("/health", "GET"), ("/ag-ui", "POST")}
    assert [route.path for route in app.routes if isinstance(route, Mount)] == ["/mcp"]
