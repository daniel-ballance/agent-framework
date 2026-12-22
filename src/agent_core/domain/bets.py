"""The opinions this project holds, written as decision records.

Each bet states a claim, the objection a sceptic would raise, what the choice
buys, what it costs, and what evidence would reverse it. The Bets block renders
one bet as a full card or the whole ledger as a grid. ``proof`` paths are
checked by ``tests/test_domain.py`` so a bet cannot cite a file that has moved.
"""

from typing import Literal

from pydantic import BaseModel

Status = Literal["Holding", "Known debt", "Open gap"]
ALL_BETS = "All bets"


class Bet(BaseModel):
    number: int
    title: str
    area: str
    status: Status
    claim: str
    objection: str
    answer: str
    buys: list[str]
    costs: list[str]
    wrong_if: str
    proof: list[str]
    # Where the deep dive lives: a built-in workbench title and page index.
    workbench: str
    page: int = 0


class Ledger(BaseModel):
    """What a Bets block binds to: one bet, or all of them."""

    bets: list[Bet]


BETS = [
    Bet(
        number=1,
        title="One tool surface",
        area="Protocols",
        status="Holding",
        claim="Every action in the console is one MCP tool. The browser calls it "
        "over HTTP and the agent calls it in process. There is no second API.",
        objection="MCP is for models. A browser should talk to a REST API.",
        answer="The MCP tools specification lets a user interface invoke tools "
        "directly. Once the UI does, what the person can do and what the agent "
        "can do stop being two lists that somebody has to keep in step.",
        buys=[
            "Parity by construction. A click and an agent call run the same "
            "function, validation, transaction and activity entry.",
            "Manual mode is free. Set AGENT_CORE_MODEL= and every control still "
            "works, because nothing depended on the model.",
            "Parity is testable. Each case runs through a direct call and "
            "through the agent and must leave identical workspaces.",
            "Forms come from tool schemas, so a new row action needs no frontend code.",
        ],
        costs=[
            "JSON-RPC framing on every call. Keystrokes, drags and hover state "
            "never go through it.",
            "Tool definitions consume context each turn. The server filters "
            "the registry by level and application.",
            "Authorization has to live inside each tool. Hiding a button "
            "protects nothing.",
        ],
        wrong_if="Shared state needs high-frequency or binary traffic such as "
        "canvas drags, uploads or presence. Those want a channel beside MCP, "
        "not inside it.",
        proof=[
            "src/agent_core/tools.py",
            "agent-web/src/lib/console.ts",
            "tests/test_parity.py",
        ],
        workbench="MCP Drives the UI",
    ),
    Bet(
        number=2,
        title="Pages are data",
        area="Protocols",
        status="Holding",
        claim="Python compiles each page into an A2UI 1.0 surface that names "
        "components from a catalog this app registered. Nobody, human or model, "
        "can supply markup, URLs or tool names.",
        objection="Generated UI is the point of an agent. A fixed catalog makes "
        "it dull.",
        answer="The agent composes pages; it does not author components. It "
        "gives up novelty and gets output that is accessible, consistent, cheap "
        "in tokens and safe to save and share.",
        buys=[
            "Saved and imported workbenches are inert JSON. Nothing in them executes.",
            "A data change is an updateDataModel on the same surface, so "
            "keyboard focus and scroll position survive it.",
            "A block costs a few tokens (component, dataset, layer) instead of "
            "a tree of rows and padding.",
            "The gate checks every built-in page against the React catalog. "
            "Rendering tests audit representative pages with axe-core.",
            "Text follows the same rule. A Note and an agent reply are parsed "
            "into nodes and drawn as elements, so Markdown renders and markup "
            "typed by anyone stays text.",
        ],
        costs=[
            "A new visual needs a React renderer, a catalog export and a test. "
            "New data bindings may also need Python changes.",
            "Carrying the surface inside the snapshot is this project's "
            "convention. Zod on the client is what keeps it honest.",
        ],
        wrong_if="People keep asking for views the catalog cannot express and "
        "adding components becomes the bottleneck. Widen the catalog with a "
        "generic chart or layout block before reaching for generated markup.",
        proof=[
            "src/agent_core/surface.py",
            "src/agent_core/catalog.py",
            "agent-web/src/a2ui.test.ts",
            "agent-web/src/Surface.tsx",
            "agent-web/src/lib/note.ts",
            "agent-web/src/Surface.test.tsx",
        ],
        workbench="A2UI Surfaces",
    ),
    Bet(
        number=3,
        title="The workbench outlives the chat",
        area="Interaction",
        status="Holding",
        claim="The durable artifact is a workbench: named pages of blocks, saved "
        "on the server and exportable as JSON. Chat is one of two ways to "
        "change it. Direct manipulation is the other.",
        objection="People want to ask for things, not maintain dashboards.",
        answer="They want both, at different moments. An answer worth keeping "
        "should become a place you can return to tomorrow without asking again, "
        "and fix by hand when the agent got it nearly right.",
        buys=[
            "A preview in chat is promoted to a page by value. The page then "
            "shows live rows, not a frozen answer.",
            "Edit mode and the agent call the same save_group, so either can "
            "finish what the other started.",
            "Built-in pages are locked. One click duplicates one into an "
            "editable copy.",
        ],
        costs=[
            "Two editing paths to keep coherent: in-place edit chrome and agent edits.",
            "A save replaces the whole workbench definition, so concurrent "
            "edits lean on the revision check rather than merging.",
        ],
        wrong_if="Usage shows nobody returns to saved pages. Then the product "
        "is a chat with rich answers and this layer is overhead.",
        proof=[
            "src/agent_core/definitions.py",
            "agent-web/src/useWorkbenchEditor.ts",
            "tests/test_components.py",
        ],
        workbench="Workbench Over Chat",
    ),
    Bet(
        number=4,
        title="The agent is told what happened",
        area="Interaction",
        status="Holding",
        claim="Each turn the agent receives the current view and the activity "
        "since its last reply in that thread: who did what, and when. It reads "
        "full page data only when it asks for it.",
        objection="Just send the whole screen every turn.",
        answer="A screen dump costs tokens on every turn and still does not say "
        "what changed. A short list of attributed actions does, and it works "
        "across tabs and across the agent's own earlier calls.",
        buys=[
            "“What have I been doing?” has a real answer, with the "
            "person's actions and the agent's kept apart.",
            "Page actions stage context for the next turn without spending a "
            "model request.",
            "Waking the agent is opt-in per tab and per block, so a click "
            "never starts a turn by surprise.",
        ],
        costs=[
            "Activity entries are prose written by tools. They are passed to "
            "the model as untrusted data and are not an audit log.",
            "Only the 50 most recent entries are kept, so a long absence can "
            "outrun the window.",
        ],
        wrong_if="The agent needs exact causal history, such as which field "
        "changed and because of what. That calls for a structured event log "
        "with operation and causation ids.",
        proof=[
            "src/agent_core/agent.py",
            "src/agent_core/conversations.py",
            "tests/test_history.py",
        ],
        workbench="Workbench Over Chat",
        page=1,
    ),
    Bet(
        number=5,
        title="The server owns the conversation",
        area="Protocols",
        status="Holding",
        claim="The browser sends one new message. History, tool results, titles "
        "and branches live in SQLite on the server and stream back over AG-UI.",
        objection="Chat clients keep the messages and post the whole list.",
        answer="Tabs, devices, branching and resetting the model's context all "
        "need one authority. AG-UI already has events for text, tool calls and "
        "state, so the transport is not ours to invent.",
        buys=[
            "Any tab or device opens the same thread in the same state.",
            "New topic resets what the model sees without deleting anything. "
            "Branch off forks a thread on the server with a stated purpose.",
            "A run ends with a state snapshot read back from the workspace, so "
            "the chat and the page cannot disagree.",
            "A reload mid-turn offers Retry or Edit. It never replays tools on "
            "its own.",
        ],
        costs=[
            "Subscription CLI providers answer once per step, not token by token.",
            "Other tabs learn about a new message by polling every four seconds.",
        ],
        wrong_if="The product has to work offline or keep conversations out of "
        "server storage.",
        proof=[
            "src/agent_core/api.py",
            "agent-web/src/useThread.ts",
            "tests/test_history.py",
        ],
        workbench="AG-UI Streaming",
    ),
    Bet(
        number=6,
        title="Python runs the agent",
        area="Backend",
        status="Holding",
        claim="The agent, the tools, the schemas and the page projection are "
        "Python with Pydantic. TypeScript renders and nothing else.",
        objection="The UI is TypeScript. One language would be simpler.",
        answer="The schema is the product here, and Pydantic is where MCP, "
        "A2UI, AG-UI and evals already meet. Pydantic AI keeps the agent an "
        "ordinary typed object instead of a graph written in someone's DSL.",
        buys=[
            "One model type defines tool input, the stored document, exported "
            "JSON and the wire payload.",
            "Capabilities compose: the in-process MCP server and the per-turn "
            "context are each a few lines.",
            "The harness supplies the conversation store, forking and step "
            "persistence.",
            "A scripted FunctionModel drives the real tool loop in tests with "
            "no provider and no network.",
        ],
        costs=[
            "Two toolchains (uv and pnpm) and a wire boundary that needs "
            "contract tests.",
            "The Zod schemas mirror the Pydantic models by hand.",
        ],
        wrong_if="The team is TypeScript-only and will not touch the agent. "
        "Generate the Zod side from JSON Schema first, and change runtimes "
        "only if that is not enough.",
        proof=[
            "src/agent_core/agent.py",
            "src/agent_core/definitions.py",
            "agent-web/src/lib/console.ts",
        ],
        workbench="Python & Pydantic AI",
    ),
    Bet(
        number=7,
        title="The server picks the model",
        area="Backend",
        status="Holding",
        claim="AGENT_CORE_MODEL on the API host selects the model. The browser "
        "never holds a credential and cannot choose a provider. A subscription "
        "CLI counts as a provider.",
        objection="Use an API key like everyone else.",
        answer="You can: native Pydantic AI model names pass straight through. "
        "During development a signed-in CLI is the model you already pay for, "
        "and an empty setting proves the console never needed one.",
        buys=[
            "No key reaches the browser and there is no provider picker to secure.",
            "Development runs on an existing ChatGPT, Claude, Google or xAI "
            "subscription.",
            "The adapters are tested as real subprocesses against executable "
            "fixtures, never live accounts.",
        ],
        costs=[
            "A CLI adapter starts a process per model step and cannot stream tokens.",
            "It depends on each CLI's flags, login state and plan terms, and "
            "supports text and function tools only.",
        ],
        wrong_if="This serves more than one person. Use a metered provider "
        "with per-user quotas and drop the CLI adapters.",
        proof=[
            "src/agent_core/providers/__init__.py",
            "src/agent_core/providers/cli.py",
            "tests/test_providers.py",
        ],
        workbench="Python & Pydantic AI",
        page=2,
    ),
    Bet(
        number=8,
        title="One file, one revision",
        area="Backend",
        status="Known debt",
        claim="One workspace revision orders changes. A layout edit checks "
        "the workbench it names. A record decision checks the reviewed version.",
        objection="A single global revision cannot scale.",
        answer="SQLite serializes writes. Inside the lock, each command checks "
        "the state it depends on. A manager can decide a request even if "
        "someone just changed another record, and a rename survives a filter "
        "click made in another tab.",
        buys=[
            "A stale tab, an open dialog or a slow agent run fails cleanly "
            "instead of overwriting newer work.",
            "No schema migrations. The document is a Pydantic model that "
            "upgrades older copies as it loads, and the activity log is "
            "written in the same transaction.",
            "Two tabs can edit different incidents, or different workbenches, "
            "without losing either edit.",
        ],
        costs=[
            "Two edits to one workbench still collide, because a save "
            "replaces the whole definition.",
            "Filters, visits and automation saves still need the latest "
            "revision, so one tab's filter can refuse another's.",
            "Tabs notify each other locally. Other browsers still need polling.",
            "One workspace and no users. Everyone who can reach the port shares it.",
        ],
        wrong_if="Two people edit one workbench at once and conflicts become "
        "routine. Give pages and blocks stable ids so their edits can merge, "
        "and replace polling with a resumable change stream.",
        proof=[
            "src/agent_core/workspace.py",
            "src/agent_core/layout_commands.py",
            "tests/test_recovery.py",
            "tests/test_applications.py",
        ],
        workbench="One SQLite Workspace",
    ),
    Bet(
        number=9,
        title="Shared truth on the server",
        area="Web",
        status="Holding",
        claim="If two tabs should agree on it, it lives in SQLite. If it is "
        "about this window, such as drawer width, draft text or which thread "
        "is showing, it stays in the browser. Native elements do the rest.",
        objection="Reach for a state library and a component kit.",
        answer="The server snapshot already is the state, so there is nothing "
        "for a client store to cache or invalidate. The platform now ships the "
        "modal, disclosure and responsive-table behaviour a kit used to sell.",
        buys=[
            "No client cache to keep in step with the server.",
            "Back and Forward restore a page's filter and selection from "
            "history.state in one revision-checked call, and URLs stay clean.",
            "dialog, details, container queries and inert provide focus "
            "trapping, dismissal and narrow layouts with no library.",
        ],
        costs=[
            "Every shared interaction is a round trip. There is no optimistic update.",
            "The CSS is written by hand and has to be audited by hand for "
            "contrast and layout.",
        ],
        wrong_if="Interactions have to feel instant on a slow link. Add "
        "optimistic updates with reconciliation against the snapshot.",
        proof=[
            "agent-web/src/useWorkspace.ts",
            "agent-web/src/lib/routes.ts",
            "agent-web/src/styles/catalog.css",
        ],
        workbench="State Boundaries",
    ),
    Bet(
        number=10,
        title="Deterministic proof first",
        area="Proof",
        status="Open gap",
        claim="The suite proves the plumbing with scripted models and real "
        "wire payloads. Whether a live model chooses well is a separate and "
        "smaller question.",
        objection="If the real model is not in the test, the agent is not tested.",
        answer="Most failures in an agent product are at the seams: schema "
        "drift, stale revisions, lost focus, tools that behave differently "
        "for the two callers. Those are deterministic and should fail in "
        "seconds on every commit.",
        buys=[
            "The tests need no network and run one pytest worker per "
            "CPU core. The full gate takes about 30 seconds on 32 cores.",
            "Vitest executes Python, renders its real A2UI output in React "
            "and runs axe-core on the result.",
            "Import boundaries and a startup budget are checked like any other test.",
            "Chromium rehearsals replay recorded browser paths in CI and "
            "check layout from phone to desktop widths.",
        ],
        costs=[
            "A scripted model cannot show whether a real one picks the right "
            "tool for an ambiguous request. Twelve live cases can, but only "
            "when someone runs them, and their reports stay on that machine.",
            "jsdom skips colour contrast and layout. Chromium checks contrast "
            "on the practice applications. Other pages get layout checks only.",
        ],
        wrong_if="Regressions start coming from model behaviour rather than "
        "from seams. Run the live cases on a schedule against a metered "
        "model and keep each report to compare with the last.",
        proof=[
            "tests/test_parity.py",
            "agent-web/src/Surface.test.tsx",
            "tests/test_providers.py",
            "src/agent_core/evaluation.py",
            "agent-web/rehearse.mjs",
        ],
        workbench="Testing & Evals",
    ),
    Bet(
        number=11,
        title="The clock runs code, not a model",
        area="Interaction",
        status="Known debt",
        claim="An automation's condition is typed data, checked in Python "
        "against the tables the console already shows. A model runs only when "
        "rows match, and then with read-only tools, a budget and a conversation "
        "of its own.",
        objection="Let the agent wake up every few minutes and decide for itself "
        "whether anything needs doing. That is what an agent is for.",
        answer="A model that polls is paid every time nothing has happened, and "
        "its idea of 'something' cannot be read, tested or shown on a page. A "
        "condition written as data can be all three. Judgment is kept for the "
        "part worth paying for: what to say once the condition is true.",
        buys=[
            "Idle is free. A check that finds nothing calls no model and leaves "
            "the workspace revision alone, so an open form stays valid.",
            "The trigger is visible. The page shows which rows match now, before "
            "anything runs.",
            "One report per row. A row is reported when it starts matching, not "
            "every time the clock comes round.",
            "The whole path is tested with a fake clock and a scripted model.",
        ],
        costs=[
            "A condition can only say what the rules can: cells of one table, "
            "compared as text.",
            "Runs report and do not act. An unattended run that edits needs "
            "tools that cannot move the page someone is looking at.",
            "One worker inside the API process and one run at a time, so a slow "
            "report delays the next check.",
            "Intervals only. No time of day, no trigger from outside.",
        ],
        wrong_if="The conditions people ask for are fuzzy, such as 'tell me when "
        "these rows look wrong'. Then a cheap model check belongs between the "
        "rule and the run, with a budget of its own.",
        proof=[
            "src/agent_core/automations.py",
            "src/agent_core/automation_log.py",
            "src/agent_core/automation_runs.py",
            "tests/test_automations.py",
            "verification/claims.py",
        ],
        workbench="Automations",
    ),
]

LEDGERS: dict[str, Ledger] = {
    ALL_BETS: Ledger(bets=BETS),
    **{bet.title: Ledger(bets=[bet]) for bet in BETS},
}
