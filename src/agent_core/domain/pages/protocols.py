"""Protocols: MCP as the interface, A2UI as the page format, AG-UI as the stream."""

from agent_core.domain.pages.blocks import bet, flow, note, page, records, workbench
from agent_core.domain.prose import excerpt

MCP = workbench(
    "MCP Drives the UI",
    page(
        "The Bet",
        bet("One tool surface"),
        note(
            """
            ## What a tool looks like

            A workspace edit takes the revision the caller
            last saw, describes the change as a function of the workspace and
            returns the new snapshot. Here is `filter_stack` in full.
            """,
            excerpt(
                "src/agent_core/domain/tools.py",
                "def filter_stack(",
                "return console.change(revision, apply)",
            ),
            """
            The browser side is one function for every tool. There are no
            per-endpoint clients to write or keep in step.
            """,
            excerpt(
                "agent-web/src/lib/console.ts",
                "export async function request(",
                "return payload;",
            ),
        ),
        records("MCP vs. Separate API"),
    ),
    page(
        "Tool Registry",
        note(
            """
            ## What can the caller discover?

            This table comes from the running MCP server. A person sees all
            registered tools. The agent sees a subset selected by its level,
            the current application and the person's role. The model receives
            the names, descriptions and argument schemas for that subset.

            What is **not** a tool matters as much. Drawer width, draft text,
            focus, undo notices and file export never leave the browser.

            > **Try it:** open **Wire** at the bottom of the page and click
            around. Polling reads are counted, and workspace changes show their
            arguments and the revision they produced.
            """
        ),
        records("MCP Tool Registry"),
    ),
)

A2UI = workbench(
    "A2UI Surfaces",
    page(
        "The Bet",
        bet("Pages are data"),
        flow("A page becomes a surface"),
        records("A2UI vs. Generated UI"),
    ),
    page(
        "Catalog",
        note(
            """
            ## One loop builds every page

            React registers the layout and blocks. `make export-catalog`
            writes the renderer's A2UI catalog into the Python package.
            The layout's `allowedChildren` determine which blocks a person
            can import and which ones the agent sees in MCP tool schemas.
            The table below comes from that same catalog.

            `project` walks the blocks of the open page, gives each an id and
            points it at a path in the data model. Blocks never carry rows.
            """,
            excerpt(
                "src/agent_core/surface.py",
                "for index, block in enumerate(blocks):",
                "data[path] = stack_model(state.scope(index)",
            ),
            """
            ### Why a filter does not steal focus

            Each snapshot has a unique surface id. If the layout key and
            component graph still match, React updates the mounted surface's
            data model in place. The focused control stays mounted.
            """,
            excerpt(
                "agent-web/src/Surface.tsx",
                "useLayoutEffect(() => {",
                "}, [message]);",
            ),
        ),
        records("A2UI Catalog"),
    ),
)

AG_UI = workbench(
    "AG-UI Streaming",
    page(
        "The Bet",
        bet("The server owns the conversation"),
        flow("One turn"),
        note(
            """
            ## The run ends by reading the workspace back

            Text and tool progress stream as they happen. When the model is
            done, the server records the turn and emits one final state event:
            the same snapshot `read_console` gives the browser. Whatever the
            agent changed is on the page before the reply settles.
            """,
            excerpt(
                "src/agent_core/api.py",
                "async def publish(",
                "yield StateSnapshotEvent",
            ),
            """
            > **Honest limits:** the subscription CLI providers answer once per
            step, so their replies arrive in pieces rather than token by token.
            Putting an A2UI surface inside AG-UI state is this project's
            convention, not part of either specification.
            """,
        ),
        records("AG-UI Wire Lifecycle"),
    ),
)
