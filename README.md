# Agent Framework

Fieldwork is a self-documenting shared workbench experiment. A person and a Pydantic AI agent operate the same workspace through the same MCP tools. Instead of simulating an external product, the four built-in sections include twelve opinionated workbenches that explain the reasoning, trade-offs, and live demos behind every technology used in this repository (including why the UI itself calls MCP, why the agent backend is written in Python with Pydantic AI, why A2UI uses a closed custom catalog, and where each choice has real limits). Saved custom workbenches appear under Workbenches. GPT-6.1 Terra runs at low reasoning effort through the API host’s ChatGPT subscription.

## Try it locally

Use Python 3.15, uv, Node.js and pnpm. Sign in with `codex login` on the API host or set `AGENT_CORE_MODEL=` in `.env` for manual mode. Run these from the repository root.

```sh
make sync
make api
```

In a second terminal run `make web`, then open <http://localhost:8888>. Vite proxies `/mcp/` and `/ag-ui` to FastAPI on loopback port 18888. Vite updates the UI during edits and Uvicorn reloads Python changes under `src`.

1. Open **Protocols & Streaming → Stack Overview → Overview**. Choose **Web** in the Stack layers bar or filter dropdown and look for two Runtime entries and one Tooling entry. Click a technology name (such as **React 19**) to select it. Neither action calls a model; both invoke FastMCP and update the A2UI 1.0 surface in place while keeping keyboard focus.
2. Browse the four sections (**Protocols & Streaming**, **UI & Web Platform**, **Agent & Backend**, **Demos & Tooling**) to read the design rationale, trade-offs, comparison tables, and live demos covering MCP for UI (`FastMCP`), AG-UI, A2UI 1.0, React 19, Modern Web Platform primitives, Python + Pydantic AI & Harness, FastAPI, Pydantic v2, SQLite concurrency, and deterministic testing/evals.
3. Click **Duplicate to edit** on any built-in workbench to create a uniquely named copy in one click and land on it in live edit mode (with **Undo** offered). Or click **New workbench** in the sidebar to create an empty, uniquely named workbench immediately in edit mode with the title ready to rename inline. On an empty workbench, either describe what you want to hand the request straight to the Agent drawer or pick blocks from the visual gallery. In edit mode, each live block has move, remove (with **Undo**), and settings controls (with **Agent notification** under an **Advanced** disclosure), and pages can be added, renamed, reordered, and removed inline. Every change autosaves through `save_group`; click **Done** to leave edit mode. Built-in definitions stay locked. To put a custom workbench away, choose **… → Archive workbench**. Use **Undo** immediately, restore it later under **Workbenches → Archived**, or permanently delete an archived workbench with confirmation.
4. On a custom workbench, choose **… → Export JSON**. **Import** in the sidebar validates the JSON export, creates a uniquely named copy immediately via `save_group`, and lands on it in edit mode with **Undo**. Exports contain page definitions, including note text and notification preferences. They exclude live dataset rows, selection, conversation, credentials and lock authority.
5. The **Agent** toggle in the header (or `Ctrl+/` / `⌘/`) opens and closes the Agent drawer on any screen; `Escape` closes it and returns focus. Above the composer, a live context chip shows what the agent will see on the next turn (workbench, page, active layer filter and selected technology). Its default thread is **Ongoing**, which stays continuous across navigation and inserts durable location markers (`On <location>`) whenever your page changes between turns. **New topic** resets the model's context while keeping earlier topics readable above a divider. **Branch off** asks for a one-line purpose (prefilled from your latest message, Enter confirms), creates a conversation carrying the ongoing context in place without leaving the page, leaves a clickable `Branched off: <title>` marker in Ongoing, and shows the branch's origin with a way back.
6. **Conversations** lists purpose-driven conversations with their purpose and origin, and lets you rename any conversation inline (both in the directory and in the Agent drawer header). New conversations get a purposeful title automatically from the first prompt or from a title you set on the draft. Opening a conversation shows it expanded over the directory or docked beside any page you navigate to, with a one-click **Ongoing** button to return. Ask “Show the Python stack technologies in a preview.” Change the preview to Web, then use **Reset**, **Add to \<current page\>**, **Duplicate & add** (on a built-in page), or the destinations menu (**New workbench** or another editable page) — the same conversation stays in the drawer beside the resulting page.
7. In any thread, the agent receives your current view and the workspace activity since that thread's previous turn (with actor `person` or `agent` and time), and can read or act on the active page via `read_console`. Ask “What have I been doing since we last spoke?”, “Add a summary directly to this page”, or “Move the summary above the table and rename this page Stack health.” Click **Edit** on any custom workbench to arrange blocks, pages, filters, and notification settings directly on the page.
8. A staged action updates the workspace without spending a model request. A wake action also starts a turn when the browser has opted in, a model is enabled and no turn is underway. The fifty most recent operations remain available in the activity log with actor and timestamp, and **Recent activity** displays who performed each recent action.

Browser Back and Forward reopen pages, workbenches and the Conversations directory without swapping or closing the active conversation. Each page entry remembers its layer filter and technology selection, including per-table filters. Copying the address shares only the destination. Filters, selections, agent updates and changes from another tab do not add history entries. Opening a link changes the shared workspace. Page addresses use the workbench name and page number, so renaming a workbench or reordering pages can affect older links.

One SQLite workspace lives at `.agent-core/workspace.sqlite3`. All tabs share the active page, filters, selection, workbenches, the current Ongoing topic and recent activity. Which thread is shown in the Agent drawer belongs to the current tab; drawer open/closed state and width persist locally (on narrow phone viewports, navigating to a page temporarily tucks the overlay aside without overwriting your saved drawer preference). Visible clients check the workspace every three seconds and on focus, the active conversation every four seconds, and the Conversations directory every five seconds. History is shared across devices. The server saves completed turns, preview selections and filters. Unsent conversation drafts, composer text and wake consent belong to the current tab. If a reply fails or is interrupted by a reload, the prompt stays in the tab for manual recovery without automatically replaying actions. Check recent activity before choosing **Retry** or **Edit**, since a tool may already have changed the workspace. In-place workbench edits autosave each change with revision checks; a stale change reports an error and refreshes to the latest state.

## Try the live MCP form demos

Under **Demos & Tooling**, three built-in workbenches attach MCP tools with `_meta["agent-core/form"]`. The browser discovers each form's labels, enum options, and numeric bounds via MCP `tools/list` and renders a native `<dialog>` editor. Use a row action or try the corresponding request in the Agent drawer. Every change updates a shared SQLite report. Duplicating a built-in workbench copies the layout and keeps the same underlying records.

| Workbench | Row action | Example request |
| --- | --- | --- |
| Demos & Tooling → MCP Form Demos | Update demo | “Mark Inline preview as Explored and keep its focus.” |
| Demos & Tooling → Testing & Evals | Update scenario | “Move EVAL-01 to Verified and keep its runner.” |
| Demos & Tooling → Sync & Polling Sandbox | Tune sandbox | “Change Active thread to 10 seconds and keep its mode.” |

Open **Recent activity** to see the previous and new values with actor (`You` or `Agent`). Submit the previous values to reverse a change. All action forms work with the model disabled.

## Choose a model

Set `AGENT_CORE_MODEL` in the API environment or the project-root `.env` and restart the API. The default is `chatgpt:gpt-6.1-terra` with low effort. An explicitly empty value disables the model. `AGENT_CORE_DATABASE` changes the SQLite path. The server selects the model. There is no provider or credential input from the browser.

| Value | Sign in on the API host | Integration |
| --- | --- | --- |
| `chatgpt:<model>` | `codex login` | [Pydantic AI OpenAI Codex](https://pydantic.dev/docs/ai/models/openai-codex/) via `openai-codex:<model>` |
| `claude:<model>` | `claude auth login` | [Claude Code print mode](https://code.claude.com/docs/en/cli-reference) |
| `google-ai:<model>` | `agy login` | [Antigravity headless mode](https://antigravity.google/docs/cli/headless/) |
| `x:<model>` | `grok login` | [Grok Build headless mode](https://github.com/xai-org/grok-build/blob/main/crates/codegen/xai-grok-pager/docs/user-guide/14-headless-mode.md) |

Replace `<model>` with a model supported by your plan. Native Pydantic AI names pass through. The OpenAI extra is installed. Other native providers can require additional packages. Use each provider under the applicable plan terms.

The three CLI adapters launch a fresh process per model step, pass structured input over stdin, and validate a text answer or a request for one declared tool. Pydantic AI executes the tool through MCP. CLI replies arrive in AG-UI events after each complete step, without token-by-token output. They support text and function tools. They use the host's CLI login, an isolated working directory and a limited environment. The Grok adapter uses Linux `/dev/stdin`. CLI options, login state and plan permissions can vary. Tests use isolated executable fixtures, never live accounts.

## Development server on the Framework

The running instance uses two transient user services. Vite binds to the Tailscale IPv4 address only. The API stays on loopback. The services survive the shell exiting but are not enabled at boot.

```sh
systemctl --user status agent-framework-api agent-framework-web
systemctl --user restart agent-framework-api
systemctl --user stop agent-framework-web agent-framework-api
```

To recreate them from the project root after a stop or reboot, use the following commands.

```sh
systemd-run --user --collect --unit=agent-framework-api --working-directory="$PWD" \
  --setenv=PATH="$PATH" "$(command -v make)" api
systemd-run --user --collect --unit=agent-framework-web --working-directory="$PWD/agent-web" \
  --setenv=PATH="$PATH" --setenv=TAILNET_HOST="$(tailscale status --json | python3 -c 'import json,sys; print(json.load(sys.stdin)["Self"]["DNSName"].rstrip("."))')" \
  "$(command -v pnpm)" run dev --host "$(tailscale ip -4)" --port 8888 --strictPort
```

**Trust boundary.** This is an unauthenticated development server. Anyone able to reach the port can read and change the shared workspace, view frontend source, and use the configured model if enabled. Keep access limited to your own trusted devices. Never expose it publicly. Before wider use, add authenticated principals, isolated workspaces, quotas and operation-level authorization.

## Verification

```sh
make test
make check
make gate-full
```

The Makefile uses the Hypragent checkout under `~/Code/hypragent` when available. Otherwise install the CLI on PATH. The generated Git hooks also look for `hypragent` on PATH or in the local virtual environment. Use `make check-commits COMMIT_BASE=<base>` to validate subsequent commits.

The tests cover Pydantic Evals comparisons of workspace outcomes, AG-UI events, subscription adapters, revision conflicts, and the React catalog rendering Python-generated A2UI messages. The UI tests exercise streamed tool results, promotion destinations and the React catalog in jsdom. The catalog check uses axe-core excluding color contrast. The development server uses no external telemetry configuration.

See [Architecture and design decisions](docs/architecture.md) for the protocol boundaries and remaining work.
