# Agent Framework

Fieldwork is a console that a person and a Pydantic AI agent operate together. Both use the same MCP tools on the same workspace, and each can see what the other did. There is no second API for the UI.

The console documents itself. Its built-in pages state each design opinion as a **bet**: the claim, the objection a sceptic would raise, what the choice buys, what it costs, and what would reverse it. Every bet cites the code that implements it, and the pages are built from the blocks, tools and storage they describe.

How much the agent does is a dial with four positions, from no agent at all to an agent that builds its own views. Each level is a usable product and each forces a piece of engineering the next one needs. The app sets them out under **Start Here → Four Levels**.

It is also meant to be cloned. Everything about what the console shows lives in `src/agent_core/domain/`. The rest is a reusable console. [AGENTS.md](AGENTS.md) maps the code and [docs/adapting.md](docs/adapting.md) walks through pointing it at another system.

## Try it locally

Use Python 3.15, uv, Node.js and pnpm. Sign in with `codex login` on the API host, or set `AGENT_CORE_MODEL=` in `.env` to run without a model. Run these from the repository root.

```sh
make sync
make api
```

In a second terminal run `make web`, then open <http://localhost:8888>. Vite proxies `/mcp/` and `/ag-ui` to FastAPI on loopback port 18888. Vite updates the UI during edits and Uvicorn reloads Python changes under `src`.

1. **Read the thesis.** The app opens on **Start Here → The Bets**. The page shows the argument, a diagram of one action reaching the server from two callers, and the ledger of ten bets. Each tile opens the page that argues it.
2. **Make one tool call by hand.** Open the **The Stack** tab and click the **Web** bar. The table filters to four rows and keeps keyboard focus. Open the **Wire** strip at the bottom of the window: the click is listed as `filter_stack {"layer":"Web"}` with the revision it produced. No model was involved.
3. **Make the same call through the agent.** Open the Agent (`Ctrl+/` or `⌘/`) and ask it to filter to the Python layer. The Wire strip lists the same tool with the caller `agent`, and **Recent activity** records who did what.
4. **Follow a bet into the code.** Open **Protocols → MCP Drives the UI**. The bet card gives the objection, the answer, the costs and the files to read. The note below it quotes the real `filter_stack` function from the repository.
5. **Edit a row with a generated form.** Open **Interaction → Live Forms** and choose **Update demo** on a row. The dialog is built from the MCP tool's JSON Schema. Ask the agent to make the same edit and compare the activity entries.
6. **Build a page.** Click **Duplicate to edit** on any built-in workbench, or **New workbench** in the rail. Add blocks from the gallery, reorder them, or describe what you want and let the agent build it. Every change saves through `save_group` with a revision check. **Export JSON** writes the definition; **Import** reads one back.
7. **Keep an answer.** Ask the agent to “Show me the bet about SQLite as a preview.” The card in the chat is a live block. Use **Add to page**, **Duplicate & add** or **New workbench** to keep it.
8. **Turn the dial.** Open **Start Here → Four Levels**. The header shows the level this console runs at. Set `AGENT_CORE_LEVEL=1` in `.env`, restart the API and ask the agent to filter the stack: it explains what to click, because the tool is not in its list. At `2` it filters but cannot build a preview.
9. **See what a clone starts from.** Open **Start Here → Build on This** for the project map, the recipes and the list of what is deliberately missing.

### Behaviour worth knowing

Browser Back and Forward reopen pages, workbenches and the Conversations directory without changing the active conversation. Each history entry remembers its filter and selection. A copied address shares only the destination. Opening a link changes the shared workspace, and addresses use the workbench name and page number, so a rename can break an older link.

One SQLite workspace lives at `.agent-core/workspace.sqlite3`. All tabs share the open page, filters, selection, workbenches, the current Ongoing topic and recent activity. Which thread the Agent drawer shows, unsent text and the drawer's size belong to the tab. Visible tabs read the workspace every three seconds and on focus, the active conversation every four seconds, and the Conversations directory every five.

The Agent's default thread is **Ongoing**, which continues across navigation. **New topic** resets the model's context and keeps earlier topics readable. **Branch off** starts a named conversation that carries the context so far. If a reply fails or a reload interrupts it, the prompt stays in the tab for you to retry or edit. Check recent activity first, because a tool may already have changed the workspace.

A block action either stages activity for the agent's next turn or, if the block is set to **Wake agent** and the tab has opted in, starts a turn. The fifty most recent changes stay in the activity log with actor and time.

## Choose a model

Set `AGENT_CORE_MODEL` in the API environment or the project-root `.env` and restart the API. The default is `chatgpt:gpt-6.1-terra` with low effort. An explicitly empty value disables the model. `AGENT_CORE_LEVEL` sets how much the agent may do: `0` no agent, `1` read only, `2` the controls on existing pages, `3` everything (the default). `AGENT_CORE_DATABASE` changes the SQLite path. The server selects the model. There is no provider or credential input from the browser.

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

The Python tests cover parity between direct calls and agent calls with Pydantic Evals, AG-UI events, the subscription adapters, revision conflicts, recovery after an interrupted turn, and every file path and code excerpt the built-in pages cite. The web tests render Python's real A2UI output through the React catalog and audit it with axe-core, excluding colour contrast, which jsdom cannot measure. No test calls a live model. The development server sends no telemetry.

## Further reading

- [AGENTS.md](AGENTS.md): the file map and the contracts that must stay true.
- [docs/adapting.md](docs/adapting.md): recipes for replacing the subject with your own system.
- [docs/architecture.md](docs/architecture.md): how the pieces fit and what to build next.
