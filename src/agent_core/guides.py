"""Opinionated technical deep-dives and page specs for built-in workbenches."""

from pydantic import BaseModel

from agent_core.catalog import Dataset


class PageSpec(BaseModel):
    title: str
    note: str
    dataset: Dataset | None = None


OVERVIEW_NOTES = {
    "Overview": (
        "## What Fieldwork is testing\n\n"
        "Most AI apps bolt a chat sidebar onto a separate REST app. The human clicks "
        "one set of endpoints, the agent calls a narrower set of wrappers, and the "
        "two drift apart within weeks.\n\n"
        "Fieldwork tests a stricter premise: **the console is a shared workspace "
        "operated by a person and a Pydantic AI agent through the exact same MCP "
        "tools.** Durable workbenches outlive chat; the Agent is one way to read, "
        "filter, preview, or reshape them.\n\n"
        "### The core opinions demonstrated here\n"
        "- **MCP for UI + Agent:** One FastMCP server serves both React (Streamable "
        "HTTP) and Pydantic AI (in-process). Turn the model off and every manual "
        "action still works.\n"
        "- **Declarative A2UI 1.0 surfaces:** Python compiles pages into a small, "
        "custom catalog (`urn:agent-core:console:v1`) instead of letting an agent "
        "emit arbitrary JSX or HTML.\n"
        "- **Python + Pydantic AI backend:** One typed schema language across API, "
        "tools, A2UI surfaces, and SQLite, with plain Python control flow and "
        "deterministic evals.\n"
        "- **Native web primitives:** `<dialog>`, `@container`, `<details>`, "
        "`inert`, and `axe-core` instead of heavy widget frameworks.\n\n"
        "> **Try it right here:** Click a layer bar or filter the table below. Both "
        "call `filter_stack` over MCP and update this A2UI surface via "
        "`updateDataModel` without a model call or losing keyboard focus. Select a "
        "row to watch the Agent's context chip and **Recent activity** update."
    ),
    "Catalog": (
        "## Multi-page state and layout-hashed history\n\n"
        "Each page visit stores its active filter, per-block pinned filters, and "
        "selected technology in `history.state` — outside the URL — alongside a "
        "SHA-256 hash of the page's block layout.\n\n"
        "- **Clean sharing:** Copying the URL shares the destination, not stale "
        "temporary filters.\n"
        "- **Safe Back/Forward:** Navigating history restores context in a single "
        "revision-checked `open_page` call, and ignores stale state if the page "
        "layout changed.\n"
        "- **Per-block pinning:** A `StackTable` or `Summary` can either follow the "
        "page filter or pin its own starting layer (`Protocols`, `Python`, `Web`)."
        "\n\n"
        "> **Try it:** Filter this page to `Python`, switch back to **Overview**, "
        "then press browser Back. Or click **Duplicate to edit** to customize "
        "blocks and pin a layer filter directly on the page."
    ),
}

WORKBENCH_PAGES: dict[str, list[PageSpec]] = {
    "MCP for UI (FastMCP)": [
        PageSpec(
            title="Why MCP for UI?",
            note=(
                "## Why drive a React UI through MCP?\n\n"
                "Most engineers are rightly skeptical when they hear a browser app "
                "calls MCP tools over HTTP. Isn't MCP for LLMs? Why not REST or "
                "tRPC?\n\n"
                "The MCP tools specification explicitly allows user interfaces to "
                "invoke tools directly. In Fieldwork, `src/agent_core/tools.py` "
                "registers one FastMCP server: React connects over Streamable HTTP "
                "at `/mcp/` (`@modelcontextprotocol/client`), while Pydantic AI "
                "connects in-process via `MCP(local=server)`.\n\n"
                "### What this buys you\n"
                "- **Zero drift between human and agent:** Filtering, navigation, "
                "workbench edits, and row updates execute the exact same Python "
                "function, Pydantic validation, SQLite transaction, and optimistic "
                "revision check.\n"
                "- **Manual mode for free:** Set `AGENT_CORE_MODEL=` to disable the "
                "LLM and 100% of the console still works — no dead UI paths and no "
                "parallel REST layer to keep in sync.\n"
                "- **Mechanical parity testing:** `tests/test_parity.py` runs "
                "identical commands directly via MCP and through Pydantic AI, "
                "asserting identical workspace snapshots except `actor` (`person` "
                "vs. `agent`).\n"
                "- **Schema-driven forms:** Tools attach `_meta['agent-core/form']` "
                "so `Report.tsx` discovers form labels, enums, and numeric bounds "
                "from `tools/list` instead of hand-coding a modal per table.\n\n"
                "> **Try it:** Open **Demos & Tooling → MCP Form Demos**, edit a "
                "row manually, then ask the Agent to edit another row. Check "
                "**Recent activity** to see both calls hit the exact same tool."
            ),
            dataset="MCP vs. Separate API",
        ),
        PageSpec(
            title="Trade-offs & Registry",
            note=(
                "## Where skeptics are right: real trade-offs\n\n"
                "Using MCP as the UI mutation boundary is a deliberate architectural "
                "bet, not a universal default. Here is what it costs and where we "
                "draw the line:\n\n"
                "- **Envelope & latency overhead:** JSON-RPC over Streamable HTTP is "
                "heavier than a specialized REST endpoint. Never route keystrokes, "
                "hover states, drag coordinates, or binary streams through MCP.\n"
                "- **Keep shell chrome in React:** Drawer open/width state, unsent "
                "composer drafts, focus management, undo notices, and file export "
                "stay strictly local to React — only shared domain state crosses "
                "MCP.\n"
                "- **LLM tool-budget discipline:** Exposing 200 fine-grained CRUD "
                "endpoints ruins agent tool selection. Fieldwork stays disciplined "
                "at **20 coarse, composable tools**.\n"
                "- **Authorization must live at the tool boundary:** Sharing one "
                "registry means neither UI visibility nor prompt text grants "
                "authority. Production deployments must enforce caller identity, "
                "scopes, and approvals inside each tool."
            ),
            dataset="MCP Tool Registry",
        ),
    ],
    "AG-UI & Streaming": [
        PageSpec(
            title="Why AG-UI?",
            note=(
                "## Why AG-UI instead of custom chat SSE?\n\n"
                "Rolling your own Server-Sent Events protocol for chat looks easy "
                "until you need tool call lifecycles, inline interactive cards, "
                "server-authoritative history, and post-turn state synchronization. "
                "Fieldwork uses `ag-ui-protocol`, Pydantic AI's `AGUIAdapter`, and "
                "`@ag-ui/client` (`HttpAgent`) over `/ag-ui`.\n\n"
                "### What it buys you\n"
                "- **One turn in, authoritative history on the server:** The browser "
                "sends only the new user message plus advisory `Cursor` state "
                "(`revision`, modified preview cards, optional draft title). The "
                "server loads full history from SQLite and budgets each turn "
                "independently (`TURN_REQUESTS = 10`).\n"
                "- **Clean separation of chat vs. workspace truth:** Text and tool "
                "progress stream live; when the run completes, `publish()` re-reads "
                "the workspace via MCP and emits a final `STATE_SNAPSHOT` carrying "
                "the fresh A2UI surface.\n"
                "- **Safe reload recovery:** Pending prompts are recorded in "
                "`sessionStorage` before sending. On reload, `useThread` reconciles "
                "against saved SQLite history and offers manual Retry/Edit without "
                "blindly replaying side-effecting tools.\n\n"
                "### Trade-offs\n"
                "- **CLI subscription adapters don't stream tokens:** Headless CLI "
                "providers (`claude:`, `google-ai:`, `x:`) emit AG-UI frames per "
                "completed step rather than token-by-token.\n"
                "- **Convention over magic:** Embedding an A2UI surface inside "
                "`STATE_SNAPSHOT` is a project convention that requires keeping "
                "Python `Snapshot` and TypeScript Zod `viewSchema` aligned."
            ),
            dataset="AG-UI Wire Lifecycle",
        ),
    ],
    "A2UI 1.0 Surfaces": [
        PageSpec(
            title="Why A2UI?",
            note=(
                "## Why a custom A2UI 1.0 catalog instead of agent-generated JSX?\n\n"
                "Letting an LLM generate raw React/HTML looks flashy in demos and "
                "breaks immediately in real workspaces: inconsistent accessibility, "
                "broken styling, XSS/supply-chain risk in saved artifacts, and lost "
                "focus on every re-render.\n\n"
                "Fieldwork compiles every page in Python (`src/agent_core/surface.py`) "
                "into a validated A2UI 1.0 `CreateSurfaceMessage` (`a2ui-core`) "
                "targeting a **closed, custom catalog** (`urn:agent-core:console:v1`) "
                "rendered by `@a2ui/react` and `@a2ui/web_core`.\n\n"
                "### Why we skip A2UI's Basic Catalog\n"
                "- **Domain-meaningful primitives:** An agent should compose "
                "`Summary`, `Layers`, `StackTable`, `Records`, and `Note` — not "
                "spend tokens positioning nested `Row`/`Text`/`Padding` primitives.\n"
                "- **Safe portable workbenches:** Exported and imported JSON files "
                "contain only validated block declarations — zero executable code, "
                "zero arbitrary URLs, zero unauthorized tool names.\n"
                "- **Focus-preserving live updates:** When data changes on the same "
                "page, `Surface.tsx` feeds `updateDataModel` into `MessageProcessor` "
                "instead of remounting the tree, so keyboard focus stays on the "
                "button you just pressed.\n\n"
                "### Trade-offs\n"
                "- **Expressiveness ceiling:** The Agent cannot invent brand-new "
                "visualizations outside the registered catalog until an engineer "
                "adds and tests a new component."
            ),
            dataset="A2UI vs. Generated JSX",
        ),
        PageSpec(
            title="Catalog & Focus",
            note=(
                "## Inside `urn:agent-core:console:v1`\n\n"
                "Python projects each page into a flat component list wrapped in a "
                "root `Column`, with data bound via JSON pointers (`@path`) to "
                "`/stack`, `/scopeN` (for pinned blocks), or `/recordsN` (for live "
                "datasets).\n\n"
                "Because `surface_revision` bumps only when the page or block layout "
                "changes — not when a filter or selection changes — `Surface.tsx` "
                "knows when to call `updateDataModel` in place versus building a new "
                "surface.\n\n"
                "`agent-web/src/Surface.test.tsx` enforces the Python-to-React "
                "contract by executing Python to emit real A2UI JSON, parsing it "
                "with Zod, rendering it through `@a2ui/react`, checking focus "
                "preservation, and auditing the result with `axe-core`."
            ),
            dataset="A2UI Catalog",
        ),
    ],
    "React 19 & State": [
        PageSpec(
            title="State Boundaries",
            note=(
                "## Drawing the line between SQLite and React\n\n"
                "A common mistake in collaborative or agentic UIs is shoving "
                "everything into React state — or pushing purely local UI chrome "
                "onto the server. Fieldwork splits state strictly by ownership:\n\n"
                "- **Shared truth in SQLite:** Active page, layer filters, selected "
                "technology, custom workbenches, conversation history, and the "
                "50-entry activity log.\n"
                "- **Tab & browser ergonomics in React:** Which thread is open in "
                "the Agent drawer (`sessionStorage`), drawer open/wide/expanded "
                "prefs (`localStorage`), unsent drafts, wake consent, and edit-mode "
                "chrome.\n"
                "- **Navigation context in `history.state`:** Back/Forward restores "
                "each visit's filters via MCP without polluting URLs.\n\n"
                "### Why React 19 + Zod here\n"
                "- React 19 renders the shell, hoists per-page `<title>` tags, and "
                "integrates cleanly with `@a2ui/react`.\n"
                "- Every MCP and AG-UI response is validated with Zod schemas at "
                "the client boundary (`lib/console.ts`, `lib/operations.ts`) so "
                "contract drift fails loudly in tests instead of silently rendering "
                "broken UI."
            ),
            dataset="Client & Shared State",
        ),
        PageSpec(
            title="In-Place Editing",
            note=(
                "## Direct manipulation without modal wizards\n\n"
                "`useWorkbenchEditor.ts` turns any custom workbench into a live "
                "editable canvas without a separate builder screen:\n\n"
                "- **Zero-modal creation:** Clicking **New workbench**, **Duplicate "
                "to edit**, or **Import** calls `save_group` immediately with a "
                "unique name and lands in edit mode with **Undo** ready.\n"
                "- **Serialized mutation queue:** Edits chain on a promise queue "
                "against the latest returned `revision`, so blurring a title rename "
                "and immediately clicking **Add page** applies both edits in order "
                "instead of dropping the second or colliding.\n"
                "- **Scoped undo:** Removing a block, deleting a page, archiving, "
                "or duplicating offers one-click Undo that expires safely once a "
                "subsequent edit saves.\n\n"
                "> **Try it:** Click **Duplicate to edit** on this workbench, rename "
                "it inline, reorder blocks, and click **Undo** on a removal."
            ),
        ),
    ],
    "Modern Web & CSS": [
        PageSpec(
            title="Platform Primitives",
            note=(
                "## Why native web platform APIs over a UI component library\n\n"
                "Pulling in a heavy component library for dialogs, popovers, "
                "accordions, and responsive tables adds bundle weight, focus-trap "
                "bugs, and brittle CSS overrides. Guided by Google's Modern Web "
                "Guidance, Fieldwork builds directly on baseline and modern browser "
                "primitives.\n\n"
                "### What this buys you\n"
                "- **Top-layer modals for free:** Native `<dialog>.showModal()` "
                "handles focus trapping, Escape dismissal, `::backdrop`, and making "
                "background DOM inert — plus `closedby='any'` light-dismiss.\n"
                "- **Container-aware tables:** CSS `@container` queries turn "
                "`StackTable` and `Records` into stacked cards based on the block's "
                "own width, so the exact same component adapts cleanly inside a "
                "narrow Agent preview card or a full-width page.\n"
                "- **Zero-JS disclosures:** Native `<details>` / `<summary>` powers "
                "**Recent activity**, **Advanced** block settings, and **Archived** "
                "workbenches.\n\n"
                "### Trade-offs\n"
                "- Native controls require explicit CSS craftsmanship (logical "
                "properties, coarse-pointer 44px+ targets, fallback light-dismiss "
                "pointer handling where `closedby` is still rolling out) and "
                "automated `axe-core` verification in `Surface.test.tsx`."
            ),
            dataset="Web Platform Primitives",
        ),
    ],
    "Python & Pydantic AI": [
        PageSpec(
            title="Why Python & Pydantic AI?",
            note=(
                "## Why Python for the agent when the UI is TypeScript?\n\n"
                "Running two runtimes (`uv` + `pnpm`) is a real cost, so choosing "
                "Python has to pay for itself. In an agent-first architecture, it "
                "does:\n\n"
                "- **Ecosystem gravity:** `pydantic`, `pydantic-ai`, `pydantic-evals`, "
                "`fastmcp`, `a2ui-core`, and `ag-ui-protocol` all land first-class "
                "in Python with shared Pydantic v2 models across every layer.\n"
                "- **One typed schema end-to-end:** FastAPI routes, FastMCP tool "
                "inputs, strict portable workbench JSON (`extra='forbid'`), A2UI "
                "surfaces, and SQLite state all derive from the same Python types.\n"
                "- **Modern Python ergonomics:** Python 3.15 + `uv` + `ruff` + `ty` "
                "(`all = 'error'`) delivers strict static typing and sub-second "
                "lint/type checks without sacrificing Python's clarity.\n\n"
                "## Why Pydantic AI (and not raw SDKs or graph DSLs)?\n\n"
                "- **Plain Python, not a proprietary graph language:** An agent is a "
                "typed `Agent[StateDeps[Cursor], str]` with normal Python control "
                "flow, readable tracebacks, and dependency injection.\n"
                "- **Composable capabilities (`AbstractCapability`):** "
                "`MCP(local=server)` attaches the local tool server, while our "
                "80-line `TurnContext` capability injects unconsumed workspace "
                "activity per turn and tags every agent tool call with "
                "`CURRENT_ACTOR = 'agent'`.\n"
                "- **Built-in Harness & AG-UI:** `pydantic-ai-harness` gives us "
                "`SqliteConversationStore` (durable threads, branching, metadata) "
                "and `StepPersistence` (checkpoint ledger) without hand-rolling "
                "conversation state machines.\n"
                "- **Fast, deterministic testing:** `FunctionModel` and "
                "`pydantic-evals` exercise real tool loops and parity assertions in "
                "milliseconds with zero live API calls.\n\n"
                "### Trade-offs\n"
                "- Two toolchains (`uv` + `pnpm`) and a cross-language wire boundary "
                "(guarded by `Surface.test.tsx` and `Conversation.test.tsx` running "
                "Python directly during Vitest)."
            ),
            dataset="Pydantic AI vs. Alternatives",
        ),
        PageSpec(
            title="Capabilities & Providers",
            note=(
                "## How `TurnContext`, Harness, and providers wire together\n\n"
                "Each completed turn stores its starting page and the workspace "
                "sequence cursor (`last_seq`) in `SqliteConversationStore` metadata. "
                "On the next turn, `TurnContext` reads every activity entry with "
                "`seq > last_seq` and injects it into per-run instructions as "
                "explicitly untrusted data — so the Agent knows what you did since "
                "you last spoke without re-reading the entire workspace blindly.\n\n"
                "### Server-selected model providers\n"
                "`AGENT_CORE_MODEL` in `.env` chooses the provider on the server "
                "(never from the browser): native `openai-codex:` via `chatgpt:`, "
                "or isolated headless CLI adapters for `claude:`, `google-ai:`, and "
                "`x:`. An empty value cleanly disables the model while keeping all "
                "manual MCP workflows alive."
            ),
            dataset="Agent Capabilities & Providers",
        ),
    ],
    "FastAPI & Pydantic v2": [
        PageSpec(
            title="HTTP & Strict Schemas",
            note=(
                "## Thin ASGI transport + strict schema boundaries\n\n"
                "FastAPI (`src/agent_core/api.py`) stays intentionally thin (~90 "
                "lines): it shares lifespan with FastMCP's stateless Streamable HTTP "
                "app at `/mcp`, dispatches AG-UI SSE at `/ag-ui`, and serves "
                "`/health`.\n\n"
                "### Enforced architectural boundaries\n"
                "- **No web-framework leakage:** `pyproject.toml` configures "
                "Hypragent import-boundary rules forbidding `fastapi` and `uvicorn` "
                "anywhere in `src/agent_core` outside `api.py`, and forbidding eager "
                "imports on package load (`tests/test_startup.py`).\n"
                "- **Strict untrusted input validation:** Workbench models "
                "(`Group`, `Page`, `Block`) inherit from `Definition` with "
                "`ConfigDict(extra='forbid')`, `StringConstraints`, and "
                "`@model_validator`. Imported workbench JSON cannot inject unknown "
                "fields, arbitrary tool names, or executable code.\n"
                "- **Server-only settings:** `pydantic-settings` reads "
                "`AGENT_CORE_MODEL` and `AGENT_CORE_DATABASE` from environment/`.env` "
                "with zero browser credential surfaces."
            ),
            dataset="Backend Routes & Guards",
        ),
    ],
    "SQLite & Concurrency": [
        PageSpec(
            title="Single-File Concurrency",
            note=(
                "## Why one SQLite file with optimistic revisions?\n\n"
                "For a local-first single-workspace prototype, standing up Postgres, "
                "Redis, and a pub/sub broker adds operational drag before the "
                "interaction model is even proven. Fieldwork keeps everything "
                "durable in `.agent-core/workspace.sqlite3`: workspace state, "
                "conversation trees, and harness step checkpoints.\n\n"
                "### How correctness is enforced\n"
                "- **Atomic revision checks:** Every mutation runs inside SQLite "
                "`BEGIN IMMEDIATE` and asserts `state.revision == revision`. Stale "
                "browser tabs, open row dialogs, or concurrent Agent tool calls fail "
                "cleanly with a retryable conflict error instead of clobbering newer "
                "state.\n"
                "- **Separate `surface_revision`:** Increments only on navigation or "
                "layout edits, letting A2UI refresh data in place without remounting "
                "focused controls.\n"
                "- **Bounded activity log:** Keeps the 50 most recent mutations with "
                "monotonic sequence number, actor (`person` or `agent`), and UTC "
                "timestamp.\n\n"
                "### Trade-offs & what changes at scale\n"
                "- **Coarse lock granularity:** One global workspace `revision` "
                "means a filter click in Tab A can conflict with a workbench edit in "
                "Tab B. Multi-user deployments should split per-workbench revisions "
                "and add authenticated principals, row-level authorization, and "
                "resumable change streams."
            ),
            dataset="SQLite Concurrency Guards",
        ),
    ],
    "MCP Form Demos": [
        PageSpec(
            title="Live Schema-Driven Form",
            note=(
                "## Live MCP Form Demo #1: Zero-boilerplate row actions\n\n"
                "When a live `Records` table mounts, `Report.tsx` queries MCP "
                "`tools/list` and looks for approved tools carrying "
                "`_meta['agent-core/form']`. That metadata maps the tool's arguments "
                "to table columns, while the tool's JSON Schema supplies labels, "
                "required fields, enum choices, and numeric bounds.\n\n"
                "- **Immutable key & captured revision:** Opening the native "
                "`<dialog>` locks the row key and the workspace `revision` at open "
                "time — if the Agent edits the workspace while your dialog is open, "
                "submitting fails safely instead of overwriting the newer change.\n"
                "- **Same tool for both callers:** `update_demo_status` validates "
                "and logs the before → after column diff identically whether clicked "
                "here or invoked by the Agent.\n\n"
                "> **Try it:** Click **Update demo** on any row below, OR open the "
                "**Agent** drawer and ask: `Mark Inline preview as Explored and "
                "keep its focus.` Then inspect **Recent activity**."
            ),
            dataset="MCP Form Demos",
        ),
    ],
    "Testing & Evals": [
        PageSpec(
            title="Verification Philosophy",
            note=(
                "## How to test an agentic app without flaky live LLM suites\n\n"
                "Agentic apps fail most often at the seams: schema drift between "
                "Python and TypeScript, stale revisions, broken focus/ARIA in "
                "generated UI, or human-vs-agent tool divergence. Fieldwork tests "
                "every seam deterministically in ~15 seconds via `make gate-full`.\n\n"
                "- **Direct vs. Agent parity (`pydantic-evals`):** "
                "`tests/test_parity.py` evaluates identical commands through direct "
                "MCP calls and a `FunctionModel` agent, verifying identical SQLite "
                "outcomes with distinct actor attribution.\n"
                "- **Cross-language wire contract (`Surface.test.tsx`):** Vitest "
                "invokes Python via `uv run` to emit real A2UI 1.0 JSON, parses it "
                "with Zod, renders it in `@a2ui/react`, checks focus preservation, "
                "and runs `axe-core`.\n"
                "- **Real CLI subprocess fixtures (`test_providers.py`):** Exercises "
                "stdin/stdout parsing and environment isolation for all three CLI "
                "providers without touching live accounts.\n"
                "- **Static & architectural gates:** `ty` (`all = 'error'`), `ruff`, "
                "`deptry`, `vulture`, `oxlint`, `oxfmt`, `tsc`, `knip`, import "
                "boundaries, startup import budgets, and a live `/health` probe.\n\n"
                "> **Honest gap:** Scripted `FunctionModel` tests prove plumbing "
                "and invariants, not whether a live LLM chooses the right tool on "
                "ambiguous prompts — that still needs periodic live evals."
            ),
            dataset="Verification Toolchain",
        ),
        PageSpec(
            title="Eval Scenarios Demo",
            note=(
                "## Live MCP Form Demo #2: Shared scenario tracker\n\n"
                "This live `Records` table is bound to `update_eval_scenario` via "
                "`_meta['agent-core/form']`. Every change persists to SQLite and "
                "appends a diff to **Recent activity**.\n\n"
                "> **Try it:** Click **Update scenario** on `EVAL-01`, or ask the "
                "**Agent**: `Move EVAL-01 to Verified and keep its runner.`"
            ),
            dataset="Testing & Evals",
        ),
    ],
    "Sync & Polling Sandbox": [
        PageSpec(
            title="Numeric Bounds Demo",
            note=(
                "## Why polling (for now) + Live MCP Form Demo #3\n\n"
                "Visible tabs poll over stateless MCP HTTP (3s workspace, 4s active "
                "thread, 5s directory, plus window focus). Why not WebSockets or "
                "push SSE from day one? Stateless HTTP survives Uvicorn reloads and "
                "proxies cleanly with zero connection-state bookkeeping, while "
                "version tokens (`record_version`) skip unchanged payloads.\n\n"
                "The trade-off is obvious: up to 3-4 seconds of lag between tabs "
                "and wasted idle requests when nothing changed — moving to resumable "
                "change notifications is a clear next step.\n\n"
                "### Schema-enforced integer bounds\n"
                "The table below is a safe SQLite sandbox bound to `update_sync_demo` "
                "(changing rows tests the form and activity log; it does not alter "
                "live browser timers). Notice how Pydantic's `Field(ge=1, le=60)` "
                "drives both browser `<input type='number' min='1' max='60'>` and "
                "server validation.\n\n"
                "> **Try it:** Click **Tune sandbox**, try entering `0` or `99` to "
                "see validation block it, or ask the **Agent**: `Set Active thread "
                "to 10 seconds and keep its mode.`"
            ),
            dataset="Sync & Polling Sandbox",
        ),
    ],
}
