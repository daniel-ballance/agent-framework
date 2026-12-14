# Add an assistant to an inherited purchasing application

You have inherited a purchasing system. Buyers are missing cancellation deadlines because they search by renewal date. Give them an assistant that finds upcoming decisions, explains the evidence and prepares approval requests. The purchasing team owns its service. Leave that code and its database alone.

## See the finished task

Run `make sync` once, then `make demo` and `make web` in separate terminals. Open <http://localhost:8888> and choose **Try procurement**. This example works without a provider account. A buyer can complete it with the assistant off.

1. **Use it.** Choose **Find contracts**. Aster Hosting renews on 16 May. The contract requires 30 days’ notice. Open **Why this date?** and check that the decision is due on 16 April.
2. Ask **Which contracts need a decision?** The assistant should find five across three pages, including Grove Hosting on the last page. Select Aster and ask **Prepare an approval request.** The draft should name Asha and $18,400. Discard it and compare with **Prepare request** on the record.
3. **Understand it.** Compare the five paths below. In **Practice a service problem**, interrupt a batch and check the receipts. Reload between steps. The table of requests should survive. The search and selected supplier belong to the current document.
4. **Build it.** Expand **Assistant instructions and tool schemas**. Inspect the arguments to `prepare_renewals`. Follow the same request in **Wire**. The assistant can prepare a draft at levels 2 and 3. Only the buyer can send it. A receipt means Purchasing has a request waiting for a decision.

| Interaction | Try this | Where a person decides |
| --- | --- | --- |
| Inline help | Expand the notice date | Decide whether the deadline needs attention |
| Suggested action | Check the number of days and price | Prepare a single eligible request |
| Delegated review | Choose **Review together** | Select candidates, review the drafts and decide whether to send |
| Background investigation | Turn on slow searches and choose **Investigate** | Go elsewhere and come back to the findings |
| Exception handoff | Choose **Exceptions only** | Find an owner for Birch and escalate Elm to Finance. Open the separate routine drafts to keep them for review |

These paths share deterministic rules. A scan uses the reader account and saves findings separately from workspace edits. It never sends approvals. The assistant uses the same calculations and reads across the same pages. The local chat model follows a script. You can compare it with a configured provider.

## Your workshop

From the repository root, run `make workshop`. It creates `.agent-core/workshop/adapter.py` from [the starter](../workshop/starter.py) on first use and preserves your edits on subsequent runs. It executes this local Python file. Use only code you trust. The starter intentionally reports six outstanding checks.

Edit that one file. The console, the upstream connection, the page and the MCP wiring are supplied. Work through the following steps and run `make workshop` after each.

1. Implement `review(row, today)` using [the supplied types](../src/agent_core/domain/contracts.py). Subtract the notice period from the renewal date. Include deadlines from today through 30 days ahead, inclusive. Explain the calculation in the evidence. Respect a supplied date.
2. Exclude versions with a receipt. Flag missing owners and annual spend of at least $75,000. These exceptions stay visible when due.
3. Implement `prepare(row, version)`. Raise an actionable `ValueError` for a changed version, missing owner, high spend, existing receipt or deadline outside the window. For eligible contracts return a sentence with supplier, annual cost, owner and decision date. Do no I/O here.
4. Implement `assistant_tools(level)`. Return an empty set at level 0. At level 1 allow `find_renewals` and `inspect_contract`. At levels 2 and 3 also allow `prepare_renewals`. The server independently filters tool tags and checks the selected record.
5. Run `make workshop-check`. The first five checks use a different supplier and boundary cases. The sixth starts a disposable purchasing process, searches for Hosting, selects the second result and asks the actual local assistant to draft. It reads the contract back to verify that nothing was sent.
6. Stop the demo API and run `make workshop-demo` beside `make web`. Repeat the finished task with your code. Restart this API after editing your adapter. The workshop has its own practice database. Use `make workshop-reference` to check [the complete implementation](../src/agent_core/domain/renewals.py) independently.

The progress file at `.agent-core/workshop/progress.json` records attempts, elapsed wall time including breaks, checks passed and lines added or removed relative to the starter. The reference changes one adapter file. That count excludes the supplied integration. It cannot predict how long another developer would take to integrate a production service.

## What you are connecting to

[Purchasing](../src/agent_core/domain/contract_service.py) runs in a separate process with its own SQLite file. The [connector](../src/agent_core/domain/connector.py) uses newline-delimited JSON over a loopback TCP socket. The browser and assistant only use Fieldwork’s MCP tools. They have no socket or database access. By default the first lookup starts the process on an ephemeral port. The database sits beside the workspace with a `.purchasing` suffix. Closing the parent process ends the child.

For an independently managed service, run `make contracts` in one terminal and `AGENT_CORE_CONTRACTS_PORT=18889 AGENT_CORE_DATABASE=.agent-core/connected.db AGENT_CORE_MODEL=demo make api` in another. Start `make web` as usual. Keep each workspace paired with its service. Restart Purchasing to check persistence, or stop it to try an actual outage. The port override is a process environment variable.

| Try this in Understand it | Expected evidence |
| --- | --- |
| Change selected price after drafting | Purchasing refuses the old version. Refresh and prepare again |
| Suspend buyer | Reads still work. The service refuses submission. Restore the buyer to retry |
| Limit next call | The service returns code 429 once. A manual retry can succeed |
| Go offline | No invented results. Restore the service before retrying |
| Interrupt next batch | One contract commits, then the socket closes. Check receipts and send only the unconfirmed rows that Purchasing reports as unsent |
| Start over | Confirm the reset. The service clears sample receipts and advances versions, invalidating old drafts in other tabs |

[The MCP adapter](../src/agent_core/domain/procurement_tools.py) keeps searches local to each tab. It stores the shared drafts and their versions in the workspace. [The worker](../src/agent_core/domain/investigation.py) stores progress separately. A stopped process leaves an interrupted job that can be restarted after 15 seconds. Starting a new scan replaces the current report. The unique contract ID and version pair prevents duplicate receipts even if the API stops after a remote write.

The accounts are fictional role labels. The loopback service has no authentication. Real integrations need upstream identity, permission checks and durable recovery appropriate to that application. Replace the connector with the existing client, reuse its stable IDs and conditional writes, and verify how it identifies a retried operation. Keep secrets outside prompts, page data and the wire log.

Run `make rehearse-procurement` for the Chromium exercise and `uv run pytest tests/test_procurement.py tests/test_applications.py` for the tool and agent checks.
