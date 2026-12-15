SHELL := /usr/bin/env bash
.DEFAULT_GOAL := help

UV ?= uv
PNPM ?= pnpm
HYPRAGENT := $(UV) run --locked hypragent
CASE ?= workspace-navigation
PYTEST_ARGS ?=
COMMIT_BASE ?=

.PHONY: rehearse rehearse-ux rehearse-access evaluate-apps evaluate study study-report help sync api demo reset-demo web hooks fmt test check gate-full check-commits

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

hooks: ## Sync and activate managed git hooks (.githooks/)
	$(HYPRAGENT) hooks sync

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
generate-contract: ## Refresh MCP, snapshot and catalog metadata shared by the console
	$(UV) run --locked python -m agent_core.export_contract

fmt: ## Auto-format source and Markdown files
	$(UV) run ruff format .
	$(UV) run ruff check --fix .
	$(PNPM) --dir agent-web run fmt
	$(UV) run rumdl fmt .

test: ## Run test suite (override via PYTEST_ARGS="-k ...")
	$(UV) run pytest $(PYTEST_ARGS)
	$(PNPM) --dir agent-web test

check-commits: ## Validate commits since merge-base with target branch
	$(HYPRAGENT) commits check --range $(if $(COMMIT_BASE),--base "$(COMMIT_BASE)")

check: ## Run full Stage 1 verification gate
	$(HYPRAGENT) gate

gate-full: ## Run full Stages 0-4 verification pipeline
	mkdir -p .agent-core/evidence
	$(HYPRAGENT) gate --full --report .agent-core/evidence/gate.json
