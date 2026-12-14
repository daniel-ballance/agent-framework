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

            A tool is a typed Python function. It takes the revision the caller
            last saw, describes the change as a function of the workspace and
            returns the new snapshot. This is the whole of `filter_stack`:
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
                "return result.structuredContent;",
            ),
        ),
        records("MCP vs. Separate API"),
    ),
    page(
        "Tool Registry",
        note(
            """
            ## Twenty-four tools, on purpose

            Every tool's name, description and schema is sent to the model on
            every turn, so the registry is a budget. The rule here: a tool is
            something a person would recognise as an action. Reads return the
            whole snapshot instead of one tool per query, and edits replace a
            whole workbench instead of one tool per field.

            What is **not** a tool matters as much. Drawer width, draft text,
            focus, undo notices and file export never leave the browser.

            > **Try it:** open **Wire** at the bottom of the page and click
            around. Polling reads are counted, and every action shows its tool
            name, arguments and the revision it produced.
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

            The surface id changes only when the layout does. For the same id
            the client swaps the data model and leaves the mounted components,
            and whatever has focus, alone.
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
