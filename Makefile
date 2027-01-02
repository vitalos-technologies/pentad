# Pentad. `make help` lists the targets. Targets marked (now) work on a fresh clone with Node 22 and no install; the
# rest need `make setup` once.
.PHONY: help setup hook dev seed-local test test-core test-scripts test-worker test-web test-web-unit test-browser audit lint lint-coverage lint-eslint lint-types lint-copy lint-secrets pack-check gen-completion schema-check design-build design-check design-reference design-app e2e gate

help:
	@echo "no install: pack-check  test-core  test-scripts  schema-check  lint-copy  lint-secrets  design-build  gen-completion"
	@echo "installed:  setup  dev  lint  test-worker  test-web  design-check  test (all of them)"
	@echo "gates:  make gate PHASE=n"

setup: ## install dependencies, exactly as the lockfile has them
	pnpm install --frozen-lockfile
	@$(MAKE) --no-print-directory hook

hook: ## the secrets scan before every push. The one file is copied: a setting that points at the folder would run whatever hooks a branch brings, also a stranger's
	@git config --unset core.hooksPath '^\.githooks$$' || true
	@hooks="$$(git rev-parse --git-common-dir)/hooks" && mkdir -p "$$hooks" && cp .githooks/pre-push "$$hooks/pre-push" && chmod 755 "$$hooks/pre-push"

dev: seed-local ## the app and the Worker on this machine, with the demo data and no sign-in: http://localhost:8787
	pnpm --filter @pentad/web run build
	pnpm --filter @pentad/worker exec wrangler dev

seed-local: ## a local database with the migrations and the sample data
	cd services/worker && pnpm exec wrangler d1 migrations apply DB --local && node ../../packages/db/seed.mjs local > .wrangler/seed.sql && pnpm exec wrangler d1 execute DB --local --file .wrangler/seed.sql

pack-check: ## (now) the pack's own consistency
	node scripts/pack_check.mjs

gen-completion: ## (now) rewrite COMPLETION.md from the specs
	node scripts/gen_completion.mjs

test-core: ## (now) the rules, including the mockup's numbers: three time zones, 95% of lines covered
	node scripts/test_core.mjs

test-scripts: ## (now) the repository's own scripts
	node --test "scripts/test/*.test.mjs"

schema-check: ## (now) migrations apply; journal tables are immutable
	node scripts/schema_check.mjs

lint-copy: ## (now) banned words in copy
	node scripts/lint_copy.mjs

design-build: ## (now) rebuild design/reference and design/tokens.css
	node design/reference/build.mjs

design-check: ## text positions against the mockup: the reference's 20 screens, then the app's own (named in apps/web/package.json)
	@$(MAKE) --no-print-directory -j2 --output-sync=target design-reference design-app

design-reference:
	node scripts/design_check.mjs

design-app:
	pnpm --filter @pentad/web run test:design

lint: ## eslint and tsc across the workspaces
	@$(MAKE) --no-print-directory -j3 --output-sync=target lint-coverage lint-eslint lint-types

lint-coverage:
	node scripts/lint_coverage.mjs

lint-eslint:
	pnpm exec eslint .

lint-types:
	pnpm -r --if-present run typecheck

lint-secrets: ## (now) key-shaped strings in the working tree and in the whole history
	node scripts/lint_secrets.mjs

test-worker: ## Worker tests in the Workers runtime, then those in plain Node
	cd services/worker && pnpm exec vitest run $(if $(HALF),--shard=$(HALF))
	$(if $(filter-out 1/%,$(HALF)),,pnpm --filter @pentad/worker run test:node)

test-web: test-web-unit test-browser ## all of the app's tests

test-web-unit: ## the app's unit tests, in three time zones; HALF=1/2 or 2/2 for half of them. One half is slower, so the middle zone takes the other one
	$(if $(HALF),SHARD=--shard=$(HALF) OTHER=--shard=$(if $(filter 1/2,$(HALF)),2/2,1/2) )pnpm --filter @pentad/web run test

test-browser: ## the built app in a browser; HALF=1/2 for a part of it
	$(if $(HALF),HALF=$(HALF) )pnpm --filter @pentad/web run test:browser

audit: ## known holes in dependencies, high or worse
	pnpm audit --audit-level high
	npm audit --prefix scripts/care --audit-level=high

e2e: ## Playwright against wrangler dev with the fake broker (Phase 5)
	pnpm --filter @pentad/web run e2e

test: pack-check test-core test-scripts schema-check lint-copy lint-secrets lint test-worker test-web design-check ## everything CI runs

gate: ## make gate PHASE=n
	@test -n "$(PHASE)" || (echo "usage: make gate PHASE=n" && exit 2)
	node gates/gate.mjs $(PHASE)
