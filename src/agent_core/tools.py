"""Both the web client and Pydantic AI discover this same MCP server."""

from fastmcp import FastMCP

from agent_core.surface import Preview, Snapshot, preview, snapshot, visible
from agent_core.workbench import Block, Group, Platform, Store, Workspace


def create_server(store: Store, enabled: bool, label: str | None = None) -> FastMCP:
    server = FastMCP("agent-core")

    @server.tool(annotations={"readOnlyHint": True})
    def read_console() -> Snapshot:
        """Read the current page, group definition, data and recent activity."""
        return snapshot(store.read(), enabled, label)

    @server.tool(annotations={"readOnlyHint": True})
    def render_inline(block: Block, selected: str | None = None) -> Preview:
        """Show a single interactive component in chat without changing the page."""
        return preview(block, selected)

    @server.tool
    def add_component(
        revision: int, block: Block, title: str | None = None, page: int = 0
    ) -> Snapshot:
        """Add or promote a block to this editable page or open a named destination."""

        def apply(ws: Workspace) -> str:
            if title is not None and (title != ws.active or page != ws.page):
                ws.navigate(title, page)
            return ws.append(block)

        state = store.transact(revision, apply)
        return snapshot(state, enabled, label)

    @server.tool
    def open_page(revision: int, title: str | None, page: int = 0) -> Snapshot:
        """Open a named group and zero-based page, or null for Agent chat."""
        state = store.transact(revision, lambda ws: ws.navigate(title, page))
        return snapshot(state, enabled, label)

    @server.tool
    def save_group(revision: int, group: Group, replace: str | None = None) -> Snapshot:
        """Create/import and open a group. To edit, specify its old name in replace."""
        state = store.transact(revision, lambda ws: ws.save(group, replace))
        return snapshot(state, enabled, label)

    @server.tool
    def filter_endpoints(
        revision: int, platform: Platform, scope: int | None = None
    ) -> Snapshot:
        """Filter a page or use the scope index of a pinned component."""

        def apply(ws: Workspace) -> str:
            if ws.group is None:
                raise ValueError("Open a page first")
            if scope is None:
                ws.platform = platform
            else:
                ws.scope(scope)
                ws.filters[scope] = platform
            ws.selected = None
            return f"Filtered to {platform} ({len(visible(platform))} endpoints)"

        return snapshot(store.transact(revision, apply), enabled, label)

    @server.tool
    def select_endpoint(
        revision: int, name: str | None, scope: int | None = None
    ) -> Snapshot:
        """Select a visible endpoint by name, or null to clear the selection."""

        def apply(ws: Workspace) -> str:
            platform = ws.platform if scope is None else ws.scope(scope)
            if ws.group is None or (
                name is not None
                and not any(row["name"] == name for row in visible(platform))
            ):
                raise ValueError("Endpoint is not visible")
            ws.selected = name
            return f"Selected {name}" if name is not None else "Cleared selection"

        return snapshot(store.transact(revision, apply), enabled, label)

    return server
