# Reproduce a Fieldwork regression

Run from a Git checkout with the [development tools](../README.md#try-it-locally).
Each CI case starts loopback servers, a demo assistant, disposable SQLite storage and
a new Chromium context. It removes the database when finished.

```sh
make sync
make hooks
pnpm --dir agent-web exec playwright install chromium
make verify-ui CASE=workspace-navigation
```

| CASE | Entry point | Required evidence |
| --- | --- | --- |
| `workspace-navigation` | [Navigation](../agent-web/src/Navigation.tsx) from Incident lab, page 1 | Top bar at 390, 700, 701 and 1280 px. Escape restores focus on mobile. Keyboard selection opens Access review through MCP and survives reload. |
| `incident-recovery` | [Incident decision](../agent-web/src/IncidentCard.tsx) on INC001 | Drop the HTTP reply after commit. Show recovery, one decision, one matching operation ID and Jo still assigned after reload. |
| `access-collaboration` | [Access review](../agent-web/src/catalog/Access.tsx) on Maya | Two roles in two tabs. Show partial failure, retry, undo, cancellation on suspension and the employee's restricted view. |
| `custom-cards` | Imported project cards in Build it | Preserve line breaks, separate metrics, stack them on phones, follow the shared theme and reset local controls after a reload. |

For a live check, run `make verify-ui CASE=live-cards`. This opt-in case uses
the signed-in GPT-6.1 Terra subscription and sends a synthetic project request,
the disposable workspace context and tool definitions to the provider. It asks
the agent to build the two cards through chat. Check the agent response and the
desktop and phone screenshots for readable labels, hierarchy and useful content.
Only the repeatable imported fixture runs in CI.

The command prints a fresh directory under `.agent-core/evidence/<commit>/`.
Open `results.json` for the exact route, commit, working tree status, browser,
assertions and MCP call names. Inspect the PNGs and play the trace locally.

```sh
pnpm --dir agent-web exec playwright show-trace /absolute/path/to/trace.zip
```

## From report to release check

1. Use the [browser regression form](../.github/ISSUE_TEMPLATE/ui-regression.yml) to identify the affected version and expected outcome. Reproduce on that version. If the case passes, add a focused assertion for the reported symptom and demonstrate it fails before changing the implementation.
2. Compare failing and passing artifacts for the same case. Link the issue and the [verification run](../.github/workflows/verify.yml) in the change. CI retains its disposable artifacts for seven days. Traces contain network bodies and rendered text. Keep real data out of the harness.
3. Run **Verify Fieldwork** on the released tag with the same case. Compare the saved outcome and action count with the fix. Reopen on divergence or a repeat report. This measures a tagged build locally. Fieldwork has no production telemetry.
4. For a repeat failure, find the example both changes copied. Replace it or narrow the API first. Add a failing fixture for the violation or improve the observation that missed it. Replay both versions and retain the failure as a regression test.

## State changes worth checking

[Stage 2](../verification/claims.py) compares a sequential model with SQLite across
120 orderings of two workers, a switch-off, a manual request and a finish, with
a final poll. The bound covers transaction order, not every thread schedule.
[Generated sequences](../tests/test_state_sequences.py) add lease expiry, late
completion, interrupted receipt delivery, retries and refusal. The
[process tests](../tests/test_procurement.py) exercise the socket boundary.

```mermaid
stateDiagram-v2
    [*] --> Off
    Off --> Enabled: Person approves a definition
    Enabled --> Off: Switch off before claim
    Enabled --> Running: Due with fresh matches
    Off --> Running: Person requests one run
    Running --> Reported: Report saved
    Running --> Interrupted: Lease expires
    Running --> Failed: Report failed
    Failed --> Stopped: Third consecutive failure
    Stopped --> Running: Manual request
    Reported --> Enabled: Schedule still enabled
    Reported --> Off: Schedule disabled
```

```mermaid
stateDiagram-v2
    [*] --> Draft
    Draft --> Unknown: Send loses reply
    Draft --> Confirmed: Receipt returned
    Unknown --> Confirmed: Receipt found
    Unknown --> Unsent: No receipt for current version
    Unknown --> Changed: New upstream version without receipt
    Unsent --> Confirmed: Retry succeeds
    Unsent --> Unknown: Retry loses reply
    Changed --> Draft: Review new version
    Confirmed --> Confirmed: Discard unsent drafts
```

Stage 2 uses the Git history of the covered files. After changing the scheduler,
review the model, commit the implementation, then run
`uv run --locked hypragent verify --mark-synced` and commit the verified stamp.
Preserve the referenced commit when merging.

## Measuring the cost of guidance

For each comparison use five paired, fresh checkouts at the same commit and the
same model and budget. Alternate the order and change only the guidance under test.

| Guidance | Matched tasks | Measure |
| --- | --- | --- |
| Mandatory web guide lookup | Restore keyboard focus on drawer close and fix the 700 px layout boundary | First-pass navigation checks, keyboard failures and elapsed time |
| Read the full adaptation guide before content changes | Rename the home group and add a bound Records action | Server and web tests, generated contract drift, extra files touched and elapsed time |

Keep the guidance when it prevents a demonstrated regression. If the checks
and review outcomes are identical across the pairs, cut the redundant steps.
Review a mixed result before extending or removing a rule.
