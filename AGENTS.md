# AGENTS.md

Fieldwork is a console that a person and an agent operate through the same MCP tools.
Its built-in pages explain the project itself. The code is split so that the subject
can be replaced and the console kept. Read this file first, then
[docs/adapting.md](docs/adapting.md) before changing what the console shows.

## Rules

- Treat `pyproject.toml` (and `agent-web/package.json`), `Makefile`, and `.vscode/` as the
  source of truth for config, boundaries, and editor parity.
- Exercise the requested behavior with a focused example or regression test.
- Prefer public APIs. Isolate dependency workarounds in `_shims/` with
  `SHIM(package): reason` and `Remove when: package >= X.Y` comments.
- Run `make check` during development and `make gate-full` before delivery.
  Report what the example demonstrated and any relevant coverage gaps.
- Use Conventional Commits. Run `make check-commits` once a base branch
  exists. Activate local hooks with `make hooks`.

## Web development

- Before editing the web UI, CSS, or browser behavior, follow
  [.agents/skills/modern-web-guidance/SKILL.md](.agents/skills/modern-web-guidance/SKILL.md).
  Search for the applicable patterns, retrieve the guides, and verify the result.
- Use [.agents/skills/chrome-extensions/SKILL.md](.agents/skills/chrome-extensions/SKILL.md)
  for Chrome extension work only.
- Both skills come from [GoogleChrome/modern-web-guidance](https://github.com/GoogleChrome/modern-web-guidance/tree/583b65a74d801452949eee62242c1e432b804b1e/skills).
  Keep the project-local Claude links pointing at the same files.

## Where things are

The subject lives in one Python package. Everything else is the console.

| Path | Holds | Touch it when |
| --- | --- | --- |
| `src/agent_core/domain/` | The subject: the collection, named datasets, built-in pages, subject tools, subject prompt, suggested requests | You change what the console is about |
| `src/agent_core/definitions.py` | `Block`, `Page`, `Group`: the saved and exported page format | You add a block type |
| `src/agent_core/workspace.py` | The one state document, the revision check, the activity log, `Store` | Rarely |
| `src/agent_core/surface.py` | Page to A2UI surface, and `Snapshot`, the one response shape | A block needs new data, or the snapshot gains a field |
| `src/agent_core/console.py` | `Console.read()` and `Console.change()`, which every tool returns | Rarely |
| `src/agent_core/tools.py` | The MCP server and the core tools: read, navigate, author | You add an action that suits any subject |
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
| `agent-web/src/lib/` | Framework-free client code: the MCP client and Zod mirror of `Snapshot` (`console.ts`), routes, notes, the wire log | The snapshot or a tool changes |
| `agent-web/src/*.tsx`, `use*.ts` | The shell: navigation, edit mode, agent drawer, conversations, wire log | You change console behaviour, not content |
| `agent-web/src/styles/` | `base.css` tokens and shell, `catalog.css` blocks, one file per feature | With the component it styles |
| `tests/`, `agent-web/src/*.test.tsx` | Behaviour tests. `test_domain.py` checks every path the content cites | With every change |

## Contracts that must stay true

- **Every effect is an MCP tool.** The browser and the agent call the same tools. Do not
  add REST endpoints for app behaviour. `api.py` only mounts transports.
- **A tool that changes state takes `revision` and returns `console.change(revision, apply)`.**
  `apply` mutates the `Workspace` and returns a one-line description, which becomes the
  activity entry. Raise `ValueError` with a message a person can act on.
- **Every tool carries exactly one level tag:** `OBSERVE` (reads), `OPERATE` (changes what
  exists, as a control on a page would) or `COMPOSE` (creates or removes views and
  workbenches). `AGENT_CORE_LEVEL` (0 to 3) decides which tags the agent gets. The person
  always has every tool. `tests/test_levels.py` fails on an untagged tool, and on a tool
  missing from the **Tools by Level** table or the ladder in `domain/ladder.py`.
- **Every tool the page calls returns a `Snapshot`.** The client replaces its view with it.
  A field added to `Snapshot` must be added to `viewSchema` in `agent-web/src/lib/console.ts`
  (the wire is camelCase).
- **A block type is named in three places:** `Block.component` in `definitions.py`, the
  `component` enum in `lib/console.ts`, and a renderer in `catalog/index.ts`. TypeScript
  fails until the second and third agree. `agent-web/src/Surface.test.tsx` renders real
  server output through the React catalog.
- **Pages are data.** A workbench is JSON that names catalog components and datasets. It
  never carries markup, URLs or tool names.
- **Shared state is on the server; window state is in the browser.** If two tabs should
  agree on it, it belongs in `Workspace`.
- **The clock never changes the workspace.** A check or a run writes only to the tables
  in `automation_log.py`, so it cannot move the revision under an open form. Tabs see it
  through `automationsVersion`. An unattended run gets read-only tools at every level,
  and only a person's save switches an automation on (`Workspace.keep_automation`).
- **Content cites real code.** Bets, flows and excerpts name files. `tests/test_domain.py`
  fails when a cited path or excerpt anchor disappears, so update the content with the code.
- Enforced by the gate: only `api.py` imports FastAPI, `agent-web/src/lib` imports no
  React, and source files stay under 650 lines.

## Running it

`make sync`, then `make api` and `make web` in two terminals. The UI is on port 8888 and
proxies `/mcp/` and `/ag-ui` to the API on loopback port 18888. Set `AGENT_CORE_MODEL=`
to run without a model; every control still works. Set `AGENT_CORE_LEVEL` to 0, 1, 2 or
3 to limit the agent: off, read only, existing controls, or everything (the default). To run a second copy beside the
first, set `AGENT_CORE_DATABASE` and an API `--port`, and start Vite with
`AGENT_API_PORT` set to match. Each API process checks automations every two seconds;
set `AGENT_CORE_AUTOMATIONS=false` to stop one.
