"""The collection every page can filter and select from.

Here it is the list of technologies this repository is built with. In another
project it would be tickets, hosts or orders. The console only assumes three
things about it: rows have a unique ``name``, each row belongs to one ``layer``
(the facet the page filters by), and one row can be selected at a time.

Summary, Layers and StackTable blocks all read ``stack_model``. The workspace
stores the active layer and selection; this module owns the rows.
"""

from typing import Any, Literal

# "All" is the unfiltered view. The rest are the facet values, in display order.
Layer = Literal["All", "Protocols", "Python", "Web"]
LAYERS: tuple[Layer, ...] = ("Protocols", "Python", "Web")

TECHNOLOGIES: list[dict[str, str]] = [
    {
        "name": name,
        "layer": layer,
        "stage": stage,
        "role": role,
        "why": why,
        "where": where,
    }
    for name, layer, stage, role, why, where in [
        (
            "FastMCP",
            "Protocols",
            "Runtime",
            "One tool server for both callers",
            "Each action is a Python function registered once. The browser "
            "reaches it over Streamable HTTP and the agent calls it in process.",
            "src/agent_core/tools.py",
        ),
        (
            "A2UI 1.0",
            "Protocols",
            "Runtime",
            "Pages as declarative surfaces",
            "A page travels as data that names components from a closed "
            "catalog, so neither an agent nor an imported file can carry markup.",
            "src/agent_core/surface.py",
        ),
        (
            "AG-UI",
            "Protocols",
            "Runtime",
            "Chat run and state stream",
            "A standard event vocabulary for streamed text, tool calls and "
            "state, so the chat transport is not a protocol we invented.",
            "src/agent_core/api.py",
        ),
        (
            "Pydantic AI",
            "Python",
            "Runtime",
            "Agent loop and capabilities",
            "The agent is an ordinary typed object. Capabilities attach the "
            "MCP server and the per-turn context without a graph DSL.",
            "src/agent_core/agent.py",
        ),
        (
            "Pydantic AI Harness",
            "Python",
            "Runtime",
            "Durable threads and step ledger",
            "Supplies the SQLite conversation store, forking and step "
            "persistence that a chat product needs and nobody wants to write.",
            "src/agent_core/conversations.py",
        ),
        (
            "Pydantic v2",
            "Python",
            "Runtime",
            "One schema language end to end",
            "The same models validate tool input, define the stored document, "
            "shape exported JSON and serialize the wire payload.",
            "src/agent_core/definitions.py",
        ),
        (
            "FastAPI",
            "Python",
            "Runtime",
            "Thin HTTP transport",
            "Mounts the MCP app, dispatches AG-UI and answers /health. It is "
            "imported in one file and holds no business logic.",
            "src/agent_core/api.py",
        ),
        (
            "SQLite",
            "Python",
            "Runtime",
            "Revisioned workspace store",
            "One file holds the workspace, the conversations and the step "
            "ledger. A revision check inside the write transaction stops lost "
            "updates.",
            "src/agent_core/workspace.py",
        ),
        (
            "Pydantic Evals",
            "Python",
            "Tooling",
            "Person-versus-agent parity cases",
            "Runs each command through a direct call and through the agent, "
            "then expects identical workspaces. Also scores the incident cases.",
            "tests/test_parity.py",
        ),
        (
            "Slop Guard",
            "Python",
            "Tooling",
            "Structure and test integrity ratchet",
            "Compares each change with main. Existing findings may shrink, and "
            "new long functions, copied blocks or skipped tests fail.",
            "slop-guard.toml",
        ),
        (
            "React 19",
            "Web",
            "Runtime",
            "Shell and catalog renderer",
            "Renders the shell and implements each catalog component. It owns "
            "focus, edit chrome and window-local preferences, nothing shared.",
            "agent-web/src/Surface.tsx",
        ),
        (
            "Zod",
            "Web",
            "Runtime",
            "Runtime check of every payload",
            "Every MCP and AG-UI response is parsed before it is rendered, so "
            "drift from the Python models fails loudly in tests.",
            "agent-web/src/lib/console.ts",
        ),
        (
            "Web Platform",
            "Web",
            "Runtime",
            "dialog, container queries, details, inert",
            "Native elements provide modals, disclosure, responsive tables and "
            "focus handling without a component library.",
            "agent-web/src/styles/catalog.css",
        ),
        (
            "Vite & Oxc",
            "Web",
            "Tooling",
            "Dev proxy, tests, lint and format",
            "Vite proxies /mcp and /ag-ui to the API in development. Vitest, "
            "oxlint, oxfmt, tsc and knip keep the client honest.",
            "agent-web/vite.config.ts",
        ),
    ]
]


def visible(layer: Layer) -> list[dict[str, str]]:
    """Rows shown under a layer filter."""
    return [row for row in TECHNOLOGIES if layer in ("All", row["layer"])]


def stack_model(layer: Layer, selected: str | None) -> dict[str, Any]:
    """The data model bound to Summary, Layers and StackTable blocks."""
    rows = visible(layer)
    return {
        "rows": rows,
        "runtime": sum(row["stage"] == "Runtime" for row in rows),
        "selected": selected,
        "layer": layer,
        "counts": {
            name: sum(row["layer"] == name for row in TECHNOLOGIES) for name in LAYERS
        },
    }
