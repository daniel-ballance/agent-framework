"""One MCP registry for the browser and the filtered agent view.

The browser connects over Streamable HTTP (``api.py`` mounts it at ``/mcp``);
the agent connects in process (``agent.py``). A workspace write
takes the caller's ``revision`` and returns the new ``Snapshot``, so neither
caller has to ask what happened.

Core tools are defined here and work for any subject. Subject tools are
registered by ``agent_core.domain.tools``.
"""

from fastmcp import FastMCP
from pydantic import BaseModel
from pydantic_ai_harness.conversation_store import SqliteConversationStore

from agent_core.automation_log import Run
from agent_core.automations import Automation
from agent_core.console import Console
from agent_core.conversations import register_conversations
from agent_core.definitions import Block, Group, PageContext
from agent_core.domain import tools as domain_tools
from agent_core.levels import BUILDER, CARD, COMPOSE, OBSERVE, OPERATE, Level
from agent_core.protocols import A2UIExtension, Protocols, in_place
from agent_core.surface import Preview, Snapshot, Watch, preview, watches
from agent_core.workspace import Store, Workspace


class AutomationDirectory(BaseModel):
    """Every automation with its live match, and the most recent runs."""

    automations: list[Watch]
    runs: list[Run]


def create_server(
    store: Store,
    enabled: bool,
    label: str | None = None,
    level: Level = Level.AGENT,
    *,
    local_lab: bool = False,
    interrupt: bool = False,
    study: bool = False,
) -> FastMCP:
    """Build the server. ``enabled`` says whether a model is configured at all."""
    # Keep Pydantic's local $defs. Expanding every nested Snapshot on each
    # discovery call is expensive and duplicates the same schemas across tools.
    server = FastMCP("agent-core", dereference_schemas=False)
    store.path.parent.mkdir(parents=True, exist_ok=True)
    console = Console(
        store, level if enabled else Level.HUMAN, label, local_lab, interrupt, study
    )
    register_core(server, console)
    register_automations(server, console)
    register_conversations(
        server, console, SqliteConversationStore(database=store.path)
    )
    domain_tools.register(server, console)
    server.add_extension(A2UIExtension())
    server.add_middleware(Protocols(server))
    return server


def register_core(server: FastMCP, console: Console) -> None:
    @server.tool(tags={OBSERVE}, annotations={"readOnlyHint": True})
    def read_console() -> Snapshot:
        """Read the current page, workbench definition, data and recent activity."""
        return console.read()

    @server.tool(tags={OBSERVE, CARD}, annotations={"readOnlyHint": True})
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

    @server.tool(tags={COMPOSE, BUILDER}, meta=in_place("replace"))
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

    @server.tool(tags={COMPOSE, BUILDER})
    def add_component(
        revision: int, block: Block, title: str | None = None, page: int = 0
    ) -> Snapshot:
        """Add or promote a block to this editable page or open a named destination."""

        def apply(ws: Workspace) -> str:
            if title is not None and (title != ws.active or page != ws.page):
                ws.navigate(title, page)
            return ws.append(block)

        return console.change(revision, apply)

    @server.tool(tags={COMPOSE, BUILDER}, meta=in_place())
    def archive_group(revision: int, title: str) -> Snapshot:
        """Move a custom workbench to the recoverable archive."""
        return console.change(revision, lambda ws: ws.archive(title))

    @server.tool(tags={COMPOSE, BUILDER})
    def restore_group(revision: int, title: str) -> Snapshot:
        """Restore and open a previously archived workbench."""
        return console.change(revision, lambda ws: ws.restore(title))

    @server.tool(tags={COMPOSE, BUILDER}, meta=in_place())
    def delete_group(revision: int, title: str) -> Snapshot:
        """Permanently delete a previously archived workbench."""
        return console.change(revision, lambda ws: ws.delete_archived(title))


def register_automations(server: FastMCP, console: Console) -> None:
    @server.tool(tags={OBSERVE}, annotations={"readOnlyHint": True})
    def list_automations() -> AutomationDirectory:
        """List automations, what each matches now, and what recently ran."""
        log = console.log
        listed = watches(console.store.read(), log.read())["automations"]
        return AutomationDirectory(
            automations=[Watch.model_validate(item) for item in listed],
            runs=log.history(),
        )

    @server.tool(tags={COMPOSE})
    def save_automation(
        revision: int, automation: Automation, replace: str | None = None
    ) -> Snapshot:
        """Create an automation, or edit one by passing its old name in replace."""
        return console.change(
            revision, lambda ws: ws.keep_automation(automation, replace)
        )

    @server.tool(tags={COMPOSE, BUILDER})
    def delete_automation(revision: int, title: str) -> Snapshot:
        """Delete an automation. Its past runs stay in Conversations."""
        return console.change(revision, lambda ws: ws.delete_automation(title))

    @server.tool(tags={OPERATE})
    def run_automation_now(revision: int, title: str) -> Snapshot:
        """Run an automation once, without waiting for its schedule."""
        if console.level is Level.HUMAN:
            raise ValueError(
                "Automations run the agent. Set AGENT_CORE_MODEL and a level above 0."
            )
        return console.change(revision, lambda ws: ws.request_run(title))
