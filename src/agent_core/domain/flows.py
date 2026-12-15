"""Step-by-step diagrams of how one thing travels through the system.

A Flow block renders tracks of steps. Each step names the place in the repo
where it happens, so a diagram doubles as a reading order for the code.
``where`` paths are checked by ``tests/test_domain.py``.
"""

from typing import Literal

from pydantic import BaseModel

# Tone picks the track colour: who or what is acting in that part of the flow.
Tone = Literal["person", "agent", "shared", "browser", "server", "yours"]


class Step(BaseModel):
    title: str
    detail: str
    where: str = ""


class Track(BaseModel):
    label: str
    tone: Tone
    steps: list[Step]


class Flow(BaseModel):
    title: str
    caption: str
    tracks: list[Track]


def track(label: str, tone: Tone, *steps: tuple[str, str, str]) -> Track:
    return Track(
        label=label,
        tone=tone,
        steps=[Step(title=t, detail=d, where=w) for t, d, w in steps],
    )


FLOWS: dict[str, Flow] = {
    "One action, two callers": Flow(
        title="One action, two callers",
        caption="A person filters the stack by clicking. The agent filters it "
        "because it was asked to. Follow both until they become the same call.",
        tracks=[
            track(
                "Person",
                "person",
                (
                    "Click a layer bar",
                    "The Layers block calls act('filter_stack', {layer}).",
                    "agent-web/src/catalog/Stack.tsx",
                ),
                (
                    "tools/call over HTTP",
                    "The MCP client posts to /mcp/ with the revision it last saw.",
                    "agent-web/src/lib/console.ts",
                ),
            ),
            track(
                "Agent",
                "agent",
                (
                    "“Show me the web layer”",
                    "A turn arrives on /ag-ui and the model picks a tool.",
                    "src/agent_core/api.py",
                ),
                (
                    "Tool call in process",
                    "MCP(local=server) invokes the same server without HTTP.",
                    "src/agent_core/agent.py",
                ),
            ),
            track(
                "Same tool",
                "shared",
                (
                    "filter_stack(revision, layer)",
                    "One typed Python function, registered once.",
                    "src/agent_core/domain/tools.py",
                ),
                (
                    "Store.transact",
                    "Checks the revision inside the write transaction and "
                    "appends an activity entry with the actor.",
                    "src/agent_core/workspace.py",
                ),
                (
                    "Snapshot",
                    "The new state plus the page as an A2UI surface.",
                    "src/agent_core/surface.py",
                ),
                (
                    "updateDataModel",
                    "React updates the existing surface. Focus stays put.",
                    "agent-web/src/Surface.tsx",
                ),
            ),
        ],
    ),
    "A page becomes a surface": Flow(
        title="A page becomes a surface",
        caption="A workbench page is a list of small block definitions. The "
        "server turns it into an A2UI message and the client renders that "
        "message with components it registered itself.",
        tracks=[
            track(
                "Server",
                "server",
                (
                    "Page definition",
                    "Blocks such as {component: 'Records', dataset: '...'}.",
                    "src/agent_core/definitions.py",
                ),
                (
                    "project()",
                    "Gives each block an id and binds it to a path in the data model.",
                    "src/agent_core/surface.py",
                ),
                (
                    "CreateSurface",
                    "A flat component list, a data model and this app's catalog id.",
                    "src/agent_core/surface.py",
                ),
            ),
            track(
                "Browser",
                "browser",
                (
                    "Zod parse",
                    "The snapshot is validated before anything renders.",
                    "agent-web/src/lib/console.ts",
                ),
                (
                    "MessageProcessor",
                    "Resolves each component name against the registered "
                    "catalog. Unknown names do not render.",
                    "agent-web/src/Surface.tsx",
                ),
                (
                    "React components",
                    "One small renderer per catalog component.",
                    "agent-web/src/catalog/index.ts",
                ),
            ),
            track(
                "On the next change",
                "shared",
                (
                    "Same layout and components?",
                    "A filter or row edit keeps the layout, so only the data "
                    "model is replaced.",
                    "agent-web/src/Surface.tsx",
                ),
                (
                    "Layout changed",
                    "Navigation or a layout edit bumps surface_revision and "
                    "the surface is rebuilt.",
                    "src/agent_core/workspace.py",
                ),
            ),
        ],
    ),
    "One turn": Flow(
        title="One turn",
        caption="What happens between pressing Enter and the reply settling. "
        "The browser contributes one message; the server does the rest.",
        tracks=[
            track(
                "Browser",
                "browser",
                (
                    "Remember the prompt",
                    "Saved to sessionStorage so a reload can offer Retry.",
                    "agent-web/src/FailedPrompt.tsx",
                ),
                (
                    "POST /ag-ui",
                    "The thread id, one user message and a small Cursor: last "
                    "seen revision and edited previews.",
                    "agent-web/src/lib/conversation.ts",
                ),
            ),
            track(
                "Server",
                "server",
                (
                    "Load history",
                    "The conversation store supplies every earlier message.",
                    "src/agent_core/api.py",
                ),
                (
                    "Add turn context",
                    "Current view and activity since the last reply, marked "
                    "as untrusted data.",
                    "src/agent_core/agent.py",
                ),
                (
                    "Model and tools",
                    "Up to ten model requests, each tool call attributed to the agent.",
                    "src/agent_core/agent.py",
                ),
                (
                    "Record the turn",
                    "Stores where the turn started, the activity cursor and "
                    "a title for a new thread.",
                    "src/agent_core/conversations.py",
                ),
            ),
            track(
                "Stream",
                "shared",
                (
                    "TEXT_MESSAGE, TOOL_CALL",
                    "Text and tool progress as they happen.",
                    "agent-web/src/lib/conversation.ts",
                ),
                (
                    "STATE_SNAPSHOT",
                    "The workspace read back through read_console, so the "
                    "page matches what the agent did.",
                    "src/agent_core/api.py",
                ),
                (
                    "RUN_FINISHED",
                    "The pending prompt is cleared and the thread reloads "
                    "from the server.",
                    "agent-web/src/useThread.ts",
                ),
            ),
        ],
    ),
    "One write": Flow(
        title="One write",
        caption="Most changes check the whole workspace revision. Layout edits "
        "and record decisions check a narrower version inside the same "
        "transaction.",
        tracks=[
            track(
                "Accepted",
                "server",
                (
                    "Tool receives revision N",
                    "The caller says which state it was looking at.",
                    "src/agent_core/console.py",
                ),
                (
                    "BEGIN IMMEDIATE",
                    "Takes SQLite's write lock before reading.",
                    "src/agent_core/workspace.py",
                ),
                (
                    "Stored revision is N",
                    "The document is loaded and compared.",
                    "src/agent_core/workspace.py",
                ),
                (
                    "Apply the change",
                    "A method on Workspace mutates the model and returns a "
                    "sentence describing what it did.",
                    "src/agent_core/workspace.py",
                ),
                (
                    "Revision N+1",
                    "The sentence becomes an activity entry with actor and "
                    "time. Document and log commit together.",
                    "src/agent_core/workspace.py",
                ),
            ),
            track(
                "Rejected",
                "person",
                (
                    "Stored revision is not N",
                    "“Workspace changed. Read the latest view and "
                    "retry.” Nothing is written.",
                    "src/agent_core/workspace.py",
                ),
                (
                    "Caller recovers",
                    "The browser refreshes and shows the message. The agent "
                    "calls read_console and tries again.",
                    "agent-web/src/useWorkspace.ts",
                ),
            ),
        ],
    ),
    "What the agent knows": Flow(
        title="What the agent knows",
        caption="The agent does not watch the screen. It is handed a short "
        "account of what changed since it last spoke in this thread.",
        tracks=[
            track(
                "Between turns",
                "person",
                (
                    "Reply ends at seq 41",
                    "The thread stores the workspace sequence it has seen.",
                    "src/agent_core/conversations.py",
                ),
                (
                    "You keep working",
                    "Each click is a tool call that appends an activity "
                    "entry: seq 42, 43, 44.",
                    "src/agent_core/workspace.py",
                ),
            ),
            track(
                "Next turn",
                "agent",
                (
                    "Instructions gain two facts",
                    "Where you are now, and entries after seq 41 with time and actor.",
                    "src/agent_core/agent.py",
                ),
                (
                    "Reads more only if needed",
                    "read_console returns rows, definitions and the latest "
                    "revision on request.",
                    "src/agent_core/tools.py",
                ),
            ),
        ],
    ),
    "From answer to page": Flow(
        title="From answer to page",
        caption="An answer that turns out to be useful should not stay "
        "trapped in a transcript.",
        tracks=[
            track(
                "In the conversation",
                "agent",
                (
                    "render_inline",
                    "The agent returns a block and its surface. Nothing in "
                    "the workspace changes.",
                    "src/agent_core/tools.py",
                ),
                (
                    "You adjust the card",
                    "Filtering a preview calls update_preview and is stored "
                    "with the conversation only.",
                    "agent-web/src/PreviewCard.tsx",
                ),
            ),
            track(
                "On the page",
                "shared",
                (
                    "add_component",
                    "Copies the block definition, including your filter, "
                    "onto an editable page.",
                    "src/agent_core/tools.py",
                ),
                (
                    "Live block",
                    "The page reads current rows on every snapshot. The "
                    "card in chat stays as it was.",
                    "src/agent_core/surface.py",
                ),
            ),
        ],
    ),
    "A form with no frontend code": Flow(
        title="A form with no frontend code",
        caption="Adding a row action is a Python change. The browser builds "
        "the dialog from the tool's own schema.",
        tracks=[
            track(
                "Server",
                "server",
                (
                    "Typed tool",
                    "Literal arguments become enums; Field(ge, le) becomes bounds.",
                    "src/agent_core/domain/tools.py",
                ),
                (
                    "Form binding",
                    "meta['agent-core/form'] maps arguments to a dataset's "
                    "columns and names the row key.",
                    "src/agent_core/forms.py",
                ),
            ),
            track(
                "Browser",
                "browser",
                (
                    "tools/list",
                    "The client asks the server what it offers and keeps "
                    "the tools that carry a form binding.",
                    "agent-web/src/lib/operations.ts",
                ),
                (
                    "Row button",
                    "A Records block showing that dataset gains an action column.",
                    "agent-web/src/catalog/Records.tsx",
                ),
                (
                    "Native dialog",
                    "Enum becomes select, integer becomes a number input "
                    "with min and max. The revision is captured on open.",
                    "agent-web/src/catalog/Records.tsx",
                ),
            ),
            track(
                "Either caller",
                "shared",
                (
                    "Same tool call",
                    "Submit and the agent both call the tool. A stale "
                    "revision is refused.",
                    "src/agent_core/forms.py",
                ),
            ),
        ],
    ),
    "Where your backend plugs in": Flow(
        title="Where your backend plugs in",
        caption="To point this console at another system, replace the "
        "subject and keep the machinery.",
        tracks=[
            track(
                "Replace",
                "yours",
                (
                    "domain/stack.py",
                    "Your main collection: rows, the facet to filter by.",
                    "src/agent_core/domain/stack.py",
                ),
                (
                    "domain/sources.py",
                    "Your named datasets. Load them from your API here.",
                    "src/agent_core/domain/sources.py",
                ),
                (
                    "domain/tools.py",
                    "Your actions as MCP tools, plus prompt guidance.",
                    "src/agent_core/domain/tools.py",
                ),
                (
                    "domain/pages/",
                    "Your built-in workbenches and navigation sections.",
                    "src/agent_core/domain/pages/__init__.py",
                ),
            ),
            track(
                "Keep",
                "server",
                (
                    "Definitions and workspace",
                    "Blocks, pages, revisions, activity.",
                    "src/agent_core/workspace.py",
                ),
                (
                    "Surface and core tools",
                    "A2UI projection, navigation, authoring, previews.",
                    "src/agent_core/tools.py",
                ),
                (
                    "Agent and conversations",
                    "Turn context, threads, branching, providers.",
                    "src/agent_core/agent.py",
                ),
            ),
            track(
                "Extend",
                "browser",
                (
                    "catalog/",
                    "One React renderer for each new component you add.",
                    "agent-web/src/catalog/index.ts",
                ),
                (
                    "Everything else",
                    "Shell, drawer, edit mode and navigation read the "
                    "snapshot and need no changes.",
                    "agent-web/src/App.tsx",
                ),
            ),
        ],
    ),
    "When an automation fires": Flow(
        title="When an automation fires",
        caption="Nothing here starts with a click. A clock checks a condition, "
        "and only a condition that holds starts the agent.",
        tracks=[
            track(
                "Clock",
                "server",
                (
                    "Every two seconds",
                    "A worker that lives as long as the server asks whether any "
                    "automation is due.",
                    "src/agent_core/api.py",
                ),
                (
                    "Check the rows",
                    "The condition is data. Python reads the table the page "
                    "shows and no model is called.",
                    "src/agent_core/automations.py",
                ),
                (
                    "Claim the run",
                    "One write transaction decides. Rows that are new since the "
                    "last report start a run. Anything else only moves the clock.",
                    "src/agent_core/automation_log.py",
                ),
            ),
            track(
                "Agent",
                "agent",
                (
                    "Told why it is running",
                    "The run gets the automation's prompt, the reason it fired "
                    "and the matching rows, marked as untrusted data.",
                    "src/agent_core/automation_runs.py",
                ),
                (
                    "Read-only tools",
                    "The same MCP server with only the tools that read, a "
                    "request budget and a timeout.",
                    "src/agent_core/agent.py",
                ),
                (
                    "Write the report",
                    "The answer is saved as a conversation of its own. The "
                    "workspace revision does not move.",
                    "src/agent_core/conversations.py",
                ),
            ),
            track(
                "Person",
                "person",
                (
                    "See it on the page",
                    "The Automations block shows what matches now and how the "
                    "last run ended.",
                    "agent-web/src/catalog/Automations.tsx",
                ),
                (
                    "Open the report",
                    "It is an ordinary conversation, so you can reply to it.",
                    "agent-web/src/Conversations.tsx",
                ),
            ),
        ],
    ),
}
