# Pointing the console at another system

This project is a console for a person and an agent, plus a subject for it to be about.
The shipped subject is the project's own technology stack. This guide replaces that
subject with yours and keeps the console.

Read [AGENTS.md](../AGENTS.md) for the file map and the contracts. Each recipe below names
the files to change and the test that proves the change.

For a hands-on adapter exercise, start with [the procurement workshop](procurement.md).
It includes a separately running service, a starter, six acceptance checks and a reference solution.

## Start with one real task

Run `make demo` and `make web` in separate terminals. Open **Try the incident lab**.
The exercise uses real tool calls and fictional data. Its local assistant is a
deterministic Pydantic AI model. Choose **Understand it** to see the tour.

| What to change | Where the example does it |
| --- | --- |
| Give each record a stable key and version | `domain/incidents.py` owns the four incidents, notes and typed filters. A saved `Block.query` holds the filter and sort order. |
| Show multiple actions on a table | `lib/operations.ts` groups every bound form by dataset. `catalog/Records.tsx` shows the first and puts the others under **More actions**. |
| Bind “this” to a row | `RecordRef.describe` checks the dataset and key against the current page. The lab sends an incident ID and filters, then resolves them in `TurnContext`. |
| Restrict the assistant | `levels.agent_view` applies the level and task. `api.turn_scope` selects the lab from the server's page. `agent.guidance` assembles the matching instructions. |
| Add evidence and decisions | `domain/incident_tools.py` returns typed cards. Match calls and results in `conversations.project_messages` and `lib/conversation.ts`. Render them in `IncidentCard.tsx`. |
| Recover after a lost reply | `Desk.decide` commits the record and operation ID together. `useWorkspace.ts` reads back that ID. The lab can undo an unchanged assignment or status. |
| Change the local exercise | `domain/demo.py` decides when to ask, look up or propose. `tests/test_incidents.py` verifies both the calls and the persisted outcome. |

Use the smallest pattern that fits. A new report and bound tools give you a table
with actions and a selectable row. For a richer experience, follow
`catalog/Incidents.tsx`, `lib/incidents.ts` and `LabContext.ts` for the details
panel, typed cards and context above the composer. Change the lesson in
`domain/pages/start.py` along with the exercise. Run `make reset-demo` between trials.

The sample stores one shared workspace. A tab ID selects navigation and a fictional role. On a real
system check identity, record access and approval inside the operation. Use the
source's record version when saving and an idempotency key at the external system.
A local receipt alone cannot make a remote write atomic. Polls compare the surface
even if the workspace revision is unchanged.

## Register a second or third application

Use **Access review** for a worked example of several roles and a decision involving several systems. Each person has versioned permissions. A permission names a system, its source, what the person can do, any reason for concern and the impact of removal. Each request records the IDs under review. A manager's approval is a separate operation. The Friday clock moves only when an authorized person advances the exercise.

Start with one task and one workbench. For a report-based application you can reuse the catalog, browser, transports and agent loop. [The extension test](../tests/test_applications.py) mounts a third workbench on an existing Records block.

1. Define a group with the helpers in `domain/pages/blocks.py`. Use `Records` with a named dataset for a table. Add a catalog component only for interactions the existing blocks cannot express.
2. Add an `Application` in [domain/scenarios.py](../src/agent_core/domain/scenarios.py). Pass the group, launch label, scope function, tool registration function, local model factory and a tuple of scripted examples. To scope by group title, omit `component`. To follow a block into copied pages, supply its name. The first matching application owns chat on a mixed page. The registry supplies the start section and launch buttons.
3. Keep the typed business model in the domain package. Store its JSON under `ws.applications[app.key]`. [The access tools](../src/agent_core/domain/access_tools.py) validate that data on read and write it back inside `console.change`. Keep shared activity descriptions generic when people see different details.
4. Build a `Scope` with a tool allowlist and instructions. Tag scoped tools with `application` plus exactly one level. Mark human decisions with `person`. Check authority again in the transaction. A role switch or suspension between reading and submitting must still be safe. Check the generated level ladder and tool report through `read_console`.
5. For a custom selection, supply a `Panel` with visible target IDs, labels, default selection, questions, effective permissions and projected data. Set `Panel.dataset` to a Records dataset and use its first-column keys as targets to get selection with no browser edits. A custom renderer reads `ApplicationContext` and validates its own data. The browser sends only the ID, key and role as hints. Check each against the current scope and resolve record values on the server. `private_chat=True` keeps the conversation out of shared history and gives each document and role its own thread.
6. Add `Example` turns with evidence, ordered tool calls and expected committed changes. Run `make evaluate-apps`. Use `make rehearse-access` as a model for testing two live windows.

A callback passed to `console.change` requires the current workspace revision. The [record commands](../src/agent_core/domain/record_commands.py) can accept an older revision because each validates a reviewed record version or a unique request and its allowed transition under the same lock. The [layout commands](../src/agent_core/layout_commands.py) do the same for one workbench: each checks that nobody changed the workbench it names since the caller's revision. Test both an unrelated edit and a conflicting edit when adding a new command.

## What you keep and what you replace

| Keep | Replace | Extend |
| --- | --- | --- |
| The workspace, revisions and activity log | `src/agent_core/domain/stack.py`: your main collection | `agent-web/src/catalog/` when you need a new kind of block |
| The A2UI projection and `Snapshot` | `src/agent_core/domain/datasets.py`, `bets.py`, `flows.py`, `sources.py`: your named data | `agent-web/src/lib/console.ts` when the snapshot gains a field |
| Core tools: read, navigate, author, converse | `src/agent_core/domain/tools.py`: your actions and prompt | |
| The four levels and the agent's view of the tools (`levels.py`) | `src/agent_core/domain/starters.py`: the requests an empty chat suggests | |
| The agent, conversations and providers | `src/agent_core/domain/pages/`: your built-in pages and navigation | |
| The web shell: navigation, edit mode, agent drawer, wire log | The product name in `agent-web/src/lib/product.ts` | |

The web shell reads everything it lists from the snapshot: navigation sections and their
icons, built-in pages, dataset names and filter values. Replacing the Python subject
changes the UI without frontend edits, until you want a block that looks different.

## The model in five sentences

1. A **workbench** is a list of pages. A **page** is a list of **blocks**. A block names
   a catalog component and, for data-bound components, a dataset.
2. The server turns the open page into an A2UI surface and wraps it in a **snapshot**
   with everything else the client needs.
3. Every action is an **MCP tool**. The browser calls it over HTTP and the agent calls it
   in process.
4. A tool that changes the workspace takes the **revision** the caller last saw. The server
   checks the shared revision, or the version of the one workbench or record being changed.
5. Each successful workspace change appends an **activity** entry with its actor, and the agent is
   told about the entries it has not seen at the start of its next turn.

## Four levels, and why to build them in order

The console runs at one of four levels, set with `AGENT_CORE_LEVEL`. Each is usable on
its own, and each forces a piece of engineering the next one depends on. The app sets
them out under **Start Here → Four Levels**.

| Level | Who drives | The agent gets | What it forces you to build |
| --- | --- | --- | --- |
| 0 | A person, with no model | Nothing | A complete product: every capability is a typed, validated, recorded operation |
| 1 | A person, with the agent reading | `OBSERVE` tools | Context over time: the current view as data, an activity log with actors, a cursor per thread |
| 2 | The agent, with a person supervising | plus `OPERATE` tools | Parity: one tool surface, one workspace, a revision on every workspace write, visible actors |
| 3 | The agent | plus `COMPOSE` tools | A closed vocabulary the agent can compose with, and limits on what it does alone |

When you port the console, bring your subject up in the same order. Get level 0 right
with the model off (`AGENT_CORE_MODEL=`), because everything later reuses those tools.
Run at level 1 until the agent can answer "what have I been doing?" from the activity
your tools record. Move to level 2 when the person can see and reverse everything the
agent can do. Level 3 needs no new work for your subject beyond registering its data.

The level is enforced by what the agent can reach: `levels.agent_view` hands it the same
MCP server filtered by its level and task. It is one setting for the whole
deployment. The lab demonstrates approval before saving an incident. Per-person levels belong with the
authorization work listed at the end of this guide.

## Start here

1. Run `make sync`, `make api` and `make web`. Open the app and read **Start Here → Build
   on This**. It shows the same map as this guide, live.
2. Run `make check`. It should pass before you change anything.
3. Work through the recipes in the order below. After each one, run `make check`.

## Recipes

### Add a table

Add a `Report` to `REFERENCE` in `src/agent_core/domain/datasets.py`. The `report()`
helper takes a title, pipe-separated column names, then one pipe-separated string per
row. The first column is the row key and must be unique.

The name now appears in the block gallery, in edit mode's dataset picker, and in
`read_console` for the agent. Nothing else changes.

Proved by `tests/test_domain.py::test_content_references_resolve`, which checks row
widths and unique keys for every table.

### Show data from another system

`SOURCES` in `src/agent_core/domain/sources.py` maps each data-bound component to a
`Mapping` from dataset name to a Pydantic model. The mapping is read each time a page is
built, so a mapping that fetches on `__getitem__` shows live data.

`tests/test_domain.py` contains a complete example, `Fetched`, and a test that runs it
through the projection. Copy that class, give it one loader per dataset name, and put it
in `SOURCES["Records"]`.

Three things to know:

- **Names are fixed at import, contents are not.** The tool schema lists dataset names
  as an enum when the server starts. A new name needs a restart; new rows do not.
- **Open pages are re-read every three seconds per tab.** Cache inside the loader if your
  backend is slow or metered.
- **Loaders run synchronously inside the request.** Keep them fast, or load in the
  background and have the loader return the last good copy.

### Add a row action

A row action is a typed tool with a form binding. The browser builds the dialog from the
tool's JSON Schema, so there is no frontend work.

```python
TICKET = binding("Tickets", "ticket", ticket="Ticket", state="State")


@server.tool(tags={OPERATE}, title="Update ticket", meta={FORM_META: TICKET})
def update_ticket(
    revision: int,
    ticket: Literal["T-1", "T-2"],
    state: Literal["Open", "Closed"],
) -> Snapshot:
    """Change a ticket's state."""
    return console.change(
        revision, lambda ws: edit_row(ws, TICKET, ticket=ticket, state=state)
    )
```

`binding(dataset, key, **columns)` says which table the tool edits, which argument
identifies the row, and which argument fills which column. `Literal` becomes a select,
`int` with `ge` and `le` becomes a bounded number field, and the tool's title becomes the
button label.

`edit_row` writes to a copy of the table kept on the workspace, and that copy is shown
in place of the source from then on. That suits a demo and a table defined in code. Do
not use it on a table that comes from a fetching source, because the copy would hide
later rows from your backend. For those, write to your backend inside the tool and
return `console.change(...)` with an `apply` function that returns the description for
the activity log. The next snapshot reads the source again and shows the new rows.

Put the tool in `register_forms` in `src/agent_core/domain/tools.py`.
Proved by `tests/test_operations.py` and `agent-web/src/catalog/Records.test.tsx`.

### Add an action

Any other action is a tool with the same contract.

```python
@server.tool(tags={OPERATE})
def assign_ticket(revision: int, ticket: str, owner: str) -> Snapshot:
    """Assign a ticket to a person."""

    def apply(ws: Workspace) -> str:
        backend.assign(ticket, owner)
        return f"Assigned {ticket} to {owner}"

    return console.change(revision, apply)
```

The tag says which level hands the tool to the agent: `OBSERVE` for a read, `OPERATE`
for a change to something that exists, `COMPOSE` for creating or removing views. Every
tool needs exactly one. Declare `annotations={"readOnlyHint": True}` for reads.
The **Tools by Level** table and ladder read the registered tools and tags.
Run `make generate-contract` to refresh the browser tool types. The agent sees only tools within its level and application scope.

Declare any other trait on the tool as well. The rest of the console matches the trait
and never a tool name. Add the `BUILDER` tag to a tool that shapes layouts or
conversations, so the agent gets it only while Builder is on. Add `CARD` when the result
is drawn as a card in the chat. Transcripts keep those calls and unattended runs do
without them. A card result that carries a surface, as `render_inline` returns, is drawn
as a preview with no browser change. Pass `meta=in_place()` when the tool edits or retires the open place, such
as a rename or an archive, so the browser replaces its history entry and Back skips it.
The tags are in [levels.py](../src/agent_core/levels.py) and the metadata in
[protocols.py](../src/agent_core/protocols.py).

For a custom renderer, declare an action such as `assign: "assign_ticket"` in
the block's `actions` in `catalog/gallery.ts` and use
`act(GALLERY.Tickets.actions.assign, {...})`. The client adds the revision and
replaces the view with the returned snapshot. For a row form use the binding above.

`apply` runs inside the SQLite write transaction after the revision check. For a
slow external write, check authority and persist the reviewed intent and a stable
operation ID in this transaction. Dispatch after commit. Reconcile uncertain
results by ID before retrying. The [Purchasing exercise](../src/agent_core/domain/procurement_tools.py)
demonstrates the receipt check with a local service. Its synchronous call holds
the workspace lock, so keep slow network work outside that example's transaction.

Add a case to `COMMANDS` in `tests/test_parity.py`. It runs each case once as a direct
call and once through the agent, and the two workspaces must match. The test fails while
a tool that changes the workspace for both callers has no case.

### Add a built-in page

Pages are built with the helpers in `src/agent_core/domain/pages/blocks.py`.

```python
TICKETS = workbench(
    "Tickets",
    page("Open", note("## What needs attention\n\nOne paragraph."), records("Tickets")),
)
```

Pass the workbench to a `section(...)` call in
`src/agent_core/domain/pages/__init__.py`. `SECTIONS` and `BUILT_INS` are derived from
those calls. A section picks its icon by name from the `Icon` literal. `HOME` names the
workbench a new workspace opens on.

Notes accept `##` and `###` headings, `-` lists, `>` callouts, `**bold**`, `` `code` ``
and fenced code. `excerpt(path, start, end)` quotes real code between two anchor lines
and fails the test suite if the anchors disappear.

Proved by `tests/test_domain.py::test_built_ins_open_locked`, which opens every page.

### Compose a page with A2UI primitives

Import [Project planning](../examples/primitives.json) to try a two-column card,
tabs, a dialog and local inputs. To build one from scratch, choose **Add block →
A2UI primitives → Card** in edit mode. Use **Add item** to insert a **Row**,
add two **Text fields** inside it, label them and choose **Save block**.

The same tree works in `render_inline`, `add_component` and `save_group`.
Fieldwork uses the SDK's Basic Catalog renderers under its own `Workbench`
root. The portable format is a Fieldwork convention. A layout takes up to 12
primitive children. Each top-level block allows four levels below it, 32 items
including itself and 4,000 characters in total. For tabs, put one title per line
in `text`. For a choice picker, the first line labels the group and the rest
name its options. The server generates component IDs and data bindings.

Input values survive refreshes of the same mounted layout. They disappear on
reset or when the surface is replaced. The button only resets local inputs.
The SDK renderers hold these values, so the agent is not told them.
The icon shows an information symbol. URL-based media, custom events and
arbitrary data paths are outside this portable format.

### Add a block type

React supplies the block names, schemas and catalog ID to Python.

1. Write the renderer in `agent-web/src/catalog/`, parse `props.data` with Zod, and
   register `{ renderer, data }` in `catalog/index.ts`. Use the same Zod schema for
   `data` or `null` for a block that needs no data. See `catalog/Flow.tsx` for an example.
2. Add its label, description, binding and actions to `catalog/gallery.ts`. TypeScript
   checks the renderer map against the gallery. The editor and Zod use the same keys.
   List in `settings` which of `layer`, `notify` and `text` the block takes. The editor
   offers only those, the agent is told about them, and Python refuses any other. Set
   `setup` when a new block should open its settings straight away.
3. Keep anything the block remembers in the hooks from `catalog/state.ts`. A value a
   person can set goes in `useShared("YourBlock", "name", initial)`, with the name and
   its meaning under `state` in the gallery entry. The agent receives it with the next
   turn. `useBusy` covers a flag around work and `useLoaded` a tool result. Give every
   `input`, `select` and `textarea` a `value` or `checked` from that state.
   `make lint-protocols` fails on `useState`, a ref that holds a value, browser storage
   or an uncontrolled field, and on a declared name that no renderer holds.
4. Run `make export-catalog`. Review and commit the generated `src/agent_core/catalog.json`
   and `agent-web/src/lib/portable.json` alongside the renderer. Restart the API to reload it and rebuild MCP tool schemas.
5. If it uses named data, add its datasets to `SOURCES`. The model you register is
   dumped to JSON and handed to the renderer as `props.data`.
6. Style it in `agent-web/src/styles/catalog.css` with container queries. A block renders
   full width on a page and narrow in a chat card.
7. Add a render assertion to `agent-web/src/Surface.test.tsx` and run `make check-protocols`.
   The check compares the full catalog with the renderer's advertised capabilities
   and tests a new component in a temporary catalog to catch a hard-coded server list.

For portable settings change the Pydantic models in `definitions.py` first.
Run the same export and add positive and negative cases to
[the import tests](../agent-web/src/portable.test.ts). See the
[protocol review guide](protocols.md) for the scope and limits of these checks.

### Change the main collection

The Summary, Layers and StackTable blocks show one filterable, selectable collection.
To show yours, change `TECHNOLOGIES` and `Layer` in `src/agent_core/domain/stack.py`,
then the columns in `agent-web/src/catalog/Stack.tsx`.

The collection is the least generic part of the project. Its vocabulary (`layer`,
`selected`, `filter_stack`, `select_technology`, `StackTable`) appears in the workspace,
the page format, two tools, the preview-card code and the chat context line. Keeping
those names and changing the rows is a small change. Renaming them is mechanical but
wide: search for each name on both sides and update the tests that assert counts in
`tests/test_components.py` and `tests/test_console.py`.

If your subject has no natural main collection, leave these blocks out of your built-in
pages and use Records for everything.

### Change what the agent is told

[Agent guidance](../src/agent_core/agent.py) selects instructions for the
active application or the general tour, then adds `REPLY_GUIDE` to interactive
turns. Application policy belongs with its scope. The tour uses
[domain instructions](../src/agent_core/domain/tools.py), level guidance and the
current page context. [Starters](../src/agent_core/domain/starters.py) carry their
minimum level. Unattended reports have separate instructions and read-only tools.

### Watch a table

An automation needs no code. It is data, saved with `save_automation`: a title, a
prompt, an interval and a condition over one table from `SOURCES["Records"]`.

```json
{
  "title": "Stalled orders",
  "prompt": "Say which orders are stalled and who owns each one.",
  "schedule": {"type": "interval", "every_seconds": 600},
  "condition": {
    "dataset": "Orders",
    "where": [{"column": "State", "op": "equals", "value": "Stalled"}],
    "at_least": 1
  }
}
```

Ask the agent to write one, or call the tool yourself. The first column of the table is
the row key, and a row is reported once each time it starts matching. Put the ones a new
workspace should start with in `src/agent_core/domain/automations.py`; they ship
switched off. Show them on a page with an `Automations` block.

For a specific tool, match its registered name in `MCP Tool Registry.Tools`
or `Tools by Level.Tool`. Use a group or description filter only when the
automation should follow changes to that text. Historical selector values in
`domain/registry_v1.json` are frozen migration data. Add new tools through
FastMCP and leave those values unchanged.

To watch something that is not a table, make it one first (**Show data from another
system**). The condition language is deliberately small, and it is the only place a
schedule can look.

### Use an MCP server you already have

`FastMCP.mount(other_server, namespace="crm")` adds another server's tools to this one,
and `fastmcp.server.create_proxy(url)` wraps a remote server so it can be mounted.
Review the scope before mounting a tool. Register it with exactly one level tag and the appropriate application or person restriction.

They are not page actions as they stand. A page action must take `revision` and return a
`Snapshot`, and a mounted tool does neither, so it would not record activity or refresh
the page. Wrap the ones a person should be able to click in a small tool that follows
the contract in **Add an action**.

## What is missing on purpose

The app shows this list live under **Start Here → Build on This → Before Production**.
The ones to settle before real use:

- **Identity.** There is none. Anyone who reaches the port shares one workspace.
- **Authorization.** The access exercise checks simulated roles in tools. Anyone can
  switch roles. Replace the switch with authenticated identity and enforce scope at the data source.
- **Unsupervised runs that act.** An automation checks a table on an interval and runs
  the agent when rows match, but the run can only read and report. There are no
  unattended edits, no budget per automation beyond six model requests a run, no times
  of day and no outside triggers. Level 3 still means the agent composes, within
  structural limits, while someone is present.
- **Whole-workbench saves.** Records and workbenches have independent versions, but a
  layout save replaces the whole workbench. Add stable page and block ids when two
  people start editing one workbench.
- **Polling.** Tabs announce revision changes locally. Other browsers still poll.
  Add resumable notifications when that latency matters.

## Before you call it done

- `make check` during the work and `make gate-full` at the end.
- Update the tests that assert the shipped subject: `tests/test_domain.py`,
  `tests/test_console.py`, `tests/test_components.py` and the fixtures in
  `agent-web/src/Surface.test.tsx`.
- Replace the pages under **Start Here** with ones about your system. They are the first
  thing a new person and a new agent read.
