# How the console fits together

A good test of the design is whether a person can start exploring a workspace, ask an agent to add a useful view, close the chat, and keep working with that view tomorrow. The durable artifact is the workbench. Chat is one way to change it.

This page describes the structure. The app argues the choices: each one is a bet under **Start Here → The Bets**, with its costs and the evidence that would reverse it. [AGENTS.md](../AGENTS.md) maps the files and [adapting.md](adapting.md) covers replacing the subject.

## Two halves

| Half | Where | What it knows |
| --- | --- | --- |
| The console | `src/agent_core/*.py`, most of `agent-web/src/` | Workbenches, pages and blocks. Revisions and activity. Surfaces, tools, conversations, the agent. Nothing about any subject. |
| The subject | `src/agent_core/domain/`, `agent-web/src/catalog/` | The technology stack, the bets, the flows, the tables, the built-in pages, and what each block looks like. |

The tour reaches the subject through `domain.stack` (the main collection), `domain.sources` (named data), `domain.pages` (built-in workbenches and navigation), `domain.tools` (subject tools and prompt), `domain.starters` (requests an empty chat suggests) and `domain.automations` (the automations a new workspace starts with). It uses `domain.datasets.Report` for tables and the incident lab extends the catalog, turn context and workspace with a typed record example. The web shell reads its navigation, dataset names, filter values and suggested requests from the snapshot, so it follows the Python subject without changes.

## One operation, two callers

The [MCP tools specification](https://modelcontextprotocol.io/specification/latest/server/tools) permits a user interface to invoke tools directly. This project takes that literally.

| Layer | Responsibility here |
| --- | --- |
| [FastMCP](https://gofastmcp.com/) | One registry for every read and every change. The browser connects over Streamable HTTP at `/mcp/`. The agent connects in process. |
| [Pydantic AI](https://pydantic.dev/docs/ai/mcp/client/) | The agent loop, with the local MCP server as a capability and a second capability that supplies per-turn context. Tool schemas come from the same server. |
| [AG-UI](https://pydantic.dev/docs/ai/integrations/ui/ag-ui/) | One chat run at `/ag-ui`: streamed text, tool progress, and a final state snapshot read back through `read_console`. |
| [A2UI](https://a2ui.org/concepts/messages/) | A v1.0 surface for the open page: a flat component list and a bound data model. React updates a mounted layout in place to retain focus and scroll. |
| [React renderer](https://a2ui.org/reference/renderers/) | Implements this app's catalog. React also owns the shell, edit mode, panel sizes, focus and the file picker. |

A click on a layer bar calls `filter_stack` with the revision the tab last saw. `Store.transact` opens a SQLite write transaction, refuses a stale revision, applies the change, appends an activity entry with the actor, and commits. The tool returns a `Snapshot`. An agent call runs the same function. The only difference is the actor recorded, which a Pydantic AI capability sets around each agent tool call.

Workspace tools return `Snapshot` as MCP structured content and a successful chat run can send it as AG-UI state. Read tools can also return typed evidence and proposal cards. Carrying the A2UI surface inside it is this project's convention. The browser validates it with Zod (`agent-web/src/lib/console.ts`) before anything renders.

In **Build it**, the **Wire** strip at the bottom of the app lists these calls as they happen, from both callers.

## Four levels

How much the agent does is a setting, `AGENT_CORE_LEVEL`, and each value is a complete way to run the console (`src/agent_core/levels.py`).

| Level | Name | The agent can | What has to exist first |
| --- | --- | --- | --- |
| 0 | Human driven | Nothing. No model runs. | Every capability as a typed tool a person can call |
| 1 | Human driven, agent assisted | Read the page, data, activity and conversations and show previews | The current view as data, an activity log with actors, a cursor per thread |
| 2 | Agent driven, human supervised | Use the controls on existing pages | One tool surface for both callers, a revision on every workspace write, visible actors |
| 3 | Agent driven | Compose blocks and workbenches in Build it | A closed catalog, pages as data, structural limits |

Every tool has one level tag. The agent view starts from an allowlist of permitted tags. Untagged tools and person-only tools stay hidden. Build it exposes the permission level and, at level 3, layout tools. The ordinary tour hides layout and conversation management tools. The incident lab offers only search and inspection, plus proposals at levels 2 and 3. The person's connection has every tool.

## Three ways to explore an application

Each example registers its task, description, lesson, permission scope and tools in [the application registry](../src/agent_core/domain/scenarios.py). Use it shows the task launcher. Understand it adds the original tour, lessons and isolated conversation replays. Build it adds the editor, wire log and an inspector that reads the actual filtered MCP schemas. The effective permissions still come from the server.

The [procurement example](procurement.md) adds a second process. Its reader pages through contracts, a worker records review findings outside the workspace document, and a person can submit a versioned batch through MCP. Each tab keeps a separate search. Drafts and confirmed receipts are shared.

## The incident exercise

A selection sends an ID and query with the next turn. The server reads the selected record and related notes. Search, detail and proposal cards are validated tool results. The public transcript retains their call IDs. Each decision records an operation ID, target, before and after, record version, time and revision. A duplicate decision cannot run again. An intervening record change makes an old proposal or undo stale. Reset restores the seed values and advances the record versions. Incident edits require the person's decision at every level. Ordinary tour controls can still act immediately.

Whether anyone is watching is a separate question from the level. A turn in the chat begins with a person's message or click. An automation begins without one, and for that reason it gets less than the level allows. See **Automations** below.

## Pages are data

A workbench is a list of pages and a page is a list of blocks (`src/agent_core/definitions.py`). A block names a registered catalog component and for data-bound components a dataset from `domain.sources.SOURCES`. That is the whole saved and exported format. It carries no markup, URLs or tool names, so an imported or agent-written workbench cannot execute anything.

### How Python learns what React can render

A2UI 1.0 supports [custom catalogs](https://a2ui.org/concepts/components/) and allows a paired client and server to [agree on a catalog in advance](https://a2ui.org/reference/messages/). Fieldwork does this at build time. The API can validate stored workbenches and expose tool schemas before anyone opens a browser. Deploy the renderer and Python package together.

`make export-catalog` loads the [registered React catalog](../agent-web/src/Surface.tsx) and writes the SDK's `Catalog.toJson()` document into the Python package. [The loader](../src/agent_core/catalog.py) uses the A2UI SDK to read the catalog ID, the root layout and its allowed children. The layout is structural. Only its children are valid `Block.component` values. Python still supplies the data and enforces dataset and query constraints.

`surface.project` compiles a page into a `createSurface` message. The [protocol tests](../tests/test_a2ui.py) validate serialized pages and previews against the SDK's [A2UI 1.0 schemas](https://a2ui.org/specification/v1.0/schemas/) and strict message processor, resolve their data bindings and check the MCP input schemas. [The renderer test](../agent-web/src/a2ui.test.ts) checks the full export and sends Python a temporary catalog with one extra block. Each snapshot gets a fresh surface ID. When the local layout key and component definitions match, React updates the mounted surface's data model in place.

The [MCP middleware](../src/agent_core/protocols.py) checks the renderer capabilities on each stateless call. When the client advertises the packaged catalog, successful surface results also carry a self-contained message in `_meta["org.a2ui/ui"].messages`. Other clients retain text and structured results. The server never installs a client's catalog. [Transport tests](../tests/test_protocols.py) cover both negotiation and fallback.

The export also writes the Pydantic `Group` schema to the browser for file validation and editor limits. [Protocol checks and review guidance](protocols.md) explain which contracts come from the SDKs and which apply locally.

Built-in workbenches come from code and are locked. Custom ones are stored in the workspace. Both callers author them with `save_group`, `add_component`, `archive_group`, `restore_group` and `delete_group`. Each is refused only if the workbench it names changed after the caller's revision (`src/agent_core/layout_commands.py`). Adding to "the open page" without naming it still needs the latest revision. A block can follow the page filter or pin its own. Opening a page clears temporary filters and selection; the browser keeps them in each history entry and restores them through one revision-checked `open_page` call.

The MCP Tool Registry now has one row per registered tool. It keeps the column names used by saved automation conditions. `Tools` holds a single tool name, `Group` combines the audience and level tag, and `Contract` contains the tool description. On load, Fieldwork translates previous group names, tool lists and contract text into tool names. The same migration handles the old descriptions in **Tools by Level**. Only registered tools can match. A saved threshold of two groups still requires two distinct groups, and previously reported groups count as handled. The next workspace change persists the translated filters. Reading the page or checking the clock leaves the workspace revision unchanged.

## Row actions from tool schemas

A live `Records` table carries its dataset name and the workspace revision. The browser reads `tools/list` and looks for tools whose `_meta["agent-core/form"]` names that dataset (`src/agent_core/forms.py`). The binding gives the row key and the column mapping; the tool's title, description and input schema give the form's labels, required fields, choices and numeric bounds. The dialog passes the row key and the revision from when it opened, so an old form cannot overwrite a newer change.

Built-in pages lock the layout while keeping rows editable. Chat cards keep the values from when they were rendered; promote a card to a page to get live rows and actions.

## What the agent is told

The workspace keeps the fifty most recent changes, each with a sequence number equal to the revision, an actor (`person` or `agent`), a time and a one-line description.

Each completed turn records where the person was and the sequence it had seen. On the next turn in that thread the server adds two things to the agent's instructions: the current view, and the activity since that thread's previous turn, marked as untrusted data. Full page data is not pushed; the agent calls `read_console` when it needs it. The context above the composer shows the person the same view line.

A block may also hold values that no tool has saved, such as a half-written form or a
ticked row. Renderers keep these in `useShared` (`agent-web/src/catalog/state.ts`) under a
name the gallery declares with its meaning. Each turn carries the non-empty values, the
block and its position, and the server passes them to the agent as untrusted data after
checking each name against the catalog. A value over 1,000 characters is reported by its
size. `make lint-protocols` fails when a renderer keeps state any other way.

A block set to **Stage** only records activity. A block set to **Wake** can also start a turn, when the tab has opted in, a model is enabled and no turn is running. Wake works from level 1: it uses a dedicated read-only agent. The transcript labels this turn as an automatic explanation.

## Automations

An automation is a schedule, a condition and a prompt (`src/agent_core/automations.py`). The schedule is an interval. The condition names a table, up to six tests of a cell, and how many rows must pass. Both are data, checked by Python. No model runs to decide whether there is anything to do.

Definitions live in the workspace document, so saving, switching and deleting one are revision-checked changes with an activity entry, made through `save_automation`, `delete_automation` and `run_automation_now`. Everything the clock produces lives beside it in three tables of the same SQLite file (`src/agent_core/automation_log.py`): when each automation was last checked, which rows it has already reported, and the run history. A check therefore never moves the workspace revision, and a form a person has open is not made stale by the clock. The snapshot carries `automationsVersion`, which moves when a check or a run changes what the block shows, so a tab redraws an `Automations` block at an unchanged revision.

One worker runs in the API process (`src/agent_core/automation_runs.py`, started in `api.py`). Every two seconds it claims at most one due automation inside a write transaction, so two processes on one database cannot both run it. A row fires an automation once when it starts matching, and again only if it stops matching and comes back. Each save stamps the automation with its revision, so an edit, or off and straight back on, starts it over. Three failed runs in a row stop the schedule until a person runs it by hand or edits it. A claim that is never finished, because the process died, expires and is recorded as interrupted.

A run is a headless agent turn in a new conversation named `Automation · <title>`. The agent is built with the read-only tools at every level, six model requests and ninety seconds. It reports; it does not edit. Its conversation appears in the directory and opens from the block.

The agent can write an automation at level 3 and cannot switch one on. Its save is stored switched off and marked as waiting, and the block shows **Allow and switch on** to a person. The chat can review and enable the schedule too. Approval is enforced where the workspace is changed (`Workspace.keep_automation`), not in the prompt.

## Conversations

Each document has its own navigation and thread selection. Both transports carry the same tab ID. The workspace stores the current **Ongoing** topic id. **New topic** rotates it, which resets the model's context and keeps earlier topics readable. **Branch off** forks a thread into a named conversation with its preview settings, turn locations and activity cursor, and leaves a marker in the source.

The browser sends only the new user message. The [AG-UI adapter](https://pydantic.dev/docs/ai/integrations/ui/overview/#saving-to-a-conversation-store) loads and saves the authoritative history with `SqliteConversationStore`, and [Step Persistence](https://pydantic.dev/docs/ai/harness/step-persistence/) records step snapshots and a tool-effect ledger. The transcript and the directory are MCP reads. If a run is interrupted, the tab keeps the pending prompt and offers retry or edit; nothing is replayed automatically.

`render_inline` returns a validated block and its surface. The chat shows it as a card only when the tool call id matches. Card controls call `update_preview`, which stores the filter and selection on the conversation and never wakes the agent. Promotion copies the block definition by value through `add_component`, which rejects stale revisions, exact duplicates, full pages and locked destinations.

## State ownership

| State | Lives in | Why |
| --- | --- | --- |
| Page, stack filters and selection | SQLite visits keyed by browser document | Agent calls use the initiating tab |
| Incident filter and selection | React state | Local context for a turn |
| Drafts, choices and open dialogs inside a block | `useShared` in the renderer, sent with each turn | The agent should know what the person sees before it is saved |
| Workbenches, records, decisions, automation definitions, activity, Ongoing topic | The SQLite workspace document | Two tabs and the agent must agree |
| When each automation was checked, the rows it has reported, its runs | SQLite, beside the workspace document | The clock must not move the revision |
| Conversation history, titles, branches, preview settings | SQLite, through the conversation store | The server owns the transcript |
| Which thread is shown, unsent text, pending prompt, wake consent | `sessionStorage` | It is about this tab |
| Drawer open state and width | `localStorage` | It is about this browser |
| Per-visit filter and selection | `history.state` | Back and Forward should restore it; a shared link should not carry it |

## What to build next

1. **Test the incident exercise with new users.** Ask people to predict when an assignment takes effect and what a saved filter will show after a change.
2. **Separate navigation from durable edits.** Layout edits check a per-workbench revision, so a filter does not refuse a rename. A filter can still refuse another filter or an automation save, and two edits to one workbench cannot merge. Use stable page and component ids, and explicit permissions for locked regions and editable copies. Add server-side change history before expanding agent autonomy.
3. **Make collaboration observable.** Record actor, source component, operation id, causation id and revision. Give each agent run a cursor over unconsumed activity, deduplicate wakes and coalesce rapid changes. Replace polling with resumable change notifications. The current activity list is context, not an audit log.
4. **Authorize effects at the tool boundary.** Keep one vocabulary of actions for people and agents. Apply the caller's identity and delegated scope on each call, with previews, approval and idempotency for consequential operations. Rendered controls, tool descriptions, imported text and client state convey no authority.
5. **Keep the protocol contract testable.** Extend the Python-to-React rendering test as the catalog grows. Run the same outcome cases with direct tools, scripted models, and separately authorized live providers. A scripted model verifies orchestration but cannot establish whether a real model chooses the right action.
