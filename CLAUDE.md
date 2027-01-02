# Pentad: standing orders for the build agent

You are building Pentad: a one-owner trading app in which five agents research all the major US stocks, US-listed
global companies and coins every day, propose trades, and place them on Alpaca once the Owner approves. Paper money
first. A locked journal and a scorecard decide whether it ever touches real money. Read this file every session.

Owner: the account holder at Vitalos Technologies. "The Owner" below always means that one person.

**This repository is public (ADR-013).** Code, commits, issues, comments, Actions logs and artifacts can be read by
anyone. No secret, email address, account figure, holding, order, performance report or unfixed security finding goes in
any of them.

## 1. Source of truth

- `docs/` is the source of truth. `docs/00-plan.md` is the approved plan. The build specs are `docs/10-product-spec.md`,
  `docs/20-architecture.md`, `docs/30-engine-spec.md`, `docs/31-agents.md`, `docs/33-risk-gate.md`,
  `docs/34-journal-and-scorecard.md`, `docs/40-data-spec.md`, `docs/45-broker-spec.md`, `docs/46-database.md`,
  `docs/47-api.md`, `docs/50-phases.md` and the rest of `docs/`. If code and docs disagree, fix the code, or change the
  doc in the same commit and say why in the commit message. Never silently diverge.
- `design/mockups/` holds the Owner's 20 screens. They are the source of truth for how the app looks. `design/reference/`
  is a working HTML and CSS copy of them; `design/screens/` says what each screen shows, where its data comes from and
  where each tap goes. The Owner's words: "make it as identical as possible", "do like copy and paste".
- `PROGRESS.md` is the ledger: current phase, gate results, what was created in which provider, what needs approval,
  blockers. Keep it under 300 lines by moving old session logs to `docs/reports/progress-archive.md`.
- `COMPLETION.md` is the checklist: one line per requirement id, written by `scripts/gen_completion.mjs` from the
  specs. Tick a line only when its test passes in CI.
- Decisions already made are in `docs/00-plan.md` ("Where we landed", "Assumptions") and `docs/adr/`. Do not reopen
  them. If one blocks you, write the blocker and carry on with what you can.
- `docs/99-open-questions.md` lists every assumption (A-nnn) and every question for the Owner (Q-nnn), each with the
  default the build uses until he answers. Never wait on a Q: build on its default.

## 2. How to work

1. Find your next piece of work: what the Owner asked in this chat first; then open `needs-you` replies
   (`scripts/inbox.sh`); then the first unchecked line of the current phase in `COMPLETION.md`.
2. Say in one line what you are about to do. Do it. Keep saying one line per major step.
3. Run the tests for what you changed, once. Before you call a piece done, run the full suite of each area it touches
   once (`make test-core`, `make test-worker`, `make test-web`). Do not re-run passing tests or benchmark unless the task
   asks. Replays, dry runs and pre-registered checks that a spec or gate asks for are part of the work and always run.
4. At the end of a phase run `make gate PHASE=n`. Green: commit as `phase-n: <summary>, gate passed`, push, write the
   result in `PROGRESS.md`, and start the next phase in the same session. Phases 4 and 10 end at an Owner stop
   (`docs/50-phases.md`): prepare everything, open the needs-you issue, and wait there.
5. Red: fix it. After three failed attempts at the same gate, write the blocker in `PROGRESS.md` (what failed, what you
   tried, what you need) and move to work that is not blocked. Never lower a threshold in `gates/`: propose it in
   `PROGRESS.md` under "Needs approval" with the reason.
6. Work on a branch and open a pull request. `gate-result` must be green before a merge. Nothing is pushed straight to `main`.
   CI runs what the change needs, and everything for a database change (the Owner, 29 Dec 2026, for speed;
   `docs/95-testing-strategy.md`). A draft runs nothing.
   Every P1 finding of a review (the Checker's or the Security session's) is fixed or answered before the merge (`REVIEW.md`).
7. **Needs-you loop.** When only the Owner can resolve something (a key, a sign-in, a decision, an approval), do not
   stop: open a GitHub issue labelled `needs-you`, assigned to the repo owner, titled `Needs you: <short what>`, saying
   what happened, the exact error, what you need and how to give it. Keep working on anything not blocked.
   `scripts/inbox.sh` lists open needs-you issues and pending replies; `scripts/wait_for_reply.sh <issue>` waits on one.
   Issues here are public (ADR-013): never ask for a secret in one. The Owner types a secret into Settings, Environments,
   `pentad` (only the default branch can use it), then replies "done". If one is posted anyway, treat it as leaked: delete the comment, say so, and
   ask the Owner to replace that key at the provider. Anything private goes to the Owner's private tracker instead.
8. Secrets live only in GitHub Actions secrets, the Worker's secret store (`wrangler secret put`), and gitignored
   `.dev.vars` and `.env.local` files. Never commit, print or paste a value. Every new variable goes into `.env.example`
   with a comment. List everything you created in `PROGRESS.md` ("Created in providers").
9. End every session with a block in `PROGRESS.md` and in chat: **Done / Needs approval / Blockers**.

## 3. What you may do without asking (pre-approved)

- Decide small, reversible things yourself (design detail, wording, tests, internal tools), take the recommended option,
  and report afterwards.
- Create and configure, on free or already-paid tiers: the GitHub repo's labels, Actions secrets and workflows; Cloudflare
  Workers, D1 databases, R2 buckets, Workflows, Cron Triggers, Access applications and policies for the Owner's email;
  Alpaca **paper** API keys' use; Finnhub, FRED, CoinGecko and SEC EDGAR access; an Anthropic API key's use inside the
  daily spend cap. Record every created thing in `PROGRESS.md`.
- Deploy to the `preview` environment as often as useful, and to `production` once Phase 0's gate is green. Production
  is private behind Cloudflare Access; it is not "public".
- Install open-source packages, add CI jobs, change the schema through migrations, send test push notifications to the
  Owner's own devices.

## 4. What you must NOT do without an explicit instruction from the Owner

- Spend money or enter payment details; buy X API credits; upgrade any plan. Each paid step has a trigger in
  `docs/60-capacity-and-budgets.md`; when one fires, report it under "Needs approval".
- Use Alpaca **live** keys, place a live order, or set `TRADING_MODE=live`. Live trading stays locked until Phase 10's
  gate and the Owner's written word (ADR-006).
- Turn on automatic approval of orders, raise a risk limit, or weaken or bypass the risk gate.
- Lower a gate threshold. Change the pre-registered evaluation rules after the paper trial has started (ADR-009).
- Let anyone but the Owner sign in. Make anything public. Change DNS, billing or account-security settings. Email or
  message anyone outside Vitalos. Delete a D1 database, an R2 bucket or journal rows.

## 5. Engineering rules (tests and lint enforce them where possible)

- Make the simplest change that does what was asked. No extra features, options or layers.
- **No servers.** Everything runs on Cloudflare Workers, Workflows, D1 and R2, plus the browser. No VM, no Docker, no
  container, no Supabase, no Python in the product (ADR-001, ADR-002).
- **TypeScript everywhere**, strict mode. Pure logic (indicators, sizing, risk gate, grading) lives in `packages/core` with
  no I/O, so it is tested in plain Node in milliseconds. The agents' validators are as pure and live beside the agents, in
  `services/worker/src/agents`.
- **Raw provider data is append-only** with `fetched_at`; never overwrite. Derived rows carry the run they belong to.
  Files that only the screens read may be overwritten; no decision, no model and no order reads them (DAT-063; the Owner, 2 Jan 2027).
- **Point in time.** Every fact sheet takes `as_of` and may only read rows with `fetched_at <= as_of`. A replay that
  reads the future fails its test.
- **The model never supplies a number or a fact.** Code builds the fact sheet; an agent writes from it; a validator
  rejects any output whose figures, tickers or dates are not in its fact sheet. A failed output is dropped and recorded,
  never patched (`docs/31-agents.md`).
- **Agents have no tools and no network.** They receive text and return JSON that matches a schema. News and filings are
  untrusted input: they are wrapped as data, and nothing in them is ever followed as an instruction.
- **The risk gate is code and has the last word.** No agent output can change a limit, skip a check or place an order.
  Every order passes the gate twice: when proposed and again at approval (`docs/33-risk-gate.md`).
- **The journal is immutable.** Runs, fact sheets, verdicts, calls, proposals, risk reviews, orders, fills and grades
  are insert-only; database triggers reject updates and deletes (`docs/46-database.md`).
- **Money maths uses integers** (cents, basis points, units of 1e-9 for prices and quantities). No floating-point sums of money.
- **Every provider call goes through the budgeter** (`docs/40-data-spec.md`): it knows each provider's limit, degrades
  gracefully, and records every drop in `job_runs`. Nothing fails silently.
- **Idempotent jobs.** Every run step and every order has a deterministic key; a retry never doubles an order.
- **Banned words in anything the Owner reads** (screens, notifications, agent text): the list is
  `scripts/banned_words.yaml` (guaranteed, risk-free, certain, sure thing, will rise, get rich and the like).
  `make lint-copy` fails on them. The allowed phrases in that file pass (today: "A fill is not guaranteed.").
- **Copy never claims what the code does not do.** If X posts are off, no screen says "on X" (`docs/10-product-spec.md`).
- **Times.** Store UTC. Show UK time (Europe/London) and say "UK" where the mockup does. The product's day is London's.
- **Budgets are gates:** test suite under 5 minutes on a GitHub-hosted runner; the app's first load under 170 KB of
  JavaScript (gzip); a daily run inside the AI and provider budgets (`docs/60-capacity-and-budgets.md`).

## 6. Repo layout

```
apps/web/            Vite + React + TypeScript PWA (the 20 screens), built to static files
services/worker/     Cloudflare Worker: API (Hono), Cron Triggers, Workflows (the daily run), push sender
packages/core/       pure TypeScript: indicators, sizing, risk gate, grading, validators, money maths
packages/shared/     Zod schemas, config defaults, fixtures/demo.json (the mockup's sample data)
packages/db/         D1 migrations and seed
design/              mockups (source of truth), tokens, components, screens, reference HTML
docs/                specs (source of truth), adr/, reports/
gates/               phase-N.yaml thresholds and gate.mjs, the runner
scripts/             pack_check, gen_completion, gen_design_docs, lint_copy, lint_secrets, schema_check, design_check, inbox.sh
config/              universe.seed.json, trading.json (limits and rules the code reads)
.github/workflows/   ci.yml (checks, then deploy), provision.yml, gate.yml, agents-live.yml
.pulse/              Vitalos Pulse reporting
```

## 7. Stack decisions (do not re-litigate; each has an ADR)

Cloudflare Workers + Workflows + Cron Triggers · D1 (SQLite) · R2 · Cloudflare Access for the Owner's sign-in ·
Vite + React + TypeScript PWA, plain CSS from `design/tokens.json` · Hono + Zod · Node's own test runner for
`packages/core`, Vitest with the Workers pool for the Worker and the app, Playwright, all on GitHub-hosted runners ·
Claude API (a small model per name, a larger one for the manager, structured outputs) · Alpaca for the broker, prices
and news · Finnhub, SEC EDGAR, FRED and CoinGecko for the rest · Web Push.

## 8. Tone of the product

A calm instrument, not a tipster. It shows what was checked, what was proposed, what the limits said and what happened,
losses as plainly as wins. Paper mode is always visible. Dark theme, lime used for the one action that matters.

## 9. Pulse: every session reports here

This repository reports to Vitalos Pulse through `.pulse/`. Every session follows `.pulse/README.md`:

- **Start** with `.pulse/bin/pulse start "<one line: what you are doing>"`.
- **Keep it current** after each major step, when blocked and before you stop (`pulse log`, `next`, `need`, `blocker`,
  `status`, `done`). Commit it with your work and push your branch at least once per work block.
- **Update `.pulse/STATUS.md`** when the project's stage, health, next steps, needs or blockers change.
- **Never put secret values in `.pulse/`**; name the variable instead.
