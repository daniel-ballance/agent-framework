# Agent Framework

Fieldwork is the working name for this console experiment. A person and a Pydantic AI agent can operate the same workbench through the same MCP tools. The four management sections include twelve locked page groups populated with synthetic data. Saved custom groups appear under Workbenches. GPT-6.1 Terra runs at low reasoning effort through the API host’s ChatGPT subscription.

## Try it locally

Use Python 3.15, uv, Node.js and pnpm. Sign in with `codex login` on the API host or set `AGENT_CORE_MODEL=` in `.env` for manual mode. Run these from the repository root.

```sh
make sync
make api
```

In a second terminal run `make web`, then open <http://localhost:8888>. Vite proxies `/mcp/` and `/ag-ui` to FastAPI on loopback port 18888. Vite updates the UI during edits and Uvicorn reloads Python changes under `src`.

1. Open **Endpoint Management → Asset Inventory & Visibility → Overview**. Choose **Linux** and look for one online and one offline device. Click a device name to select it. Neither action calls a model.
2. Open the **…** menu and choose **Clone to Workbenches**. Rename the group, reorder components, add a note or a second view, and save. The built-in definition stays locked. To put a custom workbench away, choose **… → Archive workbench**. Use **Undo** immediately or restore it later under **Workbenches → Archived**.
3. On a custom workbench, choose **… → Export JSON**. Import opens a draft for review. Saving uses the same validated MCP operation as editing. Exports contain page definitions, including note text and notification preferences. They exclude inventory results, selection, conversation, credentials and lock authority.
4. **Conversations → New chat** opens an ad hoc Chat. The top-bar button shows or hides the side panel. Ask “Show a Linux endpoint table in chat.” Change the preview to macOS. The card shows the original and current filters. Use **Reset** to return to Linux, or keep the change and choose **Start a workbench** or pick an editable destination. In the side panel, choose **Add to page** or ask “Promote that table with my current filter.” A locked page offers **Clone and add**.
5. Ask “Add a summary directly to this page” or “Move the summary above the table and rename this page Fleet health.” **… → Edit workbench** lets you change content, order, saved filters and notifications yourself.
6. A staged action updates the workspace without spending a model request. A wake action also starts a turn when the browser has opted in, a model is enabled and no turn is underway. The eight most recent operations remain available through `read_console`.
7. In a workbench’s Console panel, choose **Fork into Chat** to continue independently. **Restart** opens a fresh Console conversation on the same page. Find previous sessions under **Conversations → Console**. The **Chat** tab lists ad hoc conversations and forks.

Browser Back and Forward reopen pages, workbenches, the conversation directory and ad hoc chats. Each page entry remembers its filter and endpoint selection, including per-table filters. Copying the address shares only the destination. Filters, selections, agent updates and changes from another tab do not add history entries. Opening a link changes the shared workspace. Page addresses use the group name and page number, so renaming a group or reordering pages can affect older links.

One SQLite workspace lives at `.agent-core/workspace.sqlite3`. All tabs share the active page, filters, selection, groups and recent activity. Visible clients check for changes every three seconds and on focus. History is shared across devices. The server saves completed turns, preview selections and filters. Draft messages and wake consent belong to the current tab. If a reply fails, the prompt stays in the tab across reloads. Check recent activity before choosing **Retry** or **Edit**, since a tool may already have changed the workspace. Closing a modified editor asks before discarding your changes. A stale save fails and leaves the editor open.

## Change the sample environment

Use a row action or try the corresponding request in the agent panel. Every change updates a shared sample record in SQLite. Cloning a page copies the layout and keeps the same underlying records. The examples do not connect to real devices.

| Page group | Row action | Example request |
| --- | --- | --- |
| Security Operations → Alert Triage | Triage alert | “Move the LON-006 alert to In review and keep its priority.” |
| Security Operations → Incident Response | Update case | “Reassign IR-104 to Security and keep its state.” |
| Platform Management → Client Configuration | Edit profile | “Change Studio to a 25-minute check-in and keep its channel.” |

Open **Recent activity** to see the previous and new values. Submit the previous values to reverse a change. The action forms work with the model disabled.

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

**Trust boundary.** This is an unauthenticated development server. Anyone able to reach the port can read and change the shared workspace, view frontend source, and use the configured model if enabled. Keep access limited to your own trusted devices. Never expose it publicly. Use synthetic data. Before wider use, add authenticated principals, isolated workspaces, quotas and operation-level authorization.

## Verification

```sh
make test
make check
make gate-full
```

The Makefile uses the Hypragent checkout under `~/Code/hypragent` when available. Otherwise install the CLI on PATH. The generated Git hooks also look for `hypragent` on PATH or in the local virtual environment. Use `make check-commits COMMIT_BASE=<base>` to validate subsequent commits.

The tests cover Pydantic Evals comparisons of workspace outcomes, AG-UI events, subscription adapters, revision conflicts, and the React catalog rendering Python-generated A2UI messages. The UI tests exercise streamed tool results, promotion destinations and the React catalog in jsdom. The catalog check uses axe-core excluding color contrast. The development server uses no external telemetry configuration.

See [Architecture and design decisions](docs/architecture.md) for the protocol boundaries and remaining work.
