SHELL := /usr/bin/env bash
.DEFAULT_GOAL := help

UV ?= uv
PNPM ?= pnpm
CASE ?= workspace-navigation
PYTEST_ARGS ?=
COMMIT_BASE ?= origin/main
GUARD_BASE ?= origin/main

.PHONY: rehearse rehearse-ux rehearse-access evaluate-apps evaluate study study-report help sync api demo reset-demo web hooks fmt test check guard gate-full check-commits export-catalog check-protocols lint-protocols

##@ General
help: ## Show available targets
	@awk 'BEGIN {FS = ":.*##"; printf "\n\033[1magent-core Makefile\033[0m\n"} \
		/^##@/ { printf "\n\033[1;36m%s\033[0m\n", substr($$0, 5) } \
		/^[a-zA-Z0-9_-]+:.*##/ { printf "  \033[36m%-15s\033[0m %s\n", $$1, $$2 } \
		END { printf "\n" }' $(MAKEFILE_LIST)

##@ Setup
sync: ## Sync dependencies
	$(UV) sync --locked
	$(PNPM) --dir agent-web install --frozen-lockfile

api: ## Run the loopback API with reload
	$(UV) run --locked uvicorn agent_core.api:app --host 127.0.0.1 --port 18888 --reload --reload-dir src

demo: ## Run the local scripted assistant on an isolated practice database
	AGENT_CORE_DATABASE=.agent-core/practice.sqlite3 AGENT_CORE_MODEL=demo $(MAKE) api

reset-demo: ## Restore the four practice records, preserving history and saved views
	AGENT_CORE_DATABASE=.agent-core/practice.sqlite3 $(UV) run --locked python -m agent_core.domain.reset_demo

web: ## Run the local development UI
	$(PNPM) --dir agent-web run dev --port 8888 --strictPort

hooks: ## Activate the commit message hook in .githooks/
	git config core.hooksPath .githooks

export-catalog: ## Export the React catalog and Pydantic workbench schema
	$(PNPM) --dir agent-web run export-catalog

##@ Practice
.PHONY: contracts rehearse-procurement behaviour workshop workshop-reference workshop-check workshop-demo
contracts: ## Run standalone fictional Purchasing on loopback port 18889
	$(UV) run --locked python -m agent_core.domain.contract_service .agent-core/contracts.sqlite3 18889

behaviour: ## Replay messy conversations with demo or named MODELS
	BEHAVIOUR_APP="$(APP)" PYDANTIC_AI_NO_BANNER=1 $(UV) run --locked python -m agent_core.behaviour $(MODELS)

workshop: ## Start or check your procurement adapter
	$(UV) run --locked python -m agent_core.workshop

workshop-check: ## Require a passing solution in the local workshop
	$(UV) run --locked python -m agent_core.workshop check

workshop-demo: workshop-check ## Run your adapter in a separate practice database
	AGENT_CORE_WORKSHOP=1 AGENT_CORE_DATABASE=.agent-core/workshop/practice.db AGENT_CORE_MODEL=demo $(MAKE) api

workshop-reference: ## Check the completed procurement adapter
	$(UV) run --locked python -m agent_core.workshop reference

##@ Evaluation
.PHONY: verify-ui
verify-ui: ## Verify one disposable browser flow with screenshots, trace and results
	$(UV) run --locked $(PNPM) --dir agent-web run rehearse --case "$(CASE)"

study: ## Start one isolated usability session (SESSION=1 through 5)
	@case "$(SESSION)" in [1-5]) ;; *) echo "Use make study SESSION=1 through SESSION=5"; exit 2;; esac
	AGENT_CORE_STUDY="$(SESSION)" $(UV) run --locked uvicorn agent_core.api:app --host 127.0.0.1 --port 18888

rehearse-procurement: ## Verify the three views, five renewal paths and replays
	$(UV) run --locked $(PNPM) --dir agent-web run rehearse --procurement

rehearse: ## Verify procurement, access review and five disposable payroll sessions
	$(UV) run --locked $(PNPM) --dir agent-web run rehearse

rehearse-ux: ## Check every built-in page and the editor at phone through desktop widths
	$(UV) run --locked $(PNPM) --dir agent-web run rehearse --ux

rehearse-access: ## Verify one departure in two Chromium tabs on a disposable database
	$(UV) run --locked $(PNPM) --dir agent-web run rehearse --access

evaluate-apps: ## Check registered practice conversations, tool calls and writes
	PYDANTIC_AI_NO_BANNER=1 $(UV) run --locked python -m agent_core.practice_checks

study-report: ## Show recorded outcomes and answers for the five sessions
	@$(UV) run --locked python -m agent_core.study_report

evaluate: ## Exercise the incident agent (MODELS defaults to demo)
	PYDANTIC_AI_NO_BANNER=1 $(UV) run --locked python -m agent_core.evaluation $(MODELS)

##@ Verify & Format
.PHONY: generate-contract
generate-contract: ## Refresh browser actions and snapshot keys from the server
	$(UV) run --locked python -m agent_core.export_contract

fmt: ## Auto-format source and Markdown files
	$(UV) run ruff format .
	$(UV) run ruff check --fix .
	$(PNPM) --dir agent-web run fmt
	$(UV) run rumdl fmt .

lint-protocols: ## Check Python SDK call sites, renderer action references and renderer state
	$(UV) run --locked python scripts/lint_protocols.py
	$(PNPM) --dir agent-web run lint:actions
	$(PNPM) --dir agent-web run lint:state

test: lint-protocols ## Run test suite (override via PYTEST_ARGS="-k ...")
	$(UV) run pytest $(PYTEST_ARGS)
	$(PNPM) --dir agent-web test

check-protocols: lint-protocols ## Check wire contracts and SDK conventions without live providers
	$(PNPM) --dir agent-web exec vitest run src/lib/contract.test.ts src/a2ui.test.ts src/portable.test.ts src/protocols.test.ts \
		src/Surface.test.tsx src/Access.test.tsx src/Conversation.test.tsx src/WireLog.test.tsx src/AskUserCard.test.tsx \
		src/catalog/state.test.tsx
	$(UV) run --locked pytest tests/test_a2ui.py tests/test_protocols.py tests/test_registry_rules.py tests/test_conventions.py \
		tests/test_console.py tests/test_levels.py tests/test_operations.py tests/test_parity.py \
		tests/test_instrumentation.py tests/test_providers.py tests/test_recovery.py tests/test_capabilities.py \
		tests/test_capabilities_interactive.py tests/test_shared_state.py \
		tests/test_domain.py::test_shared_contract_matches_registered_mcp_and_models tests/test_domain.py::test_every_tool_declares_one_level_and_the_content_agrees \
		tests/test_history.py::test_each_turn_gets_its_own_request_budget \
		tests/test_history.py::test_agent_resolves_a_selected_row_from_mcp_discovery \
		tests/test_automations.py::test_clock_sees_the_same_registry_rows_as_the_page \
		tests/test_automations.py::test_a_run_reads_reports_into_a_conversation_and_changes_nothing \
		tests/test_practice.py::test_pydantic_evals_reports_a_failing_incident_case

check-commits: ## Validate commit messages since COMMIT_BASE (default origin/main)
	$(UV) run --locked python scripts/commit_message.py "$(COMMIT_BASE)..HEAD"

guard: ## Compare structure and test integrity with GUARD_BASE (default origin/main)
	scripts/slop-guard.sh python check . --base "$(GUARD_BASE)"
	scripts/slop-guard.sh ts check . --base "$(GUARD_BASE)"

check: lint-protocols ## Run static checks, both test suites and the web build
	$(UV) run --locked ruff format --check .
	$(UV) run --locked ruff check .
	$(UV) run --locked ty check
	$(UV) run --locked deptry src
	$(UV) run --locked vulture
	$(UV) run --locked rumdl check .
	$(UV) run --locked pytest
	$(PNPM) --dir agent-web run fmt:check
	$(PNPM) --dir agent-web run lint
	$(PNPM) --dir agent-web run check
	$(PNPM) --dir agent-web run deadcode
	$(PNPM) --dir agent-web test
	$(PNPM) --dir agent-web run build
	git diff --check HEAD

gate-full: check guard ## Run check, Slop Guard and the scheduler model
	$(UV) run --locked python verification/claims.py
