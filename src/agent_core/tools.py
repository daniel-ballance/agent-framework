"""Both the web client and Pydantic AI discover this same MCP server."""

from fastmcp import FastMCP

from agent_core.surface import Snapshot, snapshot, visible
from agent_core.workbench import Group, Platform, Store, Workspace


def create_server(store: Store, enabled: bool) -> FastMCP:
    server = FastMCP("agent-core")

    @server.tool(annotations={"readOnlyHint": True})
    def read_console() -> Snapshot:
        """Read the current page, group definition, data and recent activity."""
        return snapshot(store.read(), enabled)

    @server.tool
    def open_page(revision: int, title: str | None, page: int = 0) -> Snapshot:
        """Open a named group and zero-based page, or null for Agent chat."""
        state = store.transact(revision, lambda ws: ws.navigate(title, page))
        return snapshot(state, enabled)

    @server.tool
    def save_group(revision: int, group: Group, replace: str | None = None) -> Snapshot:
        """Create/import and open a group. To edit, specify its old name in replace."""
        state = store.transact(revision, lambda ws: ws.save(group, replace))
        return snapshot(state, enabled)

    @server.tool
    def filter_endpoints(revision: int, platform: Platform) -> Snapshot:
        """Filter this page by platform. All clears the filter and selection."""

        def apply(ws: Workspace) -> str:
            if ws.group is None:
                raise ValueError("Open a page first")
            ws.platform, ws.selected = platform, None
            return f"Filtered to {platform} ({len(visible(ws))} endpoints)"

        return snapshot(store.transact(revision, apply), enabled)

    @server.tool
    def select_endpoint(revision: int, name: str | None) -> Snapshot:
        """Select a visible endpoint by name, or null to clear the selection."""

        def apply(ws: Workspace) -> str:
            if ws.group is None or (
                name is not None and not any(row["name"] == name for row in visible(ws))
            ):
                raise ValueError("Endpoint is not visible")
            ws.selected = name
            return f"Selected {name}" if name is not None else "Cleared selection"

        return snapshot(store.transact(revision, apply), enabled)

    return server
