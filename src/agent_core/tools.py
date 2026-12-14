"""Both the web client and Pydantic AI discover this same MCP server."""

from fastmcp import FastMCP
from pydantic_ai_harness.conversation_store import SqliteConversationStore

from agent_core.conversations import register_conversations
from agent_core.operations import register_operations
from agent_core.surface import Preview, Snapshot, preview, snapshot, visible
from agent_core.workbench import Block, Group, Layer, PageContext, Store, Workspace


def restore_context(ws: Workspace, context: PageContext) -> None:
    """Ignore an obsolete layout instead of applying overrides to unrelated blocks."""
    current = ws.page_context
    if current is None or current.layout != context.layout:
        return
    for index in context.filters:
        ws.scope(index)
    ws.layer = context.layer
    ws.filters = context.filters
    if context.selected is not None and any(
        row["name"] == context.selected
        for layer in (ws.layer, *pinned_layers(ws))
        for row in visible(layer)
    ):
        ws.selected = context.selected


def pinned_layers(ws: Workspace) -> list[Layer]:
    group = ws.group
    if not group:
        return []
    return [
        ws.scope(i)
        for i, block in enumerate(group.pages[ws.page].blocks)
        if block.layer is not None
    ]


def create_server(store: Store, enabled: bool, label: str | None = None) -> FastMCP:
    server = FastMCP("agent-core")
    store.path.parent.mkdir(parents=True, exist_ok=True)
    register_operations(server, store, enabled, label)
    register_conversations(
        server, store, SqliteConversationStore(database=store.path), enabled, label
    )

    @server.tool(annotations={"readOnlyHint": True})
    def read_console() -> Snapshot:
        """Read the current page, workbench definition, data and recent activity."""
        return snapshot(store.read(), enabled, label)

    @server.tool(annotations={"readOnlyHint": True})
    def render_inline(block: Block, selected: str | None = None) -> Preview:
        """Show an interactive component in the Assistant without changing the page."""
        return preview(block, selected, store.read())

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
    def open_page(
        revision: int,
        title: str | None,
        page: int = 0,
        context: PageContext | None = None,
    ) -> Snapshot:
        """Open a page or Conversations. Supply saved page context only to revisit."""

        def apply(ws: Workspace) -> str:
            event = ws.navigate(title, page)
            if context is not None:
                restore_context(ws, context)
            return event

        return snapshot(store.transact(revision, apply), enabled, label)

    @server.tool
    def archive_group(revision: int, title: str) -> Snapshot:
        """Move a custom workbench to the recoverable archive."""
        return snapshot(
            store.transact(revision, lambda ws: ws.archive(title)), enabled, label
        )

    @server.tool
    def restore_group(revision: int, title: str) -> Snapshot:
        """Restore and open a previously archived workbench."""
        return snapshot(
            store.transact(revision, lambda ws: ws.restore(title)), enabled, label
        )

    @server.tool
    def delete_group(revision: int, title: str) -> Snapshot:
        """Permanently delete a previously archived workbench."""
        return snapshot(
            store.transact(revision, lambda ws: ws.delete_archived(title)),
            enabled,
            label,
        )

    @server.tool
    def save_group(
        revision: int, group: Group, replace: str | None = None, page: int | None = None
    ) -> Snapshot:
        """Create/import a workbench, or edit by passing its old name in replace."""

        def apply(ws: Workspace) -> str:
            event = ws.save(group, replace)
            if page is not None and ws.page != page:
                ws.navigate(group.title, page)
            return event

        state = store.transact(revision, apply)
        return snapshot(state, enabled, label)

    register_stack(server, store, enabled, label)
    return server


def register_stack(
    server: FastMCP, store: Store, enabled: bool, label: str | None
) -> None:
    @server.tool
    def filter_stack(revision: int, layer: Layer, scope: int | None = None) -> Snapshot:
        """Filter the stack catalog by layer, or target a pinned block scope."""

        def apply(ws: Workspace) -> str:
            if ws.group is None:
                raise ValueError("Open a page first")
            if scope is None:
                ws.layer = layer
            else:
                ws.scope(scope)
                ws.filters[scope] = layer
            ws.selected = None
            return f"Filtered to {layer} ({len(visible(layer))} technologies)"

        return snapshot(store.transact(revision, apply), enabled, label)

    @server.tool
    def select_technology(
        revision: int, name: str | None, scope: int | None = None
    ) -> Snapshot:
        """Select a visible technology by name, or null to clear the selection."""

        def apply(ws: Workspace) -> str:
            layer = ws.layer if scope is None else ws.scope(scope)
            if ws.group is None or (
                name is not None
                and not any(row["name"] == name for row in visible(layer))
            ):
                raise ValueError("Technology is not visible")
            ws.selected = name
            return f"Selected {name}" if name is not None else "Cleared selection"

        return snapshot(store.transact(revision, apply), enabled, label)
