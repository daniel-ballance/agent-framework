# Agent Framework

Fieldwork is a console that a person and a Pydantic AI agent operate together. Both use the same MCP tools on the same workspace, and each can see what the other did. There is no second API for the UI.

The console documents itself. Its built-in pages state each design opinion as a **bet**: the claim, the objection a sceptic would raise, what the choice buys, what it costs, and what would reverse it. Every bet cites the code that implements it, and the pages are built from the blocks, tools and storage they describe.

How much the agent does is a dial with four positions, from no agent at all to an agent that builds its own views. Each level is a usable product and each forces a piece of engineering the next one needs. The app sets them out under **Start Here → Four Levels**.

It is also meant to be cloned. The tour and practice data live in `src/agent_core/domain/`. The incident lab also demonstrates how to extend the catalog and chat with record-specific controls. [AGENTS.md](AGENTS.md) maps the code and [docs/adapting.md](docs/adapting.md) walks through pointing it at another system.

## Try it locally

CI uses Python 3.15, uv 0.13.15, Node.js 26.15.0 and pnpm 12.29.0. For the local practice assistant, run these commands from the repository root. No provider login is needed.

```sh
make sync
make demo
```

In a second terminal run `make web`, then open <http://localhost:8888>. Vite proxies `/mcp/` and `/ag-ui` to FastAPI on loopback port 18888. Vite updates the UI during edits and Uvicorn reloads Python changes under `src`.

### Choose how much to see

**Use it** opens on three fictional tasks. **Understand it** adds the guided tour, decision explanations and conversation replays. **Build it** adds the editor, wire log, effective assistant instructions and tool schemas. Your browser remembers the choice.

Choose **Try procurement** to connect to a separate fictional purchasing system. Review April notice deadlines, prepare an approval request and try a lost reply. Follow the [procurement workshop](docs/procurement.md) to build your own adapter with `make workshop`. Use `make workshop-reference` to check the complete solution.

### Try the handover

From the introduction choose **Try the incident lab**. The bank needs the payroll file by 11. Open **INC001**, ask **How urgent is this?**, then **Give this to Jo.** Check the owner before pressing **Assign**. Clear the selection, ask **Which urgent incidents have no owner?** and choose **Save this view**. The saved filter should now show just INC003. Undo the assignment in chat and both records should appear. Choose **Understand it** and **How it works** to follow each step.

**Reset example** restores the four fictional records. `make reset-demo` does the same in the practice database. Both keep saved views and conversations and invalidate old proposals. To rehearse a lost reply after the database commits, start the API with `AGENT_CORE_INTERRUPT_AFTER_SAVE=true make demo`. The client checks the stored decision before offering another action.

### Review a contractor's access

Choose **Try access review**. Open the same URL in a second tab. Leave the first tab as Operator and choose Manager in the second. Everything here is fictional.

1. Ask **What stands out?** and check how Maya got permission to approve payments. Compare her direct access with membership in Platform admins.
2. Ask **What should I do?** and then **Do it.** The operator's assistant sends a request for review. You can also select the permissions yourself and review the impact before submitting.
3. Approve in the manager tab. Check that all five permissions are still active. Select simulated failure in the manager controls and advance the practice clock to Friday.
4. Ask **Did it work?** One permission remains active. Retry it, undo the change and compare the two history entries. Try the Employee role to see the narrower view.

In **Understand it**, the **Who decides?**, **Better answers** and **How it works** pages explain the exercise. Roles are switchable in each tab. They demonstrate approval rules without authenticating anyone. A page reload starts a new document with the operator role and a fresh practice chat.

### Test what the assistant does

In **Understand it**, choose **Replay conversations** to inspect messy requests, corrections and what changed in the database. Run `make behaviour` for the same scenarios from the command line.

Open **Incident lab → Experiments** to compare manual and assistant calls, change permissions, approve or cancel a draft, inspect memory, introduce a competing edit and interrupt a reply. Each exercise runs on a fresh copy. This tab has its own local, read-only guide.

Use [the evaluation guide](docs/evaluation.md) to prepare five first-time sessions with `make study SESSION=1`, run a disposable Chromium rehearsal with `make rehearse`, or test twelve incident scenarios with `make evaluate`. Run `make evaluate-apps` to check each registered practice conversation or `make rehearse-access` for the two-tab exercise alone. The default evaluation runs locally. Supplying `MODELS` opts into live providers.

### Explore the tour

Use `make api` for the full tour assistant with a configured provider. The local script supports all three practice apps, stack previews, stack filtering and the four levels. Other free-form tour questions and authoring require a provider. Choose **Build it** to see the wire log, permission level and page editor.

1. **Read the thesis.** Choose **Start Here → The Bets**. The page shows the argument, a diagram of one action reaching the server from two callers, and the ledger of eleven bets. Each tile opens the page that argues it.
2. **Make one tool call by hand.** Open the **The Stack** tab and click the **Web** bar. The table filters to four rows and keeps keyboard focus. Open the **Wire** strip at the bottom of the window: the click is listed as `filter_stack {"layer":"Web"}` with the revision it produced. No model was involved.
3. **Make the same call through the agent.** Open the Agent (`Ctrl+/` or `⌘/`) and ask it to filter to the Python layer. The Wire strip lists the same tool with the caller `agent`, and **Recent activity** records who did what.
4. **Follow a bet into the code.** Open **Protocols → MCP Drives the UI**. The bet card gives the objection, the answer, the costs and the files to read. The note below it quotes the real `filter_stack` function from the repository.
5. **Edit a row with a generated form.** Open **Interaction → Live Forms** and choose **Update demo** on a row. The dialog is built from the MCP tool's JSON Schema. Ask the agent to make the same edit and compare the activity entries.
6. **Build a page.** Click **Duplicate to edit** on any built-in workbench, or **New workbench** in the rail. Add blocks from the gallery, reorder them, or describe what you want and let the agent build it. Every change saves through `save_group` with a revision check. **Export JSON** writes the definition; **Import** reads one back.
7. **Keep an answer.** Ask the agent to “Show me the bet about SQLite as a preview.” The card is timestamped. Refresh it to get the latest data. Use **Add to page**, **Duplicate & add** or **New workbench** to keep it.
8. **Turn the dial.** Open **Start Here → Four Levels**. The workspace header shows the level on wider screens. The ladder marks it at every size. Set `AGENT_CORE_LEVEL=1` in `.env`, restart the API and ask the agent to filter the stack: it explains what to click, because the tool is not in its list. At `2` it can also filter. A read-only preview is available from level 1.
9. **Let the clock ask.** Open **Interaction → Automations → Try It** and choose **Switch on** for *Queued scenarios*. Within a minute or two the card shows a run and **Read the report** opens the conversation it wrote. Nothing on the page changed, because an unattended run can only read. Then ask the agent to automate a check of its own: the card it creates waits for you to allow it.
10. **See what a clone starts from.** Open **Start Here → Build on This** for the project map, the recipes and the list of what is deliberately missing.

### Behaviour worth knowing

Browser Back and Forward reopen pages, workbenches and the Conversations directory without changing the active conversation. Each history entry remembers its stack filter and selection. A copied address shares only the destination. Addresses use the workbench name and page number, so a rename can break an older link.

One SQLite workspace lives at `.agent-core/workspace.sqlite3`. Each tab has its own page and selection. Tabs share the records, saved views, main chat and recent activity. Which thread the Agent drawer shows, unsent text and the drawer's size belong to the tab. Access review and Procurement keep chats separate by document and role in a sibling `.private.db` file. Tabs announce revision numbers over BroadcastChannel. Visible tabs also read the workspace every three seconds and on focus, the active conversation every four seconds, and the Conversations directory every five.

The main chat continues across navigation. **New chat** starts fresh message history. The assistant still sees the current page and recent changes. **History** includes the current chat. **Make a copy** carries the messages into another conversation. Build it also keeps the original topic and branching controls. If a reply fails or a reload interrupts it, the prompt stays in the tab for you to retry or edit. Check recent activity first, because a tool may already have changed the workspace.

An automation checks a table on an interval and, when rows match, runs the agent with read-only tools in a new conversation. Checks do not change the workspace revision. The built-in ones ship switched off, and an automation the agent writes stays off until a person allows it. With no model configured nothing runs.

A block action either stages activity for the agent's next turn or, if the block is set to **Wake agent** and the tab has opted in, starts a turn. The fifty most recent changes stay in the activity log with actor and time.

## Choose a model

Set `AGENT_CORE_MODEL` in the API environment or the project-root `.env` and restart the API. With no explicit setting the tour uses `chatgpt:gpt-6.1-terra` with low effort and the incident, access and procurement exercises use local scripts. An explicit model applies to the tour and all three exercises. The Experiments guide and the dedicated study use local scripts. The value `demo` uses the local script throughout. An explicitly empty value disables the model. `AGENT_CORE_LEVEL` sets how much the agent may do: `0` no agent, `1` read only, `2` the controls on existing pages, `3` everything (the default). `AGENT_CORE_DATABASE` changes the SQLite path. `AGENT_CORE_AUTOMATIONS=false` stops this process checking automations, which you want on all but one process sharing a database. The server selects the model. There is no provider or credential input from the browser.

| Value | Sign in on the API host | Integration |
| --- | --- | --- |
| `chatgpt:<model>` | `codex login` | [Pydantic AI OpenAI Codex](https://pydantic.dev/docs/ai/models/openai-codex/) via `openai-codex:<model>` |
| `claude:<model>` | `claude auth login` | [Claude Code print mode](https://code.claude.com/docs/en/cli-reference) |
| `google-ai:<model>` | `agy login` | [Antigravity headless mode](https://antigravity.google/docs/cli/headless/) |
| `x:<model>` | `grok login` | [Grok Build headless mode](https://github.com/xai-org/grok-build/blob/main/crates/codegen/xai-grok-pager/docs/user-guide/14-headless-mode.md) |

Replace `<model>` with a model supported by your plan. Native Pydantic AI names pass through. The OpenAI extra is installed. Other native providers can require additional packages. Use each provider under the applicable plan terms.

The three CLI adapters launch a fresh process per model step, pass structured input over stdin, and validate a text answer or a request for one declared tool. Pydantic AI executes the tool through MCP. CLI replies arrive in AG-UI events after each complete step, without token-by-token output. They support text and function tools. They use the host's CLI login, an isolated working directory and a limited environment. The Grok adapter uses Linux `/dev/stdin`. CLI options, login state and plan permissions can vary. Tests use isolated executable fixtures, never live accounts.

## Reach it from another device

`make web` listens on loopback. To open the console from another device on a private network, bind Vite to that interface and name the host the browser will use. The API stays on loopback and Vite proxies to it. Allow the exact browser origin when starting FastMCP. In another terminal start Vite with the same host name.

```sh
FASTMCP_HTTP_ALLOWED_ORIGINS='["http://<host name the browser will use>:8888"]' make api

TAILNET_HOST=<host name the browser will use> \
  pnpm --dir agent-web run dev --host <address to bind> --port 8888 --strictPort
```

**Trust boundary.** This is an unauthenticated development server. Anyone able to reach the port can read and change the shared workspace, view frontend source, and use the configured model if enabled. Keep access limited to your own trusted devices. Never expose it publicly. Before wider use, add authenticated principals, isolated workspaces, quotas and operation-level authorization.

## Verification

```sh
make check-protocols
make test
make check
make gate-full
```

`make check` runs the formatters, linters, type checkers, dead code checks, both test suites and the web build. `make gate-full` adds [Slop Guard](https://github.com/daniel-ballance/slop-guard) and the scheduler model.

Run `make guard` for Slop Guard alone. It compares your working tree with `origin/main`. Existing findings may stay or shrink, and new ones fail. The policy is in [slop-guard.toml](slop-guard.toml). The first run downloads the commit pinned in [guard.yml](.github/workflows/guard.yml) to your user cache, so it needs network access. Set `GUARD_BASE` to compare with another ref.

Run `make hooks` once per clone to check commit messages as you write them, or `make check-commits COMMIT_BASE=<base>` to check a branch.

For a focused browser run, install Chromium with `pnpm --dir agent-web exec playwright install chromium` and run `make verify-ui CASE=workspace-navigation`. The [case map](docs/verification.md) covers navigation, interrupted saves and two-tab access review, along with the evidence each produces.

`make check-protocols` checks the React catalog and Pydantic exports, serialized
A2UI and AG-UI messages, FastMCP discovery, Pydantic AI runs, Pydantic Evals
outcomes and in-memory Logfire traces. The same tests run in the normal gates.
After changing either schema run `make export-catalog` and review both outputs.
See [Protocol checks and review guidance](docs/protocols.md) for coverage and limitations.

Run `make rehearse-ux` to open every built-in page, the editor and the assistant in Chromium on disposable data. It checks widths from 320 to 1280 CSS pixels, flags horizontal scrolling outside tables, and checks panel headings and primary actions.

The Python tests cover parity between direct calls and agent calls with Pydantic Evals, AG-UI events, the subscription adapters, revision conflicts, recovery after an interrupted turn, and every file path and code excerpt the built-in pages cite. The web tests render Python's real A2UI output through the React catalog and audit it with axe-core, excluding colour contrast, which jsdom cannot measure. No test calls a live model. The development server sends no telemetry.

## Further reading

- [AGENTS.md](AGENTS.md): the file map and design decisions.
- [docs/adapting.md](docs/adapting.md): recipes for replacing the subject with your own system.
- [docs/architecture.md](docs/architecture.md): how the pieces fit and what to build next.

## License

[MIT](LICENSE). The web guidance vendored under `.agents/skills/` comes from Google and keeps its own [Apache 2.0 license](.agents/skills/LICENSE).
