"""Check the MCP transport, result contracts and stateless A2UI v1.0 binding."""

import asyncio
from pathlib import Path
from typing import Any, override

import pytest
from fastapi.testclient import TestClient
from fastmcp import Client
from jsonschema import Draft202012Validator
from mcp.types import CallToolResult, Tool

from agent_core.api import create_app
from agent_core.catalog import CATALOG, ROOT, interactions
from agent_core.levels import NEEDS, OBSERVE
from agent_core.protocols import A2UI, CAPABILITIES, supports_catalog
from agent_core.settings import Settings
from agent_core.surface import Snapshot
from agent_core.tools import create_server
from agent_core.workspace import Store

HEADERS = {"accept": "application/json, text/event-stream"}
RENDERER = {"rendererCapabilities": {"1.0": {"supportedCatalogIds": [CATALOG.id]}}}


def test_mcp_checks_browser_origins(tmp_path: Path) -> None:
    settings = Settings(database=tmp_path / "test.db", model=None, automations=False)
    with TestClient(create_app(settings), base_url="http://127.0.0.1:18888") as client:
        body = {"jsonrpc": "2.0", "id": 1, "method": "tools/list", "params": {}}
        for origin in ("https://untrusted.invalid", "null", ""):
            response = client.post(
                "/mcp/", headers={**HEADERS, "origin": origin}, json=body
            )
            assert response.status_code == 403, origin
        duplicate = [
            *HEADERS.items(),
            ("origin", "http://localhost:8888"),
            ("origin", "https://untrusted.invalid"),
        ]
        assert client.post("/mcp/", headers=duplicate, json=body).status_code == 403
        for headers in (HEADERS, {**HEADERS, "origin": "http://localhost:8888"}):
            response = client.post("/mcp/", headers=headers, json=body)
            assert response.status_code == 200
            assert response.json()["result"]["tools"]


def check_contract(tool: Tool, tags: set[str]) -> None:
    (tag,) = tags.intersection(NEEDS)
    read = tag == OBSERVE or "proposal" in tags
    assert bool(tool.annotations and tool.annotations.read_only_hint) == read, tool.name
    assert tool.output_schema is not None, tool.name
    Draft202012Validator.check_schema(tool.input_schema)
    Draft202012Validator.check_schema(tool.output_schema)
    if read or "history" in tags:
        return
    assert "revision" in tool.input_schema.get("required", []), tool.name
    assert tool.input_schema["properties"]["revision"]["type"] == "integer"
    assert set(tool.output_schema["properties"]) == {
        field.serialization_alias or name
        for name, field in Snapshot.model_fields.items()
    }, tool.name


def test_tool_contracts_and_catalog_actions(tmp_path: Path) -> None:
    server = create_server(Store(tmp_path / "db"), False)

    async def exercise() -> None:
        async with Client(server) as client:
            tools = {tool.name: tool for tool in await client.list_tools()}
            for entry in await server.list_tools():
                check_contract(tools[entry.name], entry.tags)
            for name in ROOT.allowed_children or []:
                for tool in interactions(name).actions.values():
                    assert tool in tools, (name, tool)
            for name in ("read_console", "list_conversations", "list_automations"):
                result = await client.call_tool(name)
                Draft202012Validator(tools[name].output_schema).validate(
                    result.structured_content
                )
            write = tools["save_group"].model_copy(deep=True)
            write.input_schema["required"].remove("revision")
            with pytest.raises(AssertionError, match="save_group"):
                check_contract(write, {"compose"})
            read = tools["read_console"].model_copy(update={"annotations": None})
            with pytest.raises(AssertionError, match="read_console"):
                check_contract(read, {OBSERVE})

    asyncio.run(exercise())


def test_stateless_extension_negotiation_and_fallback(tmp_path: Path) -> None:
    unsupported = {
        "rendererCapabilities": {"1.0": {"supportedCatalogIds": ["urn:other"]}}
    }
    legacy = {"a2ui": RENDERER}
    modern = {CAPABILITIES: {"extensions": {A2UI: RENDERER}}}
    assert supports_catalog(modern)
    # An explicitly empty or malformed modern declaration takes precedence.
    for declaration in ({}, {"rendererCapabilities": {}}, None):
        assert not supports_catalog(
            {**legacy, CAPABILITIES: {"extensions": {A2UI: declaration}}}
        )
    assert not supports_catalog(
        {**legacy, CAPABILITIES: {"extensions": {A2UI: unsupported}}}
    )
    assert supports_catalog(
        {
            "a2ui": {
                "rendererCapabilities": {"1.0": {"inlineCatalogs": [CATALOG.to_json()]}}
            }
        }
    )
    settings = Settings(database=tmp_path / "db", model=None, automations=False)
    with TestClient(create_app(settings)) as client:

        def call(meta: dict[str, Any], component: str = "Note") -> CallToolResult:
            response = client.post(
                "/mcp/",
                headers=HEADERS,
                json={
                    "jsonrpc": "2.0",
                    "id": 1,
                    "method": "tools/call",
                    "params": {
                        "name": "render_inline",
                        "arguments": {"block": {"component": component}},
                        "_meta": meta,
                    },
                },
            )
            return CallToolResult.model_validate(response.json()["result"])

        result = call(legacy)
        assert (
            not result.is_error
            and result.structured_content is not None
            and result.meta is not None
        )
        assert result.meta[A2UI]["messages"] == [result.structured_content["surface"]]
        for meta in ({}, {"a2ui": unsupported}):
            fallback = call(meta)
            assert A2UI not in (fallback.meta or {})
            assert fallback.structured_content and fallback.content[0].type == "text"
        error = call(legacy, "Invalid")
        assert error.is_error and A2UI not in (error.meta or {})


def test_modern_client_and_server_negotiate_the_catalog(tmp_path: Path) -> None:
    from mcp.client.extension import ClientExtension

    class Renderer(ClientExtension):
        identifier = A2UI

        @override
        def settings(self) -> dict[str, Any]:
            return RENDERER

    server = create_server(Store(tmp_path / "db"), False)

    async def run() -> None:
        async with Client(server, extensions=[Renderer()]) as client:
            result = await client.call_tool("read_console")
            assert result.meta is not None and result.structured_content is not None
            assert result.meta[Renderer.identifier]["messages"] == [
                result.structured_content["surface"]
            ]
        async with Client(server) as plain:
            fallback = await plain.call_tool("read_console")
            assert A2UI not in (fallback.meta or {})

    asyncio.run(run())


def test_malformed_ag_ui_input_cannot_start_a_run(tmp_path: Path) -> None:
    settings = Settings(
        database=tmp_path / "invalid.db", model="demo", automations=False
    )
    with TestClient(create_app(settings)) as client:
        body = {
            "threadId": "ongoing",
            "runId": "bad-input",
            "messages": [{"id": "m", "role": "user", "content": "Show Web"}],
            "tools": [],
            "context": [],
            "forwardedProps": {},
            "state": {},
        }
        for invalid in (
            {"state": {"revision": -1}},
            {"state": {"application": "unvalidated"}},
            {"messages": [{"role": "user"}]},
        ):
            response = client.post("/ag-ui", json={**body, **invalid})
            assert response.status_code == 409 and "RUN_STARTED" not in response.text
    assert Store(settings.database).read().revision == 0
