"""MCP tools that belong to this subject, and what the agent is told about it.

Core tools (read, navigate, author, converse) live in ``agent_core.tools`` and
stay the same in any project. The tools here act on the stack collection and
the three editable demo tables. Every one follows the same contract: take the
caller's ``revision``, describe the change as a function of the workspace, and
return ``console.change(...)``.
"""

from typing import Annotated, Literal

from fastmcp import FastMCP
from pydantic import Field

from agent_core.catalog import ROOT, interactions
from agent_core.console import Console
from agent_core.domain import pages
from agent_core.domain.stack import Layer, visible
from agent_core.domain.study_tools import register_study
from agent_core.forms import FORM_META, binding, edit_row
from agent_core.levels import OPERATE
from agent_core.surface import Snapshot
from agent_core.workspace import Workspace


def _describe(name: str) -> str:
    entry = interactions(name)
    settings = ", ".join(sorted(entry.settings))
    kind = "Primitive. " if entry.primitive else ""
    return f"{name} — {kind}{entry.description}" + (
        f" Settings: {settings}." if settings else ""
    )


INSTRUCTIONS = """This console is Fieldwork, a working tour of the technologies and
opinions in its own repository: MCP as the interface for people and the agent, A2UI
surfaces from a closed catalog, AG-UI streaming, Python with Pydantic AI, one SQLite
workspace, native web platform features and deterministic tests. The built-in pages
state each opinion as a bet with its costs. When asked why the project works this
way, answer from those bets and show the relevant Bets or Flow block with
render_inline rather than reciting it. The Ladder block explains the four levels of
agent involvement; use it when asked how much the agent should or can do.
Use read_console.sources for required dataset names and read_console.layers for
layer choices. Use only the registered blocks and settings below.
For layouts, children are nested primitives with component, optional text and
optional children. Only primitive entries may be nested. Use at most 12 children
per layout, 4 levels below a block, 32 items and 4000 characters per tree.
For custom cards, start with a short sentence-case Text title. Put metrics in
a Row of Columns, each with a brief Text label and a separate Text value. Use
a List for tasks. Avoid filler subtitles. Inputs stay in the browser and never
submit data. Button resets inputs and takes no text or children.
""" + "\n".join(_describe(name) for name in ROOT.allowed_children or ())

EDITS = """Change demo records with update_demo_status, update_eval_scenario or
update_sync_demo only when asked. Read the current values first, with render_inline
on the Records dataset if needed, and keep fields the user did not mention."""

DEMO = binding("MCP Form Demos", "demo", demo="Demo", focus="Focus", status="Status")
SCENARIO = binding(
    "Testing & Evals", "scenario", scenario="Scenario", runner="Runner", state="State"
)
SYNC = binding(
    "Sync & Polling Sandbox",
    "channel",
    channel="Channel",
    mode="Mode",
    seconds="Interval (sec)",
)


def register(server: FastMCP, console: Console) -> None:
    register_stack(server, console)
    for app in pages.APPLICATIONS:
        app.register(server, console)
    register_study(server, console)
    register_forms(server, console)


def register_stack(server: FastMCP, console: Console) -> None:
    @server.tool(tags={OPERATE})
    def filter_stack(revision: int, layer: Layer, scope: int | None = None) -> Snapshot:
        """Filter the stack by layer. Pass scope to filter one pinned block instead."""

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

        return console.change(revision, apply)

    @server.tool(tags={OPERATE})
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

        return console.change(revision, apply)


def register_forms(server: FastMCP, console: Console) -> None:
    @server.tool(tags={OPERATE}, title="Update demo", meta={FORM_META: DEMO})
    def update_demo_status(
        revision: int,
        demo: Literal[
            "Layer filter", "Inline preview", "Branch topic", "In-place edit"
        ],
        focus: Literal["Direct UI", "Agent", "Conversations", "Workbenches"],
        status: Literal["Try next", "In progress", "Explored"],
    ) -> Snapshot:
        """Update the focus area and walkthrough status for a hands-on demo."""
        return console.change(
            revision,
            lambda ws: edit_row(ws, DEMO, demo=demo, focus=focus, status=status),
        )

    @server.tool(tags={OPERATE}, title="Update scenario", meta={FORM_META: SCENARIO})
    def update_eval_scenario(
        revision: int,
        scenario: Literal["EVAL-01", "EVAL-02", "EVAL-03", "EVAL-04"],
        runner: Literal["Pydantic Evals", "Vitest", "Pytest", "Hypragent"],
        state: Literal["Queued", "Running", "Verified"],
    ) -> Snapshot:
        """Change the runner and verification state of a sample scenario."""
        return console.change(
            revision,
            lambda ws: edit_row(
                ws, SCENARIO, scenario=scenario, runner=runner, state=state
            ),
        )

    @server.tool(tags={OPERATE}, title="Tune sandbox", meta={FORM_META: SYNC})
    def update_sync_demo(
        revision: int,
        channel: Literal["Workspace sync", "Active thread", "Directory poll"],
        mode: Literal["Auto", "On focus", "Manual"],
        seconds: Annotated[
            int,
            Field(
                ge=1,
                le=60,
                description="Sample polling interval in seconds, from 1 to 60.",
            ),
        ],
    ) -> Snapshot:
        """Change the sample sync mode and interval. Live timers are unaffected."""
        return console.change(
            revision,
            lambda ws: edit_row(
                ws, SYNC, channel=channel, mode=mode, seconds=str(seconds)
            ),
        )
