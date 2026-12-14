# Pointing the console at another system

This project is a console for a person and an agent, plus a subject for it to be about.
The shipped subject is the project's own technology stack. This guide replaces that
subject with yours and keeps the console.

Read [AGENTS.md](../AGENTS.md) for the file map and the contracts. Each recipe below names
the files to change and the test that proves the change.

## Start with one real task

Run `make demo` and `make web` in separate terminals. Open **Try the incident lab**.
The exercise uses real tool calls and fictional data. Its local assistant is a
deterministic Pydantic AI model. The tour stays on the home page.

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

The sample stores one shared workspace. A tab ID selects navigation only. On a real
system check identity, record access and approval inside the operation. Use the
source's record version when saving and an idempotency key at the external system.
A local receipt alone cannot make a remote write atomic. Polls compare the surface
even if the workspace revision is unchanged.

## What you keep and what you replace

| Keep | Replace | Extend |
| --- | --- | --- |
| The workspace, revisions and activity log | `src/agent_core/domain/stack.py`: your main collection | `definitions.py` and `agent-web/src/catalog/` when you need a new kind of block |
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
4. A tool that changes anything takes the **revision** the caller last saw. The server
   refuses a stale one, so nobody overwrites a change they have not seen.
5. Each successful change appends an **activity** entry with its actor, and the agent is
   told about the entries it has not seen at the start of its next turn.

## Four levels, and why to build them in order

The console runs at one of four levels, set with `AGENT_CORE_LEVEL`. Each is usable on
its own, and each forces a piece of engineering the next one depends on. The app sets
them out under **Start Here → Four Levels**.

| Level | Who drives | The agent gets | What it forces you to build |
| --- | --- | --- | --- |
| 0 | A person, with no model | Nothing | A complete product: every capability is a typed, validated, recorded operation |
| 1 | A person, with the agent reading | `OBSERVE` tools | Context over time: the current view as data, an activity log with actors, a cursor per thread |
| 2 | The agent, with a person supervising | plus `OPERATE` tools | Parity: one tool surface, one workspace, a revision on every write, visible actors |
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
tool needs exactly one, and `tests/test_levels.py` fails without it. Add the tool to the
**Tools by Level** table in `domain/datasets.py` and to the matching rung in
`domain/ladder.py`, which the same test compares against the server.

The agent can call it as soon as it is registered. To let a person call it, call
`act("assign_ticket", {...})` from a renderer in `agent-web/src/catalog/`. `act` adds the
revision and replaces the view with the returned snapshot.

`apply` runs after the revision check and inside the SQLite write transaction. That is
the right place for a quick backend write, because a stale caller is refused before
anything happens. It is the wrong place for a slow one, because other writers wait. For
slow work, call your backend first and pass `console.change` an `apply` that only
returns the description, accepting that a stale caller's write has already happened.

Add a case to `tests/test_parity.py`. It runs each case once as a direct call and once
through the agent, and the two workspaces must match.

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

### Add a block type

This is the one change that touches both sides.

1. Add the name to `Block.component` in `src/agent_core/definitions.py`.
2. If it is data-bound, add its datasets to `SOURCES`. The model you register is dumped
   to JSON and handed to the renderer as `props.data`.
3. Add the name to the `component` enum in `agent-web/src/lib/console.ts`. TypeScript now
   reports the two places that need it.
4. Write the renderer in `agent-web/src/catalog/`, parse `props.data` with Zod, and add
   it to `renderers` in `catalog/index.ts`. `catalog/Flow.tsx` is the shortest example.
5. Describe it in `catalog/gallery.ts` so it appears in the block gallery.
6. Style it in `agent-web/src/styles/catalog.css` with container queries. A block renders
   full width on a page and narrow in a chat card.
7. Add a render assertion to `agent-web/src/Surface.test.tsx`.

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

The prompt has two halves. `INSTRUCTIONS` in `src/agent_core/agent.py` describes how the
console works and should not need changing. `INSTRUCTIONS` in
`src/agent_core/domain/tools.py` describes your subject: what it is, which blocks suit
which questions, and when to use your tools.

The suggested requests in an empty chat are `STARTERS` in
`src/agent_core/domain/starters.py`. Each names the lowest level that can honour it, and
the snapshot carries the ones that fit, so the console never suggests something the
agent has no tool for. A third part of the prompt, `BRIEFS` in `levels.py`, tells the
agent which level it is running at.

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

To watch something that is not a table, make it one first (**Show data from another
system**). The condition language is deliberately small, and it is the only place a
schedule can look.

### Use an MCP server you already have

`FastMCP.mount(other_server, namespace="crm")` adds another server's tools to this one,
and `fastmcp.server.create_proxy(url)` wraps a remote server so it can be mounted.
Mounted tools need an allowed level tag before an agent can see them. Leave a tool untagged until you have reviewed its scope.

They are not page actions as they stand. A page action must take `revision` and return a
`Snapshot`, and a mounted tool does neither, so it would not record activity or refresh
the page. Wrap the ones a person should be able to click in a small tool that follows
the contract in **Add an action**.

## What is missing on purpose

The app shows this list live under **Start Here → Build on This → Before Production**.
The ones to settle before real use:

- **Identity.** There is none. Anyone who reaches the port shares one workspace.
- **Authorization.** Tools trust the caller. Every effect already passes through a tool,
  so that is where checks go. Hiding a button protects nothing.
- **Unsupervised runs that act.** An automation checks a table on an interval and runs
  the agent when rows match, but the run can only read and report. There are no
  unattended edits, no budget per automation beyond six model requests a run, no times
  of day and no outside triggers. Level 3 still means the agent composes, within
  structural limits, while someone is present.
- **One global revision.** Any change invalidates every in-flight change. Move to a
  revision per workbench before many people share a workspace.
- **Polling.** Tabs poll every three to five seconds. Replace it with change
  notifications when that latency matters.

## Before you call it done

- `make check` during the work and `make gate-full` at the end.
- Update the tests that assert the shipped subject: `tests/test_domain.py`,
  `tests/test_console.py`, `tests/test_components.py` and the fixtures in
  `agent-web/src/Surface.test.tsx`.
- Replace the pages under **Start Here** with ones about your system. They are the first
  thing a new person and a new agent read.
