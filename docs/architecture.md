# The console as a shared workspace

A good test of the design is whether a person can start investigating devices, ask an agent to add a useful view, close chat, and keep working with that view tomorrow. The durable artifact is the workbench definition. Chat is one way to change it.

## What to borrow from Tanium

[Tanium Console](https://help.tanium.com/bundle/ug_console_cloud/page/console/console_getting_started.html) gives operators stable places to return to. [Interact](https://help.tanium.com/bundle/ug_console_cloud/page/console/interact_results.html) distinguishes a question, its results, filters on those results and a drill-down into a subset. [Tanium Ask](https://help.tanium.com/bundle/ug_interact_cloud/page/interact/questions.html) can assist alongside manual question entry. Those distinctions are useful even with a different data source.

Keep the console shell predictable. A question should have a reviewable definition and a result timestamp. On a request like “save these Linux machines,” distinguish saving a live query from freezing a set of identifiers. A block can follow the page filter or save its own starting platform. Temporary filter overrides and selection survive refresh and reset on navigation. Editing a definition clears temporary component overrides.

## One operation, two callers

The [MCP tools specification](https://modelcontextprotocol.io/specification/latest/server/tools) permits a user interface to invoke tools directly. This lets the manual path work with the provider completely absent.

| Layer | Responsibility in this project |
| --- | --- |
| [FastMCP](https://gofastmcp.com/) | One registry for reads, navigation, saving, filtering and selection. The browser connects over Streamable HTTP. The agent connects in process. |
| [Pydantic AI](https://pydantic.dev/docs/ai/mcp/client/) | A reusable agent with the local MCP capability and per-run dependencies. Tool schemas come from the same server. |
| [AG-UI](https://pydantic.dev/docs/ai/integrations/ui/ag-ui/) | A chat run, streamed text and tool progress, and a final state snapshot after rereading the workspace. The client's revision is advisory. |
| [A2UI](https://a2ui.org/concepts/messages/) | A v1.0 surface for the active page, a flat component tree and a bound inventory model. Data changes use `updateDataModel` on the existing surface to keep keyboard focus. |
| [React renderer](https://a2ui.org/reference/renderers/) | Implements the approved catalog. React owns shell controls, editor drafts, local panel size, focus and the file picker. |

A filter click calls `filter_endpoints` with a revision. The server checks the revision inside a SQLite transaction, updates the selection and activity, then returns a typed snapshot. An agent call uses the same code. AG-UI carries the resulting A2UI surface in a state snapshot. This envelope is a project convention. Manual actions receive that same snapshot as MCP structured content without starting an AG-UI model run.

The application owns page groups, page order, persistence, locking, and the wake policy. These are outside the [A2UI catalog](https://a2ui.org/guides/defining-a-catalog/). Both callers can declare ordered pages containing Summary, Platforms, EndpointTable and Note. The server compiles them into a Column. It accepts no executable UI code, server addresses or arbitrary action names in an imported group. Get the active definition through `read_console` and use `save_group` for a new or explicitly replaced definition. Browser file encoding and draft changes stay local.

## From a conversation to a page

Both chat contexts use one tab-local AG-UI conversation. The `render_inline` MCP tool returns a tagged preview with a validated block and its A2UI surface. The transcript accepts a card only for a matching tool call ID. Other tool results remain available to the model. A preview uses its own renderer and its controls call the same read-only tool. Preview interactions stay local to the conversation and never wake the agent. The next turn includes the latest changes for up to twelve previews in AG-UI state.

Promotion copies the block definition by value. The operator and agent call `add_component` with the current revision. It appends to the active editable page or opens a named destination and appends in one transaction. The server rejects stale revisions, exact duplicates, full pages and locked destinations. Failed operations leave navigation unchanged. A new group or editable copy uses `save_group`. Neither promotion nor export freezes rows or the selected endpoint.

## What to build next

1. **Prove one investigation end to end.** Add a typed query definition, a results snapshot with freshness, and a drill-down from selected rows. Make “save query” and “save these results” explicit operations. Start with local synthetic fixtures.
2. **Separate navigation from durable edits.** A single revision prevents lost updates but even changing a filter can invalidate an unrelated draft. Use per-group revisions, stable page and component IDs, and explicit permissions for locked regions, extension slots and editable copies. Add an undoable change history before expanding agent autonomy.
3. **Make collaboration observable.** Record actor, source component, operation ID, causation ID and revision. Give each agent run a cursor over unconsumed user activity, deduplicate wakes and coalesce rapid changes. Replace polling with resumable change notifications. The current short activity list is context, not an audit log.
4. **Authorize effects at the tool boundary.** Keep one vocabulary of actions for people and agents. Apply the caller's identity and delegated scope on each call, with previews, approval and idempotency for consequential operations. Rendered controls, tool descriptions, imported text and client state convey no authority.
5. **Keep the protocol contract testable.** Extend the existing Python-to-React rendering test as the catalog grows. Run the same outcome cases with direct tools, deterministic models, and separately authorized live providers. A scripted model verifies orchestration but cannot establish whether a real model chooses the right action.
