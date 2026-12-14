"""Built-in tech-showcase sections and datasets for Fieldwork."""

from typing import Literal

from pydantic import BaseModel

OVERVIEW = "Stack Overview"
Dataset = Literal[
    "MCP vs. Separate API",
    "MCP Tool Registry",
    "AG-UI Wire Lifecycle",
    "A2UI vs. Generated JSX",
    "A2UI Catalog",
    "Client & Shared State",
    "Web Platform Primitives",
    "Pydantic AI vs. Alternatives",
    "Agent Capabilities & Providers",
    "Backend Routes & Guards",
    "SQLite Concurrency Guards",
    "MCP Form Demos",
    "Verification Toolchain",
    "Testing & Evals",
    "Sync & Polling Sandbox",
]

SECTIONS = {
    "Protocols & Streaming": [
        OVERVIEW,
        "MCP for UI (FastMCP)",
        "AG-UI & Streaming",
    ],
    "UI & Web Platform": [
        "A2UI 1.0 Surfaces",
        "React 19 & State",
        "Modern Web & CSS",
    ],
    "Agent & Backend": [
        "Python & Pydantic AI",
        "FastAPI & Pydantic v2",
        "SQLite & Concurrency",
    ],
    "Demos & Tooling": [
        "MCP Form Demos",
        "Testing & Evals",
        "Sync & Polling Sandbox",
    ],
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
    "MCP vs. Separate API": report(
        "MCP-Driven UI vs. Separate REST + Agent API",
        "Dimension|Separate REST + Agent Wrappers|Shared FastMCP Server (Fieldwork)",
        "Feature parity|Easy to drift; agent lags behind UI|"
        "Guaranteed by construction — one Python function per action",
        "Manual / no-LLM mode|Works via REST, separate code path|"
        "Works identically over /mcp/ with AGENT_CORE_MODEL empty",
        "Validation & revisions|Duplicated across REST and tool schemas|"
        "Single Pydantic schema + SQLite revision transaction",
        "UI form generation|Hand-coded modal per endpoint|"
        "Discovered dynamically via tools/list + _meta['agent-core/form']",
        "Main trade-off|More glue code & duplicate tests|"
        "JSON-RPC overhead; must keep local chrome out of MCP",
    ),
    "MCP Tool Registry": report(
        "Shared MCP tool groups (20 tools total)",
        "Tool group|Tools|Callers|Contract",
        "Workspace reads|read_console, render_inline|Browser & Agent|"
        "readOnlyHint; returns Snapshot or inline Preview",
        "Stack filtering|filter_stack, select_technology|Browser & Agent|"
        "Revision-checked SQLite update + A2UI refresh",
        "Workbench authoring|save_group, add_component, archive_group, "
        "restore_group, delete_group|Browser & Agent|"
        "Strict Pydantic v2; built-ins stay locked",
        "Conversations|start_conversation, fork_conversation, "
        "rename_conversation, new_topic, list_conversations, read_conversation, "
        "update_preview|Browser & Agent|Shared SQLite threads, branches & previews",
        "Schema-driven forms|update_demo_status, update_eval_scenario, "
        "update_sync_demo|Browser & Agent|Advertised via _meta['agent-core/form']",
    ),
    "AG-UI Wire Lifecycle": report(
        "AG-UI wire lifecycle (/ag-ui)",
        "Event|Direction|Payload|Purpose in Fieldwork",
        "Run request|Browser → API|threadId, user prompt, Cursor|"
        "Starts one turn against server-held SQLite history",
        "TEXT_MESSAGE_*|API → Browser|Streamed agent text deltas|"
        "Renders incremental replies in the Agent drawer",
        "TOOL_CALL_*|API → Browser|toolCallId, args, result|"
        "Matches render_inline results to live preview cards",
        "STATE_SNAPSHOT|API → Browser|Fresh Snapshot + A2UI surface|"
        "Syncs shared workspace after agent tool mutations",
        "RUN_FINISHED|API → Browser|Run completion signal|"
        "Finalizes turn location, activity cursor & recovery state",
    ),
    "A2UI vs. Generated JSX": report(
        "Custom A2UI Catalog vs. Agent-Generated UI",
        "Dimension|Agent-Generated JSX / HTML|A2UI Basic Catalog|"
        "Custom Catalog (Fieldwork)",
        "Security boundary|High risk (XSS, arbitrary code)|Safe declarative tree|"
        "Safe declarative tree + strict extra='forbid'",
        "Focus & accessibility|Fragile; often breaks ARIA/focus|"
        "Depends on layout choices|Tested with axe-core; updateDataModel keeps focus",
        "Token efficiency|High token cost per component|Verbose layout nesting|"
        "Compact domain blocks (Summary, Layers, StackTable, Records, Note)",
        "Portability (JSON)|Not safely importable|Portable|"
        "Portable & reviewable; excludes credentials and lock authority",
        "Trade-off|Unlimited visuals, brittle UX|Generic primitives|"
        "New block types require an engineer to register them",
    ),
    "A2UI Catalog": report(
        "Registered components (urn:agent-core:console:v1)",
        "Component|Data binding|Interactive MCP action|Purpose",
        "Column|children IDs|—|Root layout wrapping each editable BlockSlot",
        "Summary|/stack or /scopeN|—|Total, Runtime, and Tooling KPI counts",
        "Layers|/stack or /scopeN|filter_stack|"
        "Clickable layer bars (Protocols, Python, Web)",
        "StackTable|/stack or /scopeN|filter_stack, select_technology|"
        "Filterable, selectable technology catalog",
        "Records|/recordsN|Discovered _meta forms|"
        "Dataset table with optional MCP row dialog",
        "Note|text prop|Editable in place|"
        "Structured prose (headings, lists, code, callouts; max 4,000 chars)",
    ),
    "Client & Shared State": report(
        "Client & shared state boundaries",
        "State|Where it lives|Sync cadence|What it owns",
        "Workspace & pages|SQLite (.agent-core/)|MCP poll (3s) + focus|"
        "Active page, filters, selection, workbenches & activity",
        "Conversation history|SQLite (Harness)|MCP poll (4s) / AG-UI|"
        "Messages, turn locations, branch markers & preview overrides",
        "Selected thread|sessionStorage|Tab-local|"
        "Which thread is displayed in this tab's Agent drawer",
        "Drawer layout|localStorage|Browser-local|"
        "Open/closed, wide, and expanded drawer preferences",
        "Page context|history.state|Back / Forward popstate|"
        "Per-visit filters & selection keyed by layout SHA-256",
    ),
    "Web Platform Primitives": report(
        "Native web platform primitives in Fieldwork",
        "Primitive|Where used|Replaces|Accessibility & UX benefit",
        "<dialog> + showModal()|Row forms, delete confirm, mobile nav|"
        "Custom modal & focus traps|Native top layer, Esc & closedby='any'",
        "@container queries|StackTable & Records tables|"
        "Viewport-only media queries|Restacks tables inside narrow preview cards",
        "<details> / <summary>|Recent activity, Advanced, Archive|"
        "JS accordion widgets|Zero-JS disclosure with native keyboard UX",
        "inert attribute|PreviewCard while Agent runs|"
        "Manual tabIndex stripping|Blocks stale preview clicks during streaming",
        "axe-core + ARIA|Surface.test.tsx & shell controls|"
        "Manual-only audits|Automated landmark, table, focus & target checks",
    ),
    "Pydantic AI vs. Alternatives": report(
        "Why Python + Pydantic AI over alternatives",
        "Option|Strength|Why Fieldwork chose / passed",
        "Raw LLM SDK calls|Minimal abstraction|"
        "Passed — forces hand-rolling MCP plumbing, AG-UI streaming, and history",
        "Graph / chain DSLs|Visual workflow orchestration|"
        "Passed — adds DSL indirection when plain Python control flow is clearer",
        "TypeScript-only agent|Single language runtime|"
        "Passed — FastMCP, Pydantic v2, a2ui-core & pydantic-evals lead in Python",
        "Pydantic AI + Harness|Typed Agent, Capabilities, AG-UI, SQLite store|"
        "Chosen — shared Pydantic schemas, in-process MCP, fast FunctionModel evals",
    ),
    "Agent Capabilities & Providers": report(
        "Pydantic AI capabilities & subscription providers",
        "Component|Package / module|Role|Runtime behavior",
        "MCP(local=server)|pydantic-ai-slim|In-process MCP client|"
        "Calls the exact same FastMCP tool server as React",
        "TurnContext|agent_core.agent|AbstractCapability|"
        "Injects unconsumed activity delta & sets actor='agent'",
        "SqliteConversationStore|pydantic-ai-harness|Durable thread store|"
        "Persists messages, forks, titles & turn location metadata",
        "StepPersistence|pydantic-ai-harness|Checkpoint ledger|"
        "Records step snapshots & tool-effect ledger in SQLite",
        "Provider adapters|agent_core.providers|Model resolver|"
        "chatgpt:, claude:, google-ai:, x:, native names, or manual mode",
    ),
    "Backend Routes & Guards": report(
        "FastAPI endpoints & Pydantic v2 schema guards",
        "Surface|Technology|Validation / guard|Behavior",
        "/mcp|FastAPI + FastMCP|Tool input JSON Schema|"
        "Stateless Streamable HTTP mount sharing server lifespan",
        "/ag-ui|FastAPI + AGUIAdapter|Cursor + UsageLimits|"
        "SSE agent stream; returns 503 when model is disabled",
        "/health|FastAPI|HealthResponse model|"
        "Returns status=ok for Hypragent live readiness probe",
        "Group / Page / Block|Pydantic v2|extra='forbid' + validators|"
        "Strict portable workbench JSON (10 pages x 12 blocks max)",
        "Settings|pydantic-settings|AGENT_CORE_* env / .env|"
        "Server-only model & SQLite path; zero browser credentials",
    ),
    "SQLite Concurrency Guards": report(
        "SQLite storage & optimistic concurrency guards",
        "Mechanism|Table / field|Concurrency guard|Why it matters",
        "Workspace snapshot|workspace (id=1)|BEGIN IMMEDIATE + revision|"
        "Prevents lost updates across tabs and Agent runs",
        "Surface identity|surface_revision|Bumps on layout change only|"
        "Enables focus-preserving A2UI updateDataModel refreshes",
        "Activity trail|recent (max 50)|Monotonic seq + actor + UTC|"
        "Drives Recent activity & TurnContext unconsumed delta",
        "Conversation tree|SqliteConversationStore|record_version check|"
        "Protects Branch off forks against concurrent edits",
        "Step checkpoints|SqliteStepStore|Per-run step snapshots|"
        "Supports safe manual recovery after reload without replay",
    ),
    "MCP Form Demos": report(
        "Interactive walkthrough checklist",
        "Demo|Technology|Focus|Status",
        "Layer filter|A2UI + FastMCP|Direct UI|Try next",
        "Inline preview|AG-UI + A2UI|Agent|Try next",
        "Branch topic|Pydantic AI Harness|Conversations|Try next",
        "In-place edit|React 19 + Pydantic|Workbenches|Try next",
    ),
    "Verification Toolchain": report(
        "Static, contract, eval & live verification layers",
        "Layer|Tools|What it verifies|Cadence",
        "Python static|ruff, ty (all=error), deptry, vulture|"
        "Formatting, strict types, unused deps & dead code|make check",
        "Web static|oxfmt, oxlint, tsc, knip, vite build|"
        "Formatting, strict TS, dead exports & production bundle|make check",
        "Backend & evals|pytest, hypothesis, pydantic-evals|"
        "Direct vs. Agent parity, SQLite revisions, CLI fixtures|make test",
        "Cross-wire UI|vitest, jsdom, Testing Library, axe-core|"
        "Python A2UI JSON in React, AG-UI SSE, accessibility|make test",
        "Architecture & live|Hypragent boundaries, startup budget, /health|"
        "Import isolation, lazy leaf import, live Uvicorn probe|make gate-full",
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
