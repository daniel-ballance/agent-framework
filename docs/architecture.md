# How the console fits together

A good test of the design is whether a person can start exploring a workspace, ask an agent to add a useful view, close the chat, and keep working with that view tomorrow. The durable artifact is the workbench. Chat is one way to change it.

This page describes the structure. The app argues the choices: each one is a bet under **Start Here → The Bets**, with its costs and the evidence that would reverse it. [AGENTS.md](../AGENTS.md) maps the files and [adapting.md](adapting.md) covers replacing the subject.

## Two halves

| Half | Where | What it knows |
| --- | --- | --- |
| The console | `src/agent_core/*.py`, most of `agent-web/src/` | Workbenches, pages and blocks. Revisions and activity. Surfaces, tools, conversations, the agent. Nothing about any subject. |
| The subject | `src/agent_core/domain/`, `agent-web/src/catalog/` | The technology stack, the bets, the flows, the tables, the built-in pages, and what each block looks like. |

The console reaches the subject at five points: `domain.stack` (the main collection), `domain.sources` (named data), `domain.pages` (built-in workbenches and navigation), `domain.tools` (subject tools and prompt) and `domain.starters` (requests an empty chat suggests). It also borrows one type, `domain.datasets.Report`, as the shape of a table. The web shell reads its navigation, dataset names, filter values and suggested requests from the snapshot, so it follows the Python subject without changes.

## One operation, two callers

The [MCP tools specification](https://modelcontextprotocol.io/specification/latest/server/tools) permits a user interface to invoke tools directly. This project takes that literally.

| Layer | Responsibility here |
| --- | --- |
| [FastMCP](https://gofastmcp.com/) | One registry for every read and every change. The browser connects over Streamable HTTP at `/mcp/`. The agent connects in process. |
| [Pydantic AI](https://pydantic.dev/docs/ai/mcp/client/) | The agent loop, with the local MCP server as a capability and a second capability that supplies per-turn context. Tool schemas come from the same server. |
| [AG-UI](https://pydantic.dev/docs/ai/integrations/ui/ag-ui/) | One chat run at `/ag-ui`: streamed text, tool progress, and a final state snapshot read back through `read_console`. |
| [A2UI](https://a2ui.org/concepts/messages/) | A v1.0 surface for the open page: a flat component list and a bound data model. Data changes reuse the surface so focus and scroll survive. |
| [React renderer](https://a2ui.org/reference/renderers/) | Implements this app's catalog. React also owns the shell, edit mode, panel sizes, focus and the file picker. |

A click on a layer bar calls `filter_stack` with the revision the tab last saw. `Store.transact` opens a SQLite write transaction, refuses a stale revision, applies the change, appends an activity entry with the actor, and commits. The tool returns a `Snapshot`. An agent call runs the same function. The only difference is the actor recorded, which a Pydantic AI capability sets around each agent tool call.

`Snapshot` is the one response shape. Every tool returns it as MCP structured content and every agent run ends with it as AG-UI state. Carrying the A2UI surface inside it is this project's convention. The browser validates it with Zod (`agent-web/src/lib/console.ts`) before anything renders.

The **Wire** strip at the bottom of the app lists these calls as they happen, from both callers.

## Four levels

How much the agent does is a setting, `AGENT_CORE_LEVEL`, and each value is a complete way to run the console (`src/agent_core/levels.py`).

| Level | Name | The agent can | What has to exist first |
| --- | --- | --- | --- |
| 0 | Human driven | Nothing. No model runs. | Every capability as a typed tool a person can call |
| 1 | Human driven, agent assisted | Read: the page, the data, the activity, conversations | The current view as data, an activity log with actors, a cursor per thread |
| 2 | Agent driven, human supervised | Use the controls on existing pages | One tool surface for both callers, a revision on every write, visible actors |
| 3 | Agent driven | Compose previews, blocks and workbenches | A closed catalog, pages as data, structural limits |

Each tool carries one tag, `observe`, `operate` or `compose`. The person's connection always lists every tool. The agent is given `agent_view(server, level)`: a FastMCP server that mounts the real one and disables the tags above the level. A lower level therefore holds whatever the model decides to try, because the tool is absent and not merely discouraged. The agent's instructions also state its level, so at level 1 it tells the person what to click and does not claim to have clicked it.

The snapshot reports the level, and the server sends only the suggested requests that level can honour. The header shows the level and **Start Here → Four Levels** marks it on the ladder.

The dial is one value for a deployment. It does not vary by person, workbench or tool, there is no approval step before a call, and every turn still begins with a person's message or click. Those are the next pieces of work, not properties of the design.

## Pages are data

A workbench is a list of pages and a page is a list of blocks (`src/agent_core/definitions.py`). A block names one of eight components, `Summary`, `Layers`, `StackTable`, `Records`, `Bets`, `Flow`, `Ladder` or `Note`, and for data-bound components a dataset from `domain.sources.SOURCES`. That is the whole saved and exported format. It carries no markup, URLs or tool names, so an imported or agent-written workbench cannot execute anything.

`surface.project` compiles a page into a `createSurface` message. The app registers its own components with the official A2UI React renderer and does not register A2UI's [Basic Catalog](https://a2ui.org/specification/v1.0-basic-catalog-implementation-guide/). A component name the client has not registered does not render.

Built-in workbenches come from code and are locked. Custom ones are stored in the workspace. Both callers author them with `save_group`, `add_component`, `archive_group`, `restore_group` and `delete_group`. A block can follow the page filter or pin its own. Opening a page clears temporary filters and selection; the browser keeps them in each history entry and restores them through one revision-checked `open_page` call.

## Row actions from tool schemas

A live `Records` table carries its dataset name and the workspace revision. The browser reads `tools/list` and looks for tools whose `_meta["agent-core/form"]` names that dataset (`src/agent_core/forms.py`). The binding gives the row key and the column mapping; the tool's title, description and input schema give the form's labels, required fields, choices and numeric bounds. The dialog passes the row key and the revision from when it opened, so an old form cannot overwrite a newer change.

The agent calls the same tools. A lock protects page structure, not rows, so rows on built-in pages stay editable. Chat cards keep the values from when they were rendered; promote a card to a page to get live rows and actions.

## What the agent is told

The workspace keeps the fifty most recent changes, each with a sequence number equal to the revision, an actor (`person` or `agent`), a time and a one-line description.

Each completed turn records where the person was and the sequence it had seen. On the next turn in that thread the server adds two things to the agent's instructions: the current view, and the activity since that thread's previous turn, marked as untrusted data. Full page data is not pushed; the agent calls `read_console` when it needs it. The context chip above the composer shows the person the same view line.

A block set to **Stage** only records activity. A block set to **Wake** can also start a turn, when the tab has opted in, a model is enabled and no turn is running. Wake works from level 1: the agent reacts by explaining, and can act only as far as its level allows.

## Conversations

Which page is open is shared; which thread the drawer shows belongs to the tab. The workspace stores the current **Ongoing** topic id. **New topic** rotates it, which resets the model's context and keeps earlier topics readable. **Branch off** forks a thread into a named conversation with its preview settings, turn locations and activity cursor, and leaves a marker in the source.

The browser sends only the new user message. The [AG-UI adapter](https://pydantic.dev/docs/ai/integrations/ui/overview/#saving-to-a-conversation-store) loads and saves the authoritative history with `SqliteConversationStore`, and [Step Persistence](https://pydantic.dev/docs/ai/harness/step-persistence/) records step snapshots and a tool-effect ledger. The transcript and the directory are MCP reads. If a run is interrupted, the tab keeps the pending prompt and offers retry or edit; nothing is replayed automatically.

`render_inline` returns a validated block and its surface. The chat shows it as a card only when the tool call id matches. Card controls call `update_preview`, which stores the filter and selection on the conversation and never wakes the agent. Promotion copies the block definition by value through `add_component`, which rejects stale revisions, exact duplicates, full pages and locked destinations.

## State ownership

| State | Lives in | Why |
| --- | --- | --- |
| Open page, filters, selection, workbenches, table edits, activity, Ongoing topic | The SQLite workspace document | Two tabs and the agent must agree |
| Conversation history, titles, branches, preview settings | SQLite, through the conversation store | The server owns the transcript |
| Which thread is shown, unsent text, pending prompt, wake consent | `sessionStorage` | It is about this tab |
| Drawer open state and width | `localStorage` | It is about this browser |
| Per-visit filter and selection | `history.state` | Back and Forward should restore it; a shared link should not carry it |

## What to build next

1. **Prove one investigation end to end.** Add a typed query definition, a results snapshot with freshness, and a drill-down from selected rows. Make “save query” and “save these results” explicit operations. Start with local fixtures.
2. **Separate navigation from durable edits.** A single revision prevents lost updates, but changing a filter can invalidate an unrelated change. Use per-workbench revisions, stable page and component ids, and explicit permissions for locked regions and editable copies. Add server-side change history before expanding agent autonomy.
3. **Make collaboration observable.** Record actor, source component, operation id, causation id and revision. Give each agent run a cursor over unconsumed activity, deduplicate wakes and coalesce rapid changes. Replace polling with resumable change notifications. The current activity list is context, not an audit log.
4. **Authorize effects at the tool boundary.** Keep one vocabulary of actions for people and agents. Apply the caller's identity and delegated scope on each call, with previews, approval and idempotency for consequential operations. Rendered controls, tool descriptions, imported text and client state convey no authority.
5. **Keep the protocol contract testable.** Extend the Python-to-React rendering test as the catalog grows. Run the same outcome cases with direct tools, scripted models, and separately authorized live providers. A scripted model verifies orchestration but cannot establish whether a real model chooses the right action.
