# Phases and gates

Twelve phases, 0 to 11. Each ends with `make gate PHASE=n`, which runs `gates/phase-n.yaml`. A gate's thresholds are never
lowered by the build agent. The checklist for each phase is in `COMPLETION.md`, generated from the requirement lines in
the specs (the `P<n>` in each line is its phase). Two phases end at an Owner stop.

An Owner stop passes only on his own "go": a comment he wrote himself, not through a session, on the needs-you issue whose
title names the phase and the report, with nothing in it but "go" or "yes", unchanged since, and newer than the commit that the
report's evidence line names.

Working rule for every phase: build against fakes and recorded payloads first, then against the real provider; never
block on a key (`CLAUDE.md` section 2, step 7).

## Phase 0: Foundations

**Goal.** A clean repo that builds, tests and deploys, private behind Access, with the Today screen showing the mockup's
sample data on a phone.

**Builds.** Workspaces and tooling; CI; the Worker with `/api/health`; D1 and R2 for preview and production; the first
migration; Access; the app shell, tokens, fonts, header, bottom bar and Today from the demo fixture; the care kit and
Pulse; the pack check in CI.

**Gate.** Pack check; lint, types, unit tests; schema test (journal immutability); health check on preview; Access
blocks an unauthenticated request; Today matches the mockup's text positions within 6 px; CI under 5 minutes; no secret
in the repo; the provider facts marked "P0" re-checked.

**Needs from the Owner.** The day-0 list in `KICKOFF.md`.

## Phase 1: Data

**Goal.** Every source flowing into D1 and R2, inside its allowance, with the universe built.

**Builds.** Adapters and fakes for Alpaca data and news, Finnhub, SEC EDGAR, CoinGecko; the budgeter; raw storage; the
universe build; the price backfill; the Workflow skeleton with the collect steps; `job_runs`.

**Gate.** Universe has the configured sizes and no excluded kind; 200-day history present for at least 95% of members;
a full collect run completes inside every provider allowance with zero dropped calls; point-in-time test passes;
provider-down drills degrade as specified; facts marked "P1" re-checked.

## Phase 2: Technicals, Discover and replay

**Goal.** The code-only half of the product works end to end and can be replayed.

**Builds.** Indicators and the Technicals signal; the watchlist; Discover's data (sectors, movers, search); the replay
harness with its fill model; the first replay report.

**Gate.** Indicator tests against hand-worked fixtures; Technicals on every member; the replay reads no future data;
the replay report exists and reconciles (cash + positions = equity every day).

## Phase 3: Research agents

**Goal.** Fundamentals and Sentiment verdicts that are validated, safe and inside the budget.

**Builds.** Fact sheet builders; the model client; prompts v1; validators; carry-forward; the red-team set; the cost
meter; a dry run over the whole universe.

**Gate.** Validator table tests (40 or more cases); red-team set passes live (25 or more items); dry run covers at
least 95% of names with a verdict or a recorded reason; dry-run cost at or under $1.00; run time at or under
20 minutes; model ids and prices confirmed.

## Phase 4: Manager, risk gate and journal (Owner stop)

**Goal.** Proposals and blocks appear, every row is locked, and the Owner can read a replay report and say go or no-go.

**Builds.** Candidates and shortlist; the manager and its checks; sizing; the risk gate and pre-checks; the journal
triggers, views and daily manifest; grading; equity snapshots; the Phase 4 report.

**Gate.** Sizing reproduces the mockup's figures; risk gate table tests (60 or more cases); journal immutability and
manifest chain verified; grading reproduces the mockup's three rows; ten consecutive dry runs publish without a rule
breach; the report is written.

**The dry runs.** No broker is connected before the go, so these practice evenings run in production on real data with a pretend
account: $100,000 in cash and nothing held (`services/worker/src/run/dry-run.ts`, ADR-020). One counts when it published on the
manager's answer with every proposal within the rules, the number of new trades a day among them; ten days in a row are needed
(`gate:dry-runs`). An evening that never began breaks the row. All ten ran under the same settings, and those are this repository's when
the Owner decides: a change of a rule, a limit, a prompt, a model or a source begins the row again, and a new list of names does not. If none of the ten proposed
anything, no rule was tried and the gate goes on waiting. An evening whose news could not be read whole counts as well: that it buys nothing new is the rule at work (ADR-023), it is marked as incomplete, and the report names it. Their proposals carry the mode "dry": the screens leave them out, and none can be confirmed or ordered. Each evening
writes the Phase 4 report anew, `reports/phase-4/<date>.md` in R2 (ADR-013: never here), about the evenings under that evening's own settings alone, as the gate counts them, with the days of any others named at the top: how the evenings ended, what the limits
said, what each agent cost, what the proposals that passed would have come to against buy and hold, and the newest replay in words,
with the daily loss limit at 2%, 3% and 4% side by side. It also counts, from the stored labels, how many "+" of Sentiment a stricter
count of stories told together would have taken away, and which names could then not have been bought (ADR-022). In it, and by itself as `reports/practice/<date>.md`, is every proposal so far with
its checks and what the price did after, what was dropped, the cost and what was missing. Beside it, `reports/practice/<date>-for-review.md` is a version
without prices, to be passed on: no price, limit, stop, quantity or amount of money but the AI's cost. A place is left for what the build wants
the Owner to know before a yes, which is written by hand. For the replay's part, run one first (`docs/80-runbook.md`). The dry
run of Phase 3 stops at the manager's answer and is none of them.

**The dress rehearsal.** `pnpm run gate:rehearsal` plays two practice evenings and ten with the pretend broker in about ten minutes, on
invented data and through the Worker's own crons, Workflows and routes: a split, a dividend, a half day, Christmas and New Year, a part
fill, an outage, Stop and Resume. The gate runs it; run it by hand before the first practice evening too. The Worker's
usual tests play the two practice evenings alone, so a pull request whose rules let them propose nothing is red.

**Stop.** Open `Needs you: Phase 4 report, go or no-go`. Carry on with Phases 5 and 6 against the fake broker while
waiting; nothing reaches Alpaca paper for orders until the Owner says go. Today may show the balance of the paper account before that: the Owner has
said yes to the look, which is read on the side and no part of the broker (ADR-041).

## Phase 5: Alpaca paper pipeline

**Goal.** Approve, confirm, order, fill, stop, reconcile, cancel and history, on the paper account.

**Builds.** The broker adapter and fake; the approve and confirm routes; order polling; stops and the keeper;
reconciliation; the kill switch; the broker probe; and the trading screens in their mockup form, because the end-to-end
test drives them: 13 Agents (for the stop button), 15 Proposals, 16 Risk review, 17 Review order, 18 Order status,
19 Order history.

**Gate.** The probe report covers every order case; duplicate-send test; two-taps-at-once test; reconcile to the cent
over 5 trading days of paper activity; every filled buy had a resting stop within a minute; a kill-switch test; zero
orders outside the gate.

## Phase 6: The app

**Goal.** All 20 screens on real data, matching the mockup.

**Builds.** The screens not yet built (Today came in Phase 0, the trading screens in Phase 5), the four states of every
screen, routing per `design/navigation.md`, demo and live data sources, and the design match across all 20.

**Gate.** Each screen's text anchors within 6 px of the mockup in demo mode (`make design-check`); every tap in the
navigation map works; accessibility checks; first-load JavaScript at or under 170 KB gzip; no dead control; copy lint.

## Phase 7: Alerts and phone approvals

**Goal.** The phone tells the Owner when something needs him, and nothing else.

**Builds.** Web Push; price alerts; reminders; the notifications centre; Market news and Calendar on live data.

**Gate.** Each kind in `docs/62-alerts-and-notifications.md` delivered once to the Owner's phone in a scripted test;
crossing logic tests; no duplicate in 1,000 replays of the same event; iPhone install path checked.

## Phase 8: Ops

**Goal.** It runs unattended and says so when it cannot.

**Builds.** Monitoring and alerts; the daily export and a restore test; the weekly report; the runbook; the drills.

**Gate.** Kill-switch drill; restore drill; provider-down drill; a missed-run alert arrives within 30 minutes; the
journal chain verifies; 5 unattended runs in a row complete. (30 Dec 2026: an evening whose first try for prices failed and that got
every price by itself on a later try is complete, and counts.)

## Phase 9: Paper launch

**Goal.** The trial starts with the rules frozen.

**Builds.** The trial baseline; the benchmark basket; the frozen protocol; the weekly report with the go-live table.

**Gate.** Baseline stored; the weekly report produced; every go-live condition has a measured value, which is at the second
Saturday at the earliest, because the hit rate needs a final grade and that takes five sessions. Then the gate
is re-run weekly as a report, not a blocker.

**Owner.** Told that the trial has started and when the first report lands. No decision needed.

## Phase 10: Live gate (Owner stop)

**Goal.** A live-readiness report the Owner can decide on.

**Builds.** The report; the live caps; the prepared, untriggered switch to live.

**Gate.** All eight go-live conditions met in one segment; the report written; the live switch reviewed and still off; the
Owner's own "go" on the report's issue.

**Stop.** Open `Needs you: Phase 10 live readiness report`. Live trading starts only by the Owner's own actions
(`docs/55-evaluation-protocol.md` section 5).

## Phase 11: Thirty more screens

**Goal.** The Owner can follow every figure back to the record it comes from (ADR-026).

**Builds.** Each screen loaded when it is opened; one list for everything that is rows by day; screens 21 to 50 and what the first 20 gain
(`docs/10-product-spec.md` section 4b). Those that the practice evenings need come first: Research centre, Agent report and Decision
journal, then Risk dashboard, Position protection and Reconciliation, so that they are there when the paper account is connected. That is
the order of the work and no condition: nothing in Phases 4 to 10 waits for a screen of this phase.

**Gate.** All 30 new screens, counted by themselves, while Phase 6 keeps its 20: each screen's own test, its four states among them; every link leads somewhere; accessibility checks; the first load inside its
budget; copy lint; the figures of money agree with the journal on real paper records, with at least 5 compared nights in the
last 14 days and no difference on any of them (ADR-028); the Owner has looked at the pictures or the screens.

## Phase 13: The Intelligence Engine

**Goal.** The Owner sees what happens around each name, why it matters, what changed and how the market took it, from sources that are free and allowed (ADR-037, `docs/36-intelligence.md`).

**Builds.** In this order, each part live by itself: collecting (GDELT, SEC, the offices, the calendar), then stories and readings, the analyst and alerts, the screens, and portfolio A and B beside each other. Nothing of
the daily run waits for it or changes with it.

**Gate.** Every test of the engine; the matches that count are right in at least 95% of a sample marked by hand; every source that is on has answered in production for seven days; the first load inside its budget; copy
lint; the Owner has looked at the screens.

## Order and parallel work

Phases 0 to 4 are in order. From the Phase 4 stop, Phases 5 and 6 may run side by side (against the fake broker until
the go), then 7 and 8 side by side. Phase 9 needs 5 to 8 green. Phase 10 needs the trial.
Phase 11 runs beside 7 to 10, and none of them waits for it. So does Phase 13, beside 4 to 11. Number 12 is kept for work that isn't merged yet.
