# AGENTS.md

Fieldwork is a console that a person and an agent operate through the same MCP tools.
Its built-in pages explain the project and host disposable practice applications. The code is split so that the subject
can be replaced and the console kept. Read this file first, then
[docs/adapting.md](docs/adapting.md) before changing what the console shows.

## Rules

- Treat `pyproject.toml`, `agent-web/package.json`, `slop-guard.toml` and `Makefile` as
  the source of truth for config and boundaries. Update `.vscode/` when a formatter or
  linter changes.
- Exercise the requested behavior with a focused example or regression test.
- Read [docs/protocols.md](docs/protocols.md) before changing protocol bindings,
  SDK usage, evaluations or instrumentation. Apply its review questions to each change.
  For protocol changes, check serialized messages against the versioned upstream
  schema or SDK. Add a failing example for the rule and include the test in
  `make check-protocols` and the normal test suites. Document local conventions
  separately from protocol requirements.
- Prefer public APIs. Isolate dependency workarounds in `_shims/`. Put
  `SHIM(package): reason` and `Remove when: package >= X.Y` in the module docstring
  or leading JSDoc.
- Run `make check` during development and `make gate-full` before delivery.
  Report what the example demonstrated and any relevant coverage gaps.
- Run `make guard` after structural edits. It fails on findings that are new since
  `origin/main`: long files and functions, deep nesting, copied blocks, `Any`, raw
  `useEffect`, skipped tests, and comments in `src/`, `scripts/`, `verification/` or
  `agent-web/src/`. Put the reason in a name or docstring instead. Fix the code.
  Never raise a limit, disable a rule or add a waiver without asking.
- Use Conventional Commits. Run `make check-commits` once a base branch
  exists. Activate the local hook with `make hooks`.

## Web development

- Before editing the web UI, CSS, or browser behavior, follow
  [.agents/skills/modern-web-guidance/SKILL.md](.agents/skills/modern-web-guidance/SKILL.md).
  Search for the applicable patterns, retrieve the guides, and verify the result.
- Use [.agents/skills/chrome-extensions/SKILL.md](.agents/skills/chrome-extensions/SKILL.md)
  for Chrome extension work only.
- Both skills come from [GoogleChrome/modern-web-guidance](https://github.com/GoogleChrome/modern-web-guidance/tree/583b65a74d801452949eee62242c1e432b804b1e/skills).
  Each `.claude/skills/*/SKILL.md` repeats the vendored name and description and points
  to the vendored file. Update both together.

## Where things are

Start with the Python domain package for content and policy. The practice applications also have React renderers.

| Path | Holds | Touch it when |
| --- | --- | --- |
| `src/agent_core/domain/` | The subject: the collection, named datasets, built-in pages, subject tools, subject prompt, suggested requests | You change what the console is about |
| `src/agent_core/definitions.py` | `Block`, `Page`, `Group`: the saved and exported page format | You change portable settings |
| `src/agent_core/catalog.py` | Loads the React-generated A2UI catalog | You change how a layout declares its children |
| `src/agent_core/workspace.py` | Shared state, tab visits, revisions and the activity log | Storage changes |
| `src/agent_core/domain/record_commands.py` | Decisions that validate a record or request inside the transaction | Concurrent edits |
| `src/agent_core/layout_commands.py` | Workbench edits that check one workbench's revision inside the transaction | A layout tool is added or changed |
| `src/agent_core/export_contract.py` | `make generate-contract` derives browser action names and snapshot keys from registrations | Changing tools or snapshot fields |
| `agent-web/rehearsal/` | [Browser cases and artifacts](docs/verification.md) | Reproducing user-visible failures |
| `src/agent_core/surface.py` | Page to A2UI surface and workspace `Snapshot` | A block needs new data, or the snapshot gains a field |
| `src/agent_core/console.py` | Workspace reads and revision-checked updates | Rarely |
| `src/agent_core/tools.py` | The MCP server and the core tools: read, navigate, author | You add an action that suits any subject |
| `src/agent_core/protocols.py` | FastMCP registry projections and the A2UI MCP extension | You change discovery or capability negotiation |
| `src/agent_core/levels.py` | The four levels of agent involvement, the tag each tool carries, and the agent's view of the server | You change what the agent may do |
| `src/agent_core/forms.py` | Row-edit bindings carried in tool metadata | Rarely |
| `src/agent_core/automations.py` | `Automation`: a schedule, a condition over one table, and a prompt | You change what a schedule can look at |
| `src/agent_core/automation_log.py` | Checks, reported rows and run history, in tables beside the workspace document | Rarely |
| `src/agent_core/automation_runs.py` | The worker and the unattended, read-only agent run | You change what an unattended run may do |
| `src/agent_core/conversations.py` | Threads, topics, branches, preview cards | Rarely |
| `src/agent_core/agent.py` | The Pydantic AI agent, its core prompt and per-turn context | You change what the agent is told about the console |
| `src/agent_core/api.py` | FastAPI: mounts `/mcp` and `/ag-ui`. The only module that imports FastAPI | You add transport, auth or middleware |
| `src/agent_core/providers/` | Model selection and subscription CLI adapters | You add a provider |
| `agent-web/src/catalog/` | One React renderer per block type, the block gallery, their shared context | You add or restyle a block |
| `agent-web/src/catalog/state.ts` | `useShared`, `useBusy` and `useLoaded`: the only place a renderer keeps state | A block needs to remember something |
| `agent-web/lint-state.mjs` | The rules that keep renderer state where the agent is told about it | You approve a package or a shell module for renderers |
| `agent-web/src/lib/` | Framework-free client code: the MCP client and Zod mirror of `Snapshot` (`console.ts`), routes, notes, the wire log | The snapshot or a tool changes |
| `agent-web/src/*.tsx`, `use*.ts` | The shell: navigation, edit mode, agent drawer, conversations, wire log | You change console behaviour, not content |
| `agent-web/src/styles/` | `base.css` tokens and shell, `catalog.css` blocks, one file per feature | With the component it styles |
| `tests/`, `agent-web/src/*.test.tsx` | Behaviour tests. `test_domain.py` checks every path the content cites | With every change |

## Design decisions

- Keep product behaviour in MCP tools. A workspace change uses `console.change`
  and returns a snapshot. An inspection, preview or conversation may have its own
  result. Write activity descriptions that are safe for everyone sharing the workspace.
- Decide what a person can delegate. A level tag describes the capability.
  An application scope narrows it to a task and role. Reserve human decisions
  for the person and recheck authority when committing.
- Keep shared records in the workspace, tab-specific navigation and practice roles
  in server-side visits, and transient UI choices in the browser.
- **A block holds nothing the agent is not told.** In a renderer, keep any value a
  person can set in `useShared` and declare its name and meaning under `state` in
  `catalog/gallery.ts`. It is sent with the next turn. Use `useBusy` for a flag
  around work and `useLoaded` for a tool result. `make lint-protocols` rejects
  `useState`, refs that hold values, browser storage, uncontrolled fields and
  unapproved packages in `catalog/` and in any shell module a renderer imports.
  Python refuses a name the catalog does not declare. Never work around the lint
  with a new shell module. Move the value into `useShared` or into a tool.
- Keep page definitions declarative. Use the catalog for rendering and the
  server for data and tool bindings. Treat model and imported content as untrusted.
- A scheduled report must leave open forms valid. A person's approval belongs
  to the saved definition they reviewed.
- **React owns the A2UI catalog.** Register a renderer and data schema in
  `catalog/index.ts`. Declare actions and capabilities in `catalog/gallery.ts`.
  Use these action names or a discovered form binding in renderers. Python reads
  the exported layout's `allowedChildren` and metadata. Never duplicate a list.
- **Pydantic owns the portable format.** After changing either contract run
  `make export-catalog`. Review and commit both generated files as needed,
  `src/agent_core/catalog.json` and `agent-web/src/lib/portable.json`. Never edit
  them by hand. `make check-protocols` checks both and exercises a React-only addition.

## Running it

`make sync`, then `make api` and `make web` in two terminals. The UI is on port 8888 and
proxies `/mcp/` and `/ag-ui` to the API on loopback port 18888. Set `AGENT_CORE_MODEL=`
to run without a model; every control still works. Set `AGENT_CORE_LEVEL` to 0, 1, 2 or
3 for off, read only, existing controls or composition (the default). Application and role restrictions still apply. To run a second copy beside the
first, set `AGENT_CORE_DATABASE` and an API `--port`, and start Vite with
`AGENT_API_PORT` set to match. Each API process checks automations every two seconds;
set `AGENT_CORE_AUTOMATIONS=false` to stop one.
