"""The lab agent can read and propose. Only the person can decide."""

from uuid import UUID

from fastmcp import FastMCP

from agent_core.console import Console
from agent_core.domain.incidents import (
    Action,
    Desk,
    Detail,
    Proposal,
    Query,
    Results,
    Review,
    Value,
)
from agent_core.levels import OBSERVE, OPERATE
from agent_core.surface import Snapshot
from agent_core.workspace import CURRENT_ACTOR, Workspace


def require_person() -> None:
    if CURRENT_ACTOR.get() != "person":
        raise ValueError("A person must approve this change.")


def register_incidents(server: FastMCP, console: Console) -> None:
    @server.tool(tags={OBSERVE, "application"}, annotations={"readOnlyHint": True})
    def find_incidents(query: Query) -> Results:
        """Find incidents by exact filters. P1 is urgent. Search matches ID or title."""
        return Results(query=query, rows=console.store.read().desk.find(query))

    @server.tool(tags={OBSERVE, "application"}, annotations={"readOnlyHint": True})
    def inspect_incident(record: str) -> Detail:
        """Read one incident and its notes by ID."""
        return Detail(row=console.store.read().desk.get(record))

    @server.tool(
        tags={OPERATE, "application", "proposal"}, annotations={"readOnlyHint": True}
    )
    def propose_incident(record: str, field: Action, value: Value) -> Review:
        """Preview one change. Owners Jo, Sam, Unassigned.

        Status Open, In progress, Resolved. A note is permanent. Saves nothing.
        """
        return Review(proposal=console.store.read().desk.propose(record, field, value))

    @server.tool(tags={OPERATE, "person"})
    def decide_incident(revision: int, proposal: Proposal, confirm: bool) -> Snapshot:
        """Record the person's decision and apply an approved change exactly once."""
        require_person()

        def apply(ws: Workspace) -> str:
            return ws.desk.decide(proposal, confirm, ws.revision + 1)

        result = console.change(revision, apply, record_versioned=True)
        if confirm and console.interrupt:
            raise ValueError("Practice interruption. Check the saved result.")
        return result

    @server.tool(tags={OPERATE, "person"})
    def undo_incident(revision: int, operation: UUID) -> Snapshot:
        """Reverse an assignment or status while the record is unchanged."""
        require_person()

        def apply(ws: Workspace) -> str:
            return ws.desk.undo(operation, ws.revision + 1)

        return console.change(revision, apply, record_versioned=True)

    @server.tool(tags={OPERATE, "person"})
    def reset_incidents(revision: int) -> Snapshot:
        """Restore the sample queue. Keep history and invalidate pending proposals."""
        require_person()

        def apply(ws: Workspace) -> str:
            restored = Desk().rows
            for row in restored:
                row.version = ws.desk.get(row.id).version + 1
            ws.desk.rows = restored
            return "Reset the sample incidents"

        return console.change(revision, apply)
