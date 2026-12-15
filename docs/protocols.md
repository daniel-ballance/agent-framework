# Protocol checks and review guidance

Run `make check-protocols` after changing a boundary. Both normal test suites
include these checks. Use the versions in the lockfiles. When upgrading a
dependency, exercise its public API against serialized examples from this project.
Keep a rejected example next to the successful one. If the SDK accepts something
Fieldwork forbids, name the local rule and explain the consequence it prevents.

The Make targets also run `make lint-protocols`. It checks Python SDK calls,
literal tool names in renderers and where renderers keep state. Its rules recognize the call patterns used in
this repository. When adding a wrapper or a new entry point, extend the lint
fixtures and test the actual effect through the SDK.

## What the tests enforce

| Boundary | Evidence exercised by the gate |
| --- | --- |
| [A2UI 1.0](https://a2ui.org/specification/v1.0/schemas/) | The SDK validates serialized pages and previews, rejects bad bindings and duplicate surface IDs, and resolves data against React's Zod schemas. A temporary React-only component reaches Python validation, projection and MCP schemas. See [Python](../tests/test_a2ui.py) and [React](../agent-web/src/a2ui.test.ts). |
| [MCP transport](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http) and FastMCP | [Registry and HTTP tests](../tests/test_protocols.py) check origins, JSON Schemas, annotations, registered actions, sample structured results and [A2UI extension](https://a2ui.org/specification/v1.0-mcp-extension-specification/) negotiation. [Level tests](../tests/test_levels.py) exercise scoped tool visibility. |
| [AG-UI](https://docs.ag-ui.com/concepts/events) | [Scripted runs](../tests/test_console.py) exercise SDK events, state, nested Code Mode custom events and stale changes. [Client tests](../agent-web/src/protocols.test.ts) correlate results by call ID, including missing, failed, reordered, Code Mode (`code_mode_call`/`code_mode_progress`) and deferred `ask_user_question` resume flows. Ending a tool's arguments does not establish success. |
| Pydantic and Zod | [Boundary tests](../tests/test_conventions.py) reject validation bypasses and unknown settings. [Portable file tests](../agent-web/src/portable.test.ts) compare imports with real Pydantic output, including defaults, Unicode, dataset constraints and a fully escaped maximum layout. Snapshot keys must match the browser parser. |
| Block state | [Renderer tests](../agent-web/src/catalog/state.test.tsx) run the lint against each place a value could hide from the agent, check what `useShared` collects and send it through Pydantic. [Server tests](../tests/test_shared_state.py) refuse undeclared names and check what the agent is told. |
| Pydantic AI and Harness | [Budget tests](../tests/test_instrumentation.py) and [capability tests](../tests/test_capabilities.py) exercise Code Mode with declarative speculation, deferred `AskUser` pause/resume validation, SQLite memory and conversation search, guardrails, loop detection, retries, fallback and usage limits. [History](../tests/test_history.py), [recovery](../tests/test_recovery.py) and [provider](../tests/test_providers.py) tests exercise turn budgets, replay and local CLI fixtures. Normal tests disable outbound model requests through the SDK. |
| Pydantic Evals | [Parity cases](../tests/test_parity.py) compare direct and agent effects including actor attribution. [Incident cases](../tests/test_practice.py) exercise a failing evaluation through the same dataset runner as `make evaluate`. Missing cases or broken evaluators must fail the run. |
| [Logfire and OpenTelemetry](https://pydantic.dev/docs/ai/integrations/logfire/) | [A local Logfire instance](../tests/test_instrumentation.py) records a real Pydantic AI run in memory. The test checks agent, chat and tool span relationships, usage, tool identity and omission of prompt, completion and tool payloads. |

## Fieldwork decisions to review

### Catalog and files

- Register a component once in React. Run `make export-catalog` and inspect both
  generated documents. Python trusts the packaged catalog. A client's capability
  declaration selects a compatible result and never authorizes a component or tool.
- Fieldwork uses the stateless MCP binding with a single self-contained
  `createSurface` per successful UI result. Keep text and structured content useful
  for clients without that catalog. `Snapshot.surface` also serves AG-UI state.
  Streaming surface patches and generic action dispatch would need their own tests.
- A renderer keeps a person's unsaved input in `useShared` under a name the gallery
  declares. Check that the meaning is accurate and that the value is safe to show
  the agent in every role that can see the block. The lint proves where state is
  held. It cannot prove that a value sent as too large was worth sending smaller.
- Decide whether an interaction belongs to a form discovered through `tools/list`
  or to a named catalog action. Check that the action is appropriate for every
  role that can see the block. Detached previews must not disclose private records.
  Review keyboard focus and scroll when a layout is reused or replaced.
- Use Pydantic v2 models or `TypeAdapter` for untrusted data. Preserve wire aliases
  and distinguish omitted values from nulls when that distinction matters. JSON
  Schema cannot express every model validator. Add cross-language fixtures for
  those rules and review older saved workbenches before changing defaults.
  The 4 MiB file limit is a browser resource limit.

### Effects and authorization

- Preserve JSON Schema references when listing FastMCP tools. Fieldwork clients
  resolve local `$defs`. Check complete arguments against the advertised schema,
  including its references, when introducing a client or adapter.
- Keep tool names stable. When changing registry text or row keys, exercise
  [previously saved conditions](../tests/test_registry_rules.py) through discovery
  and the clock. Preserve approvals, group thresholds and reported rows.
- Review the actual effect behind each FastMCP tool, including nested callbacks
  and external writes. A read-only hint describes behaviour. It grants no authority.
  The registry and syntax checks cannot prove that a callback is side-effect free.
- Enforce scope, actor, approval, version and idempotency in the transaction.
  Accept an older workspace revision only when the operation checks the exact
  reviewed record or transition under the same lock. Review stale forms,
  interrupted replies, duplicate submissions and role changes in another tab.
- Keep conversation history, workspace mutations and drafts distinct. Consider
  what a person sees after a partial failure. A successful run can contain a
  failed tool. Origin checks protect a browser transport. Deployment still needs
  authentication, isolation and an explicit list of trusted origins.

### Agents, evaluation and telemetry

- Use typed dependencies, the scoped MCP capability and SDK conversation and step
  stores. Bound each run with `UsageLimits`. Choose a budget for the work and
  account for prior usage on resumed conversations. Review which instructions,
  history and tools an unattended or restricted agent actually receives.
- Use `FunctionModel` or a local executable fixture for deterministic tests.
  Only opt into a live model deliberately after reviewing data disclosure, cost
  and the provider's terms. A scripted run cannot establish live model quality.
- Give each Pydantic Evals case its own state. Assert observable effects, evidence,
  ordering and failure handling. Inspect representative answers for clarity,
  grounding and whether the user can tell a draft from an approval. Review
  wording heuristics and the choice of cases with people who perform the task.
- Logfire is a development dependency. Keep tests local, disable separate OTLP
  exporters, and flush and shut down the test instance. Before enabling any live
  export, review consent, destination, access, retention, sampling and cost.
  Inspect exception messages, custom attributes, identifiers and baggage separately.
  Disabled message content alone cannot guarantee that arbitrary exceptions are safe.
