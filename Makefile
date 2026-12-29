# Pentad. `make help` lists the targets. Targets marked (now) work on a fresh clone with Node 22 and no install.
.PHONY: help setup test test-core test-worker test-web lint lint-copy lint-secrets pack-check gen-completion schema-check design-build design-check e2e gate

help:
	@echo "now:    pack-check  test-core  schema-check  lint-copy  lint-secrets  design-build  gen-completion"
	@echo "phase0: setup  lint  test-worker  test-web  e2e  design-check"
	@echo "gates:  make gate PHASE=n"

setup: ## install dependencies (Phase 0 adds them)
	pnpm install --frozen-lockfile

pack-check: ## (now) the pack's own consistency
	node scripts/pack_check.mjs

gen-completion: ## (now) rewrite COMPLETION.md from the specs
	node scripts/gen_completion.mjs

test-core: ## (now) the rules, including the mockup's numbers
	node --test "packages/core/test/*.test.ts"

schema-check: ## (now) migrations apply; journal tables are immutable
	node scripts/schema_check.mjs

lint-copy: ## (now) banned words in copy
	node scripts/lint_copy.mjs

design-build: ## (now) rebuild design/reference and design/tokens.css
	node design/reference/build.mjs

design-check: ## text positions against the mockup; needs Playwright (Phase 0) and a URL (default: the reference)
	node scripts/design_check.mjs

lint: ## eslint and tsc across the workspaces (Phase 0)
	pnpm -r --if-present run lint && pnpm -r --if-present run typecheck

lint-secrets: ## (now) key-shaped strings in the working tree; Phase 0 adds a history scan beside it
	node scripts/lint_secrets.mjs

test-worker: ## Worker tests in the Workers pool (Phase 0)
	pnpm --filter @pentad/worker run test

test-web: ## app unit tests (Phase 0)
	pnpm --filter @pentad/web run test

e2e: ## Playwright against wrangler dev with the fake broker (Phase 5)
	pnpm --filter @pentad/web run e2e

test: pack-check test-core schema-check lint-copy test-worker test-web ## everything CI runs

gate: ## make gate PHASE=n
	@test -n "$(PHASE)" || (echo "usage: make gate PHASE=n" && exit 2)
	node gates/gate.mjs $(PHASE)
