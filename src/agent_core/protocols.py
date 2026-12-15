"""MCP discovery and the stateless A2UI v1.0 MCP binding."""

from collections.abc import Mapping, Sequence
from contextvars import ContextVar
from typing import Any, override

from fastmcp import FastMCP
from fastmcp.server.extensions import ServerExtension
from fastmcp.server.middleware import CallNext, Middleware, MiddlewareContext
from fastmcp.tools import Tool, ToolResult
from mcp.types import CLIENT_CAPABILITIES_META_KEY, CallToolRequestParams

from agent_core.catalog import CATALOG
from agent_core.levels import NEEDS

A2UI = "org.a2ui/ui"
# Fieldwork tool metadata. ``make generate-contract`` copies it to the browser.
IN_PLACE = "agent-core/in-place"
CAPABILITIES = CLIENT_CAPABILITIES_META_KEY
# A request can be running on a different server or in an isolated exercise.
# Never mutate the shared built-in datasets when rendering its registry.
DIRECTORY: ContextVar[Sequence[Tool]] = ContextVar("tool_directory", default=())


def registered() -> list[tuple[Tool, str]]:
    entries = []
    for tool in DIRECTORY.get():
        (tag,) = tool.tags.intersection(NEEDS)
        entries.append((tool, tag))
    return entries


def tagged(tag: str) -> frozenset[str]:
    """Names of the tools that declare a trait, read from the live registry."""
    return frozenset(tool.name for tool in DIRECTORY.get() if tag in tool.tags)


def in_place(argument: str | None = None) -> dict[str, Any]:
    """Mark a tool that edits or retires the open place instead of leaving it.

    The browser then replaces its history entry, so Back never returns to a
    workbench that was renamed or archived. Name an ``argument`` when only the
    calls that set it behave this way.
    """
    return {IN_PLACE: argument or True}


def tool_rows(dataset: str) -> list[list[str]]:
    rows: list[list[str]] = []
    for tool, tag in registered():
        audience = (
            "Person only"
            if "person" in tool.tags
            else ("Application" if "application" in tool.tags else "Shared")
        )
        description = " ".join((tool.description or "").split())
        if dataset == "Tools by Level":
            rows.append(
                [
                    tool.name,
                    f"Level {int(NEEDS[tag])}",
                    tag.capitalize(),
                    f"{audience} · {description}",
                ]
            )
        else:
            arguments = ", ".join(tool.parameters.get("required", [])) or "None"
            rows.append(
                [tool.name, f"{audience} · {tag.capitalize()}", arguments, description]
            )
    return rows


def mapping(value: object) -> Mapping[str, Any]:
    return value if isinstance(value, dict) else {}


def supports_catalog(meta: Mapping[str, Any]) -> bool:
    """Prefer modern per-request capabilities, then legacy stateless metadata."""
    client = mapping(meta.get(CAPABILITIES))
    extensions = mapping(client.get("extensions"))
    offered = mapping(extensions.get(A2UI, meta.get("a2ui")))
    capabilities = mapping(offered.get("rendererCapabilities"))
    version = mapping(capabilities.get("1.0"))
    ids = version.get("supportedCatalogIds")
    inline = version.get("inlineCatalogs")
    return (isinstance(ids, list) and CATALOG.id in ids) or (
        isinstance(inline, list)
        and any(mapping(item).get("catalogId") == CATALOG.id for item in inline)
    )


class A2UIExtension(ServerExtension):
    """Advertise the catalog-negotiated v1.0 MCP binding."""

    identifier = A2UI


class Protocols(Middleware):
    """Keep discovery in the same server as the tool, including mounted views."""

    def __init__(self, server: FastMCP) -> None:
        self.server = server

    @override
    async def on_call_tool(
        self,
        context: MiddlewareContext[CallToolRequestParams],
        call_next: CallNext[CallToolRequestParams, ToolResult],
    ) -> ToolResult:
        with DIRECTORY.set(await self.server.list_tools()):
            result = await call_next(context)
        # Keep text and structured content for existing clients and transcripts.
        # Never send UI metadata to a renderer that lacks the custom catalog.
        message = (result.structured_content or {}).get("surface")
        ctx = context.fastmcp_context
        request = ctx.request_context if ctx else None
        meta = mapping(request.meta if request else context.message.meta)
        if message and not result.is_error and supports_catalog(meta):
            result.meta = {
                **(result.meta or {}),
                A2UIExtension.identifier: {"messages": [message]},
            }
        return result
