"""Named tables for Records blocks.

Most of these are static reference tables that back the built-in pages. Three
are editable through form tools in ``domain/tools.py``; their edits are stored
on the workspace and overlay the defaults here (see ``surface.project``).

To serve tables from another system, build ``Report`` objects from its
responses and put them in ``REPORTS``. Nothing else needs to know.
"""

from pydantic import BaseModel


class Report(BaseModel):
    title: str
    columns: list[str]
    rows: list[list[str]]


def report(title: str, columns: str, *rows: str) -> Report:
    """Build a table from pipe-separated strings. The first column is the row key."""
    return Report(
        title=title, columns=columns.split("|"), rows=[row.split("|") for row in rows]
    )


EDITABLE: dict[str, Report] = {
    "MCP Form Demos": report(
        "Hands-on checklist",
        "Demo|Technology|Focus|Status",
        "Layer filter|A2UI + FastMCP|Direct UI|Try next",
        "Inline preview|AG-UI + A2UI|Agent|Try next",
        "Branch topic|Pydantic AI Harness|Conversations|Try next",
        "In-place edit|React 19 + Pydantic|Workbenches|Try next",
    ),
    "Testing & Evals": report(
        "Verification scenarios",
        "Scenario|What it checks|Runner|State",
        "EVAL-01|A direct call and an agent call leave the same workspace|"
        "Pydantic Evals|Queued",
        "EVAL-02|Python's A2UI output renders in React and passes axe|Vitest|Verified",
        "EVAL-03|A stale revision is refused and the caller recovers|Pytest|Verified",
        "EVAL-04|Import boundaries hold and /health answers|Hypragent|Verified",
    ),
    "Sync & Polling Sandbox": report(
        "Polling sandbox",
        "Channel|Transport|Mode|Interval (sec)",
        "Workspace sync|MCP HTTP|Auto|3",
        "Active thread|MCP HTTP|Auto|4",
        "Directory poll|MCP HTTP|On focus|5",
    ),
}

REFERENCE: dict[str, Report] = {
    "Better answers": report(
        "From a vague reply to a useful one",
        "You ask|Unhelpful|Useful",
        "What's happening?|I found several anomalies.|Maya leaves Friday. "
        "She can still approve payments through a direct grant.",
        "What should I do?|I've started the process.|I'd request removal on "
        "Friday. Check that someone else can finish the handover.",
        "Do it.|Done!|I sent the Friday request for a manager to review. "
        "Maya still has access.",
        "What will happen?|The workflow will execute.|After approval, Friday's "
        "change ends payroll approval and access to the code repositories.",
        "Did it work?|Success.|Payroll access ended. Repository administration "
        "is still active. Retry just that permission.",
        "Why?|Policy requires it.|Maya can approve payments. She was covering "
        "a colleague's leave and kept the permission afterwards.",
    ),
    "MCP vs. Separate API": report(
        "The usual shape, and this one",
        "Concern|REST API plus agent wrappers|One MCP server for both",
        "Who can do what|Two lists. The agent's is shorter and lags.|"
        "One list. A tool exists for both callers or for neither.",
        "Validation|Written for the endpoint, then again for the tool schema|"
        "One typed function signature",
        "Conflicting writes|Each path handles staleness its own way|"
        "Every tool takes a revision and goes through one transaction",
        "No model configured|The app works; the agent code is dead weight|"
        "The app works; it is the same code",
        "Forms|A hand-built modal per endpoint|"
        "Built in the browser from tools/list and the tool's JSON Schema",
        "What you pay|Glue code and duplicated tests|"
        "JSON-RPC framing, and discipline about what is not a tool",
    ),
    "MCP Tool Registry": report(
        "Shared tools by task",
        "Group|Tools|Contract",
        "Read|read_console, render_inline|"
        "Read-only. Return the snapshot or a preview card.",
        "Incident lab|find_incidents, inspect_incident, propose_incident|"
        "Search, cite evidence or draft a change. None writes a record.",
        "Incident decisions|decide_incident, undo_incident, reset_incidents|"
        "Only a person can confirm, cancel, undo or restore the sample data.",
        "Practice|run_experiment, study_step|"
        "Try a disposable example or advance an isolated study session.",
        "Navigate|open_page|Revision-checked. Clears page filters and selection.",
        "Author|save_group, add_component, archive_group, restore_group, "
        "delete_group|Revision-checked. Built-in workbenches refuse edits.",
        "Collection|filter_stack, select_technology|"
        "Revision-checked. Subject-specific; lives in domain/tools.py.",
        "Row forms|update_demo_status, update_eval_scenario, update_sync_demo|"
        "Carry a form binding so the browser can build the dialog.",
        "Conversations|start_conversation, fork_conversation, "
        "rename_conversation, new_topic, list_conversations, read_conversation, "
        "update_preview|Stored by the harness conversation store.",
        "Automations|list_automations, save_automation, delete_automation, "
        "run_automation_now|Definitions are revision-checked. The agent's copy "
        "waits for a person to switch it on.",
    ),
    "A2UI vs. Generated UI": report(
        "Three ways for an agent to produce an interface",
        "Concern|Model writes JSX or HTML|A2UI Basic Catalog|This app's catalog",
        "What can run|Anything the model emits|Declared components only|"
        "Declared components only",
        "Accessibility|Different every time|Depends on how the model nests "
        "primitives|Fixed per component and tested with axe-core",
        "Tokens per view|Hundreds to thousands|A tree of Row, Text and "
        "Padding|One short block per component",
        "Safe to save and import|No|Yes|Yes, and unknown fields are refused",
        "New kind of visual|Free|Compose primitives|An engineer adds a component",
    ),
    "A2UI Catalog": report(
        "Components registered under urn:agent-core:console:v1",
        "Component|Bound data|Actions|Purpose",
        "Column|Child ids|None|Root layout. Wraps each block in edit chrome.",
        "Summary|/stack or /scopeN|None|Counts for the visible collection",
        "Layers|/stack or /scopeN|filter_stack|"
        "Bars per layer; clicking one filters the page",
        "StackTable|/stack or /scopeN|filter_stack, select_technology|"
        "The collection, with a detail strip for the selected row",
        "Records|/dataN|Any tool with a form binding|"
        "A named table with optional row actions",
        "Experiments|Local copy|Run an isolated exercise|Six interactive lessons",
        "Procurement|Application|Review supplier renewals|Procurement",
        "Behaviour|Local copy|Replay conversations|Agent behaviour lab",
        "Access|Application|Review a departure with a manager|Access review",
        "Incidents|/dataN|Review, assign, update, save query|The practice queue",
        "Ladder|/dataN|None|What each level allows",
        "Bets|/dataN|open_page|One decision record, or the whole ledger",
        "Flow|/dataN|None|Tracks of steps, each naming a file",
        "Automations|/dataN|save_automation, delete_automation, "
        "run_automation_now|Each automation, what matches now and its last run",
        "Note|text|None|Prose: headings, lists, callouts, code",
    ),
    "AG-UI Wire Lifecycle": report(
        "What crosses /ag-ui during one turn",
        "Event|Direction|Carries|Used for",
        "Run request|Browser to API|Thread id, one user message, Cursor state|"
        "Starts a turn against history the server already holds",
        "TEXT_MESSAGE_*|API to browser|Text deltas|Streaming the reply",
        "TOOL_CALL_*|API to browser|Call id, arguments, result|"
        "Matching a render_inline result to a preview card",
        "STATE_SNAPSHOT|API to browser|The workspace snapshot|"
        "Making the page reflect what the agent just did",
        "RUN_FINISHED|API to browser|Outcome|"
        "Clearing the pending prompt and reloading the thread",
        "RUN_ERROR|API to browser|Message|Offering Retry or Edit for the prompt",
    ),
    "Conversation Model": report(
        "How threads are organised",
        "Concept|What it is|Stored|Why",
        "Ongoing|The default thread. It follows you from page to page.|"
        "Server, one id per topic|Most questions are about what is on screen now",
        "New topic|A fresh Ongoing thread. Earlier topics stay readable above.|"
        "Server|Resets the model's context without losing the record",
        "Branch off|A copy of a thread up to now, with a stated purpose|"
        "Server, with a marker left in the source|"
        "Side quests should not pollute the main thread",
        "Conversations|The directory of purposeful threads|Server|"
        "Finding and resuming work by what it was for",
        "Preview|A block rendered in a reply|"
        "Tool result, plus later filter changes as thread metadata|"
        "Answers can be explored, then promoted to a page",
        "Location marker|“On <page>” between turns|Per-turn metadata|"
        "The transcript shows where each question was asked",
    ),
    "Pydantic AI vs. Alternatives": report(
        "What else could run the agent",
        "Option|Good at|Why not here",
        "A provider SDK directly|Small and explicit|"
        "MCP client, AG-UI streaming, history and retries would be ours to write",
        "A graph or chain framework|Long multi-step workflows|"
        "This agent is one loop with tools. A graph DSL would add indirection.",
        "A TypeScript agent runtime|One language|"
        "The tools, schemas and page projection are Pydantic models already",
        "Pydantic AI with the harness|Typed agent, capabilities, AG-UI adapter, "
        "conversation store|Chosen",
    ),
    "Agent Capabilities": report(
        "What is attached to the agent",
        "Piece|From|Does",
        "MCP(local=server)|pydantic-ai|"
        "Exposes the FastMCP server's tools to the model in process",
        "TurnContext|agent_core.agent|"
        "Adds view and activity to each turn; marks tool calls as the agent's",
        "StateDeps[Cursor]|pydantic-ai AG-UI|"
        "Carries the browser's last revision and edited previews, as hints",
        "SqliteConversationStore|pydantic-ai-harness|"
        "Messages, forks, titles and per-thread metadata",
        "StepPersistence|pydantic-ai-harness|"
        "Step snapshots and a tool-effect ledger for interrupted runs",
        "UsageLimits|pydantic-ai|Ten model requests per turn",
    ),
    "Model Providers": report(
        "What AGENT_CORE_MODEL accepts",
        "Value|Sign in on the API host|Runs through|Streams tokens",
        "chatgpt:<model>|codex login|Pydantic AI's openai-codex provider|Yes",
        "claude:<model>|claude auth login|Claude Code print mode|No",
        "google-ai:<model>|agy login|Antigravity headless mode|No",
        "x:<model>|grok login|Grok Build headless mode|No",
        "Any Pydantic AI name|That provider's API key|Passed through unchanged|"
        "Depends on the provider",
        "(empty)|Nothing|No agent. /ag-ui answers 503 and the console works.|n/a",
    ),
    "SQLite Concurrency Guards": report(
        "What protects the shared state",
        "Mechanism|Where|Guards against",
        "Revision check inside BEGIN IMMEDIATE|Store.transact|"
        "A stale tab, dialog or agent run overwriting newer work",
        "Record version|Desk.decide and Access.command|"
        "An older decision replacing a newer change to the same record",
        "surface_revision|Workspace.navigate, save, append|"
        "Rebuilding the page (and losing focus) when only data changed",
        "Layout hash in page context|Workspace.page_context|"
        "Restoring a saved filter onto a page whose blocks have changed",
        "Activity sequence and actor|Store.transact|"
        "Losing track of who did what between agent turns",
        "Conversation record version|conversations.record_version|"
        "Branching from a thread that has moved on",
        "Step store|StepPersistence|Replaying tools blindly after an interrupted run",
        "Claim inside BEGIN IMMEDIATE|AutomationLog.claim|"
        "Two copies of the app starting the same automation run",
        "Run state outside the workspace row|agent_core.automation_log|"
        "A clock tick moving the revision under an open form",
    ),
    "Sync Channels": report(
        "How a tab learns that something changed",
        "Channel|Interval|Skips work when|Code",
        "Other tabs|BroadcastChannel on change|Revision is already visible|"
        "agent-web/src/useWorkspace.ts",
        "Workspace|3 s and on focus|The tab is hidden or a write is in flight|"
        "agent-web/src/useWorkspace.ts",
        "Active thread|4 s|The version token is unchanged|agent-web/src/useThread.ts",
        "Conversation directory|5 s|The directory is not on screen|"
        "agent-web/src/Conversations.tsx",
        "Agent run|Pushed|n/a (AG-UI stream)|agent-web/src/lib/conversation.ts",
    ),
    "Backend Routes & Guards": report(
        "The HTTP surface and what checks its input",
        "Surface|Built with|Guard|Behaviour",
        "/mcp|FastMCP mounted in FastAPI|Each tool's JSON Schema|"
        "Stateless Streamable HTTP with JSON responses",
        "/ag-ui|Pydantic AI's AG-UI adapter|Cursor model and usage limits|"
        "Server-sent events; 503 when no model is configured",
        "/health|FastAPI|Response model|Readiness probe for the live gate",
        "Workbench JSON|Pydantic models|extra='forbid', length limits|"
        "At most 10 pages of 12 blocks; unknown fields are refused",
        "Settings|pydantic-settings|AGENT_CORE_* environment only|"
        "Model and database path are never set from the browser",
    ),
    "Client & Shared State": report(
        "Where each piece of state lives",
        "State|Lives in|Kept in step by|Why there",
        "Page and stack selection|SQLite visits|One ID on both transports|"
        "Stay on your own page while the assistant follows you",
        "Incident selection and filters|Browser|Sent with the next turn|"
        "Point to a record without changing someone else's queue",
        "Workbenches and activity|SQLite|Polling and tool results|They are the product",
        "Conversation history|SQLite|Polling and the AG-UI stream|"
        "Any tab or device can resume",
        "Which thread is showing|sessionStorage|Nothing; per tab|"
        "Two tabs can follow two threads",
        "Drawer open, width|localStorage|Nothing; per browser|A layout preference",
        "Unsent draft, wake consent|Memory and sessionStorage|Nothing; per tab|"
        "Not yet said, not yet shared",
        "Filter and selection per visit|history.state|Back and Forward|"
        "Restorable without putting them in the URL",
    ),
    "Web Platform Primitives": report(
        "Native features used in place of a library",
        "Primitive|Used for|Replaces",
        "dialog with showModal()|Row forms, delete confirmation, phone "
        "navigation|A modal component and a focus trap",
        "closedby and a pointer fallback|Dismissing the delete confirmation|"
        "Backdrop click handlers",
        "details and summary|Recent activity, Advanced settings, Archived, "
        "the wire log|Accordion components",
        "Container queries|Tables that stack inside a narrow preview card|"
        "Viewport breakpoints that cannot see the card's width",
        "inert|A conversation while the agent is running|"
        "Disabling each control by hand",
        "history.state|Per-visit filter and selection|Query-string state and a router",
        "text-wrap: balance and pretty|Headings and prose in notes|Manual line breaks",
    ),
    "Verification Toolchain": report(
        "What runs before a commit is accepted",
        "Layer|Tools|Catches|Command",
        "Python static|ruff, ty with every rule an error, deptry, vulture|"
        "Type holes, unused dependencies, dead code|make check",
        "Web static|oxfmt, oxlint, tsc, knip, vite build|"
        "Type errors, unused exports, a broken bundle|make check",
        "Backend behaviour|pytest, hypothesis, pydantic-evals|"
        "Tool parity, revision conflicts, provider adapters|make test",
        "Across the wire|vitest, Testing Library, axe-core|"
        "Python output that React cannot render accessibly|make test",
        "Architecture and live|Hypragent boundaries, import budget, /health|"
        "FastAPI leaking out of api.py; a server that does not start|"
        "make gate-full",
    ),
    "Project Map": report(
        "What each part owns, and what to do with it in a new project",
        "Part|Path|Owns|When adapting",
        "Subject|src/agent_core/domain/|"
        "The collection, datasets, built-in pages, subject tools, prompt, "
        "suggested requests|Replace",
        "Definitions|src/agent_core/definitions.py|"
        "Block, Page, Group: the portable format|Extend for a new block type",
        "Workspace|src/agent_core/workspace.py|"
        "The state document, the revision check, activity|Keep",
        "Surface|src/agent_core/surface.py|"
        "A2UI projection, Snapshot, Preview|Extend if a block needs new data",
        "Core tools|src/agent_core/tools.py|Read, navigate, author|Keep",
        "Levels|src/agent_core/levels.py|"
        "The four levels, tool tags, the agent's view of the server|Keep",
        "Forms|src/agent_core/forms.py|Row-edit bindings|Keep",
        "Conversations|src/agent_core/conversations.py|"
        "Threads, branches, previews|Keep",
        "Agent|src/agent_core/agent.py|Core prompt, turn context, model wiring|Keep",
        "Automations|src/agent_core/automations.py, automation_log.py, "
        "automation_runs.py|Conditions, what has run, the unattended worker|Keep",
        "HTTP|src/agent_core/api.py|/mcp, /ag-ui, /health|Keep",
        "Renderers|agent-web/src/catalog/|"
        "One React component per block type|Extend alongside definitions",
        "Client contract|agent-web/src/lib/console.ts|"
        "Zod mirror of the snapshot; the MCP client|Extend with the snapshot",
        "Shell|agent-web/src/|Navigation, edit mode, agent drawer, wire log|Keep",
    ),
    "Recipes": report(
        "Common changes and where they land",
        "Goal|Python|Web|Proved by",
        "Add a table|Add a Report to domain/datasets.py|Nothing|"
        "It shows up in the block gallery and in read_console",
        "Show data from another system|A Mapping in domain/sources.py that "
        "fetches when read|Nothing|tests/test_domain.py",
        "Add a row action|A typed tool with a form binding in domain/tools.py|"
        "Nothing|tests/test_operations.py",
        "Add a built-in page|A Group in domain/pages/, listed in a Section|"
        "Nothing|tests/test_domain.py",
        "Add an action|A tool with one level tag that takes revision and returns "
        "console.change()|Call act(name, args) from a renderer|"
        "A case in tests/test_parity.py; tests/test_levels.py",
        "Add a block type|Name it in Block.component; give it data in "
        "domain/sources.py|A renderer in catalog/ and a gallery entry|"
        "agent-web/src/Surface.test.tsx",
        "Change the collection|Rows and Layer in domain/stack.py|"
        "Columns in catalog/Stack.tsx|tests/test_components.py",
        "Change what the agent is told|INSTRUCTIONS in domain/tools.py; "
        "suggested requests in domain/starters.py|Nothing|tests/test_console.py",
        "Limit what the agent may do|Set AGENT_CORE_LEVEL; a tool's tag decides "
        "the level it needs|Nothing|tests/test_levels.py",
        "Ship an automation|An Automation in domain/automations.py that names "
        "one of your tables|Nothing|tests/test_automations.py",
    ),
    "Tools by Level": report(
        "Tool levels and restrictions",
        "Tool|Level tag|Kind|What it does",
        "replay_behaviour|Level 1|Observe|Person only · Replay a conversation",
        "find_renewals|Level 1|Observe|Buyer · Find upcoming decisions",
        "inspect_contract|Level 1|Observe|Buyer · Check a contract",
        "review_progress|Level 1|Observe|Person only · Read findings",
        "describe_application|Level 1|Observe|Person only · Inspect agent tools",
        "run_experiment|Level 1|Observe|Person only · Try an isolated lesson",
        "read_console|Level 1|Observe|The open page, its data and recent activity",
        "list_conversations|Level 1|Observe|Saved conversations, newest first",
        "read_conversation|Level 1|Observe|The public messages of one conversation",
        "list_automations|Level 1|Observe|Automations, what matches now, recent runs",
        "render_inline|Level 1|Observe|Show a block in the conversation",
        "inspect_access|Level 1|Observe|Access review · Check visible grants",
        "request_access_change|Level 2|Operate|Operator · Submit a request for review",
        "browse_contracts|Level 2|Operate|Person only · Search Purchasing",
        "review_contracts|Level 2|Operate|Person only · Start a review",
        "prepare_renewals|Level 2|Operate|Buyer · Draft requests",
        "decide_renewals|Level 2|Operate|Person only · Send or reconcile",
        "simulate_purchasing|Level 2|Operate|Person only · Try a failure",
        "switch_access_role|Level 2|Operate|Person only · Try another role in this tab",
        "manage_access|Level 2|Operate|Person only · Decide, retry or undo a request",
        "find_incidents|Level 1|Observe|Lab only · Search the sample queue",
        "inspect_incident|Level 1|Observe|Lab only · Read a record and its notes",
        "propose_incident|Level 2|Operate|Lab only · Draft an update for review",
        "decide_incident|Level 2|Operate|Person only · Approve or cancel a draft",
        "undo_incident|Level 2|Operate|Person only · Reverse an assignment or status",
        "study_step|Level 2|Operate|Person only · Advance a local study",
        "reset_incidents|Level 2|Operate|Person only · Restore sample data",
        "open_page|Level 2|Operate|Go to a page or to Conversations",
        "filter_stack|Level 2|Operate|Filter the stack by layer",
        "select_technology|Level 2|Operate|Select or clear a row",
        "update_demo_status|Level 2|Operate|Edit a row of the demo checklist",
        "update_eval_scenario|Level 2|Operate|Edit a row of the scenario table",
        "update_sync_demo|Level 2|Operate|Edit a row of the polling sandbox",
        "start_conversation|Level 2|Operate|Start a named conversation",
        "new_topic|Level 2|Operate|Start a fresh topic in Ongoing",
        "rename_conversation|Level 2|Operate|Rename a conversation",
        "fork_conversation|Level 2|Operate|Branch a thread into a conversation",
        "update_preview|Level 2|Operate|Change the filter on a card in the chat",
        "run_automation_now|Level 2|Operate|Run a switched-on automation once",
        "add_component|Level 3|Compose|Add a block to an editable page",
        "save_group|Level 3|Compose|Create or rewrite a workbench",
        "archive_group|Level 3|Compose|Put a workbench away",
        "restore_group|Level 3|Compose|Bring an archived workbench back",
        "delete_group|Level 3|Compose|Delete an archived workbench for good",
        "save_automation|Level 3|Compose|Write an automation; a person switches it on",
        "delete_automation|Level 3|Compose|Delete an automation",
    ),
    "Before Production": report(
        "What this prototype leaves out on purpose",
        "Gap|Today|Before real use",
        "Identity|None. Whoever reaches the port shares one workspace.|"
        "Authenticated principals and a workspace per user or team",
        "Authorization|Anyone can switch practice roles|"
        "Check identity and scope inside each tool; approvals for consequential ones",
        "Concurrency|Versioned records, shared layouts|"
        "A revision per workbench and stable ids for pages and blocks",
        "Change delivery|Tab notices and polling|Resumable change notifications",
        "Audit|Recent activity and practice history|"
        "A structured event log with operation and causation ids",
        "Undo|Latest record version checked. Layout undo is local.|"
        "History for all editable records",
        "Model behaviour|Scripts and opt-in live tests|"
        "A recorded set of live cases, run on a schedule",
        "Quotas|Ten model requests per turn|Per-user budgets",
        "Unattended work|Automations read and report on an interval, six model "
        "requests a run, switched on by a person|Edits behind approval, a budget "
        "per automation, times of day and outside triggers",
    ),
}

REPORTS: dict[str, Report] = {**REFERENCE, **EDITABLE}
