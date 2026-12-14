"""The MCP server. The browser and the agent both discover exactly these tools.

The browser connects over Streamable HTTP (``api.py`` mounts it at ``/mcp``);
the agent connects in process (``agent.py``). A tool that changes anything
takes the caller's ``revision`` and returns the new ``Snapshot``, so neither
caller has to ask what happened.

Core tools are defined here and work for any subject. Subject tools are
registered by ``agent_core.domain.tools``.
"""

from fastmcp import FastMCP
from pydantic_ai_harness.conversation_store import SqliteConversationStore

from agent_core.console import Console
from agent_core.conversations import register_conversations
from agent_core.definitions import Block, Group, PageContext
from agent_core.domain import tools as domain_tools
from agent_core.levels import COMPOSE, OBSERVE, OPERATE, Level
from agent_core.surface import Preview, Snapshot, preview
from agent_core.workspace import Store, Workspace


def create_server(
    store: Store,
    enabled: bool,
    label: str | None = None,
    level: Level = Level.AGENT,
) -> FastMCP:
    """Build the server. ``enabled`` says whether a model is configured at all."""
    server = FastMCP("agent-core")
    store.path.parent.mkdir(parents=True, exist_ok=True)
    console = Console(store, level if enabled else Level.HUMAN, label)
    register_core(server, console)
    register_conversations(
        server, console, SqliteConversationStore(database=store.path)
    )
    domain_tools.register(server, console)
    return server


def register_core(server: FastMCP, console: Console) -> None:
    @server.tool(tags={OBSERVE}, annotations={"readOnlyHint": True})
    def read_console() -> Snapshot:
        """Read the current page, workbench definition, data and recent activity."""
        return console.read()

    @server.tool(tags={COMPOSE}, annotations={"readOnlyHint": True})
    def render_inline(block: Block, selected: str | None = None) -> Preview:
        """Show an interactive component in the Agent without changing the page."""
        return preview(block, selected, console.store.read())

    @server.tool(tags={OPERATE})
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
                ws.revisit(context)
            return event

        return console.change(revision, apply)

    @server.tool(tags={COMPOSE})
    def save_group(
        revision: int, group: Group, replace: str | None = None, page: int | None = None
    ) -> Snapshot:
        """Create/import a workbench, or edit by passing its old name in replace."""

        def apply(ws: Workspace) -> str:
            event = ws.save(group, replace)
            if page is not None and ws.page != page:
                ws.navigate(group.title, page)
            return event

        return console.change(revision, apply)

    @server.tool(tags={COMPOSE})
    def add_component(
        revision: int, block: Block, title: str | None = None, page: int = 0
    ) -> Snapshot:
        """Add or promote a block to this editable page or open a named destination."""

        def apply(ws: Workspace) -> str:
            if title is not None and (title != ws.active or page != ws.page):
                ws.navigate(title, page)
            return ws.append(block)

        return console.change(revision, apply)

    @server.tool(tags={COMPOSE})
    def archive_group(revision: int, title: str) -> Snapshot:
        """Move a custom workbench to the recoverable archive."""
        return console.change(revision, lambda ws: ws.archive(title))

    @server.tool(tags={COMPOSE})
    def restore_group(revision: int, title: str) -> Snapshot:
        """Restore and open a previously archived workbench."""
        return console.change(revision, lambda ws: ws.restore(title))

    @server.tool(tags={COMPOSE})
    def delete_group(revision: int, title: str) -> Snapshot:
        """Permanently delete a previously archived workbench."""
        return console.change(revision, lambda ws: ws.delete_archived(title))
