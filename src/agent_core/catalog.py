"""Built-in tech-showcase datasets, sections, and notes for Fieldwork."""

from typing import Literal

from pydantic import BaseModel

OVERVIEW = "Stack Overview"
Dataset = Literal[
    "MCP & FastMCP",
    "AG-UI & Streaming",
    "A2UI 1.0 Surfaces",
    "React 19 & State",
    "Modern Web & CSS",
    "Pydantic AI & Harness",
    "FastAPI & Pydantic v2",
    "SQLite & Concurrency",
    "Demo Walkthroughs",
    "Testing & Evals",
    "Sync & Polling Sandbox",
]

SECTIONS = {
    "Protocols & Streaming": [
        OVERVIEW,
        "MCP & FastMCP",
        "AG-UI & Streaming",
    ],
    "UI & Web Platform": [
        "A2UI 1.0 Surfaces",
        "React 19 & State",
        "Modern Web & CSS",
    ],
    "Agent & Backend": [
        "Pydantic AI & Harness",
        "FastAPI & Pydantic v2",
        "SQLite & Concurrency",
    ],
    "Demos & Tooling": [
        "Demo Walkthroughs",
        "Testing & Evals",
        "Sync & Polling Sandbox",
    ],
}

OVERVIEW_NOTES = {
    "Overview": (
        "Fieldwork is a shared workbench where a person and a Pydantic AI assistant "
        "operate the same workspace through the same MCP tools. Every page in this "
        "console explains and demonstrates the technologies powering this "
        "repository.\n\n"
        "Try it: click a layer bar or filter the table below -- both call FastMCP "
        "over Streamable HTTP and update this A2UI 1.0 surface in place without "
        "calling a model or losing keyboard focus. Select a technology row to see "
        "the Assistant's context chip and Recent activity update."
    ),
    "Catalog": (
        "Multi-page workbenches store per-visit filter and selection state in "
        "browser history (outside the URL) keyed by a SHA-256 layout hash. Use Back "
        "and Forward to restore each page's filter cleanly, or click Duplicate to "
        "edit to customize blocks, pin a layer filter, or add your own notes."
    ),
}

NOTES: dict[Dataset, str] = {
    "MCP & FastMCP": (
        "FastMCP registers one tool server for both callers: the React UI connects "
        "over Streamable HTTP at /mcp/ (@modelcontextprotocol/client), while "
        "Pydantic AI connects in-process via MCP(local=server). Every manual action "
        "works even when AGENT_CORE_MODEL is empty.\n\n"
        "Tools can also attach _meta['agent-core/form'] so the browser discovers "
        "validated row-edit dialogs dynamically via MCP tools/list -- try the live "
        "form demos under Demos & Tooling."
    ),
    "AG-UI & Streaming": (
        "Chat runs stream over /ag-ui via ag-ui-protocol, Pydantic AI's "
        "AGUIAdapter, and @ag-ui/client (HttpAgent). The browser sends only the new "
        "user prompt plus advisory state (revision, modified previews, optional "
        "title); the server loads authoritative history from SQLite and budgets "
        "each turn independently.\n\n"
        "Try it: open the Assistant drawer and ask 'Show the Python stack in a "
        "preview.' render_inline streams an interactive A2UI card into the thread "
        "without editing the page until you promote it."
    ),
    "A2UI 1.0 Surfaces": (
        "Python compiles each page into a validated A2UI 1.0 CreateSurfaceMessage "
        "(a2ui-core) targeting our custom catalog urn:agent-core:console:v1 rather "
        "than the Basic Catalog. Components bind to slices of dataModel via JSON "
        "pointers (@path), keeping definitions declarative with zero executable "
        "UI code.\n\n"
        "When data changes on the same page, Surface.tsx feeds updateDataModel into "
        "@a2ui/web_core's MessageProcessor so focus and scroll stay intact."
    ),
    "React 19 & State": (
        "The web shell (agent-web/) uses React 19, TypeScript, and Zod. Every MCP "
        "payload is validated with Zod schemas at the boundary, React 19 hoists "
        "<title> per page, and useWorkbenchEditor queues in-place autosave edits so "
        "rapid clicks never race.\n\n"
        "Try it: click Duplicate to edit on any built-in page, rename the workbench "
        "inline, reorder blocks, or add a page -- every edit autosaves via "
        "save_group."
    ),
    "Modern Web & CSS": (
        "Guided by Modern Web Guidance, Fieldwork favors native browser primitives "
        "over heavy UI libraries: <dialog>.showModal() with closedby='any' light "
        "dismiss, CSS @container queries that restack tables inside narrow panes, "
        "zero-JS <details>/<summary> disclosures, inert while streaming, and "
        "axe-core checks.\n\n"
        "Try it: resize the pane or open a row-edit dialog under Demos & Tooling to "
        "see native focus trapping and container-aware table cards."
    ),
    "Pydantic AI & Harness": (
        "agent.py wires a reusable Pydantic AI Agent with two capabilities: "
        "MCP(local=server) for in-process tools and TurnContext(AbstractCapability), "
        "which injects workspace activity since the thread's previous turn and sets "
        "actor='assistant' around agent tool calls.\n\n"
        "pydantic-ai-harness adds SqliteConversationStore (Ongoing topics, Branch "
        "off forks, rename sync) and StepPersistence checkpoints. AGENT_CORE_MODEL "
        "chooses ChatGPT Codex, Claude, Google AI, Grok, or manual mode."
    ),
    "FastAPI & Pydantic v2": (
        "FastAPI (api.py) runs under Uvicorn, mounting FastMCP's stateless HTTP app "
        "at /mcp, serving AG-UI SSE at /ag-ui, and exposing /health for readiness "
        "probes.\n\n"
        "Portable workbench definitions (Group, Page, Block) use Pydantic v2 with "
        "extra='forbid', StringConstraints, and model validators so imported JSON "
        "cannot inject unknown fields, arbitrary tools, or executable code."
    ),
    "SQLite & Concurrency": (
        "One local SQLite file (.agent-core/workspace.sqlite3) stores workspace "
        "state, conversations, and step checkpoints. Every write runs inside "
        "BEGIN IMMEDIATE and checks state.revision == revision so stale tabs or "
        "concurrent agent calls fail safely instead of clobbering newer edits.\n\n"
        "A separate surface_revision bumps only on layout changes, letting A2UI "
        "refresh data in place. The 50 most recent mutations stay in Recent "
        "activity."
    ),
    "Demo Walkthroughs": (
        "Live MCP Form Demo #1: This report is backed by SQLite and bound to the "
        "update_demo_status MCP tool via _meta['agent-core/form']. The browser "
        "discovers its fields, labels, and enum options dynamically through MCP "
        "tools/list.\n\n"
        "Try it: click Update demo on any row to edit it in a native <dialog>, or "
        "ask the Assistant 'Mark Inline preview as Explored and keep its focus.' "
        "Open Recent activity to compare actor ('You' vs 'Assistant') and diffs."
    ),
    "Testing & Evals": (
        "Live MCP Form Demo #2: Fieldwork verifies the stack with pytest, "
        "pydantic-evals (direct vs. agent MCP parity), vitest + jsdom + axe-core "
        "(Python-generated A2UI rendered in React), ruff, ty, deptry, vulture, "
        "oxlint, oxfmt, knip, and Hypragent import-boundary gates (make check / "
        "make gate-full).\n\n"
        "Try it: click Update scenario below or ask the Assistant 'Move EVAL-01 to "
        "Verified and keep its runner.'"
    ),
    "Sync & Polling Sandbox": (
        "Live MCP Form Demo #3: This sandbox demonstrates integer bounds (1-60) and "
        "enum choices generated directly from FastMCP's JSON Schema "
        "(update_sync_demo). Both HTML5 form validation and server-side Pydantic "
        "validation enforce the same constraints and optimistic revision check.\n\n"
        "These rows are safe sandbox records in SQLite (they do not alter live "
        "browser timers). Click Tune sandbox or ask 'Set Active thread to 10 "
        "seconds and keep its mode.'"
    ),
}


class Report(BaseModel):
    title: str
    columns: list[str]
    rows: list[list[str]]


def report(title: str, columns: str, *rows: str) -> Report:
    return Report(
        title=title, columns=columns.split("|"), rows=[row.split("|") for row in rows]
    )


REPORTS: dict[Dataset, Report] = {
    "MCP & FastMCP": report(
        "Shared MCP tool groups",
        "Tool group|Tools|Callers|Contract",
        "Workspace reads|read_console, render_inline|Browser & Agent|"
        "readOnlyHint; Snapshot or inline Preview",
        "Stack filtering|filter_stack, select_technology|Browser & Agent|"
        "Revision-checked SQLite + A2UI update",
        "Workbench authoring|save_group, add_component, archive_group, "
        "restore_group, delete_group|Browser & Agent|"
        "Strict Pydantic v2; built-ins stay locked",
        "Conversations|start_conversation, fork_conversation, "
        "rename_conversation, new_topic, list_conversations, read_conversation, "
        "update_preview|Browser & Agent|Shared SQLite threads, branches & previews",
        "Schema-driven forms|update_demo_status, update_eval_scenario, "
        "update_sync_demo|Browser & Agent|Discovered via _meta['agent-core/form']",
    ),
    "AG-UI & Streaming": report(
        "AG-UI event stream",
        "Event|Direction|Payload|Purpose in Fieldwork",
        "Run request|Browser -> API|threadId, user prompt, Cursor|"
        "Starts one turn against server-held history",
        "TEXT_MESSAGE_*|API -> Browser|Streamed assistant deltas|"
        "Renders incremental replies in the drawer",
        "TOOL_CALL_*|API -> Browser|toolCallId, args, result|"
        "Matches render_inline cards to tool results",
        "STATE_SNAPSHOT|API -> Browser|Fresh Snapshot + A2UI surface|"
        "Syncs shared view after agent tool mutations",
        "RUN_FINISHED|API -> Browser|Run completion signal|"
        "Finalizes turn metadata & recovery state",
    ),
    "A2UI 1.0 Surfaces": report(
        "Catalog urn:agent-core:console:v1",
        "Component|Data binding|Interactive action|Purpose",
        "Column|children IDs|--|Root layout wrapping each BlockSlot",
        "Summary|/stack or /scopeN|--|Total, Runtime, and Tooling KPI counts",
        "Layers|/stack or /scopeN|filter_stack|"
        "Clickable layer bars (Protocols, Python, Web)",
        "StackTable|/stack or /scopeN|filter_stack, select_technology|"
        "Filterable, selectable technology catalog",
        "Records|/recordsN|Discovered _meta forms|"
        "Dataset table with optional MCP row dialog",
        "Note|text prop|Editable in place|Explanatory prose block (up to 1,000 chars)",
    ),
    "React 19 & State": report(
        "Client & shared state boundaries",
        "State|Storage|Sync cadence|What it owns",
        "Workspace & pages|SQLite (.agent-core/)|MCP poll (3s) + focus|"
        "Active page, filters, selection & activity",
        "Conversation history|SQLite (Harness)|MCP poll (4s) / AG-UI|"
        "Messages, turn locations & branch markers",
        "Selected thread|sessionStorage|Tab-local|"
        "Which thread is shown in this tab's drawer",
        "Drawer layout|localStorage|Browser-local|"
        "Open/closed, wide, and expanded drawer prefs",
        "Page context|history.state|Back / Forward popstate|"
        "Per-visit filter & selection by layout hash",
    ),
    "Modern Web & CSS": report(
        "Web platform primitives",
        "Primitive|Where used|Replaces|Accessibility & UX benefit",
        "<dialog> + showModal()|Row forms, delete confirm, mobile nav|"
        "Custom focus traps|Native top layer, Esc & closedby='any'",
        "@container queries|StackTable & Records tables|"
        "Viewport-only breakpoints|Restacks tables inside narrow preview cards",
        "<details> / <summary>|Recent activity, Advanced, Archive|"
        "JS accordion widgets|Zero-JS disclosure with native keyboard UX",
        "inert attribute|PreviewCard during assistant runs|"
        "Manual tabIndex stripping|Blocks stale preview clicks while streaming",
        "axe-core + ARIA|Surface.test.tsx & shell|Manual-only checks|"
        "Automated landmark, table & target audits",
    ),
    "Pydantic AI & Harness": report(
        "Agent capabilities & providers",
        "Component|Package / module|Role|Runtime behavior",
        "MCP(local=server)|pydantic-ai-slim|In-process MCP client|"
        "Calls the exact same FastMCP tool server",
        "TurnContext|agent_core.agent|AbstractCapability|"
        "Injects activity delta & actor='assistant'",
        "SqliteConversationStore|pydantic-ai-harness|Durable thread store|"
        "Persists messages, forks, titles & metadata",
        "StepPersistence|pydantic-ai-harness|Checkpoint ledger|"
        "Records step snapshots & tool-effect ledger",
        "Subscription adapters|agent_core.providers|Model resolver|"
        "chatgpt:, claude:, google-ai:, x: or manual",
    ),
    "FastAPI & Pydantic v2": report(
        "Backend routes & schema guards",
        "Surface|Technology|Validation / guard|Behavior",
        "/mcp|FastAPI + FastMCP|Tool input JSON Schema|"
        "Stateless Streamable HTTP mount + lifespan",
        "/ag-ui|FastAPI + AGUIAdapter|Cursor + UsageLimits|"
        "SSE chat stream; returns 503 when disabled",
        "/health|FastAPI|HealthResponse model|"
        "Returns status=ok for Hypragent live probe",
        "Group / Page / Block|Pydantic v2|extra='forbid' + validators|"
        "Strict portable workbench JSON (10 pages x 12 blocks max)",
        "Settings|pydantic-settings|AGENT_CORE_* env / .env|"
        "Server-only model & SQLite path selection",
    ),
    "SQLite & Concurrency": report(
        "Revisioned persistence",
        "Mechanism|Table / field|Concurrency guard|Why it matters",
        "Workspace snapshot|workspace (id=1)|BEGIN IMMEDIATE + revision|"
        "Prevents lost updates across tabs & agent",
        "Surface identity|surface_revision|Bumps on layout change only|"
        "Enables focus-preserving updateDataModel",
        "Activity trail|recent (max 50)|Monotonic seq + actor + UTC|"
        "Drives Recent activity & TurnContext delta",
        "Conversation tree|SqliteConversationStore|record_version check|"
        "Protects Branch off from concurrent edits",
        "Step checkpoints|SqliteStepStore|Per-run step snapshots|"
        "Supports safe manual recovery after reload",
    ),
    "Demo Walkthroughs": report(
        "Hands-on demo checklist",
        "Demo|Technology|Focus|Status",
        "Layer filter|A2UI + FastMCP|Direct UI|Try next",
        "Inline preview|AG-UI + A2UI|Assistant|Try next",
        "Branch topic|Pydantic AI Harness|Conversations|Try next",
        "In-place edit|React 19 + Pydantic|Workbenches|Try next",
    ),
    "Testing & Evals": report(
        "Verification & eval scenarios",
        "Scenario|What it checks|Runner|State",
        "EVAL-01|Direct vs. agent MCP tool parity|Pydantic Evals|Queued",
        "EVAL-02|Python A2UI JSON rendered in React + axe|Vitest|Verified",
        "EVAL-03|Revision conflict & SQLite recovery|Pytest|Verified",
        "EVAL-04|Import boundaries & live /health probe|Hypragent|Verified",
    ),
    "Sync & Polling Sandbox": report(
        "Polling sandbox records",
        "Channel|Transport|Mode|Interval (sec)",
        "Workspace sync|MCP HTTP|Auto|3",
        "Active thread|MCP HTTP|Auto|4",
        "Directory poll|MCP HTTP|On focus|5",
    ),
}
