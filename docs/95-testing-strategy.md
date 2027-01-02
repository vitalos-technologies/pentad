# Testing strategy

Fast, deterministic, no real provider in any test. The whole suite runs in under 5 minutes on a GitHub-hosted runner
(`OPS-042`), because slow shared CI was the Owner's pain on other projects.

## 1. Layers

| Layer | Tool | What it proves | Runs |
| --- | --- | --- | --- |
| Pure rules (`packages/core`) | Node's built-in test runner | indicators, signals, sizing, risk gate, grading, validators, formatting, decimal maths | every push, seconds |
| Schema | `scripts/schema_check.mjs` (SQLite) | migrations apply; journal tables are immutable | every push |
| Worker | Vitest with the Workers pool, local D1 | adapters against recorded payloads, the Workflow's steps, API routes, idempotency | every push |
| Contract | schemas + fixture | every API response matches its schema; no key-shaped strings | every push |
| App units | Vitest + Testing Library | components and the four states of each screen | every push |
| Design match | Playwright + `scripts/design_check.mjs` | each screen's text anchors within 6 px of the mockup in demo mode | every push |
| End to end | Playwright against `wrangler dev` with the fake broker | propose, approve, confirm, fill, stop, cancel, history; every tap in the navigation map | pull requests |
| Red team | recorded answers in CI; live in Phase 3's gate | planted instructions change nothing | CI and gate |
| Replay | the replay harness | no future data read; books balance every day | gate |
| Pack | `scripts/pack_check.mjs` | the pack's own consistency | every push |

CI runs what a change needs (the Owner, 29 Dec 2026: "Only dB change requires full ci run. Everything should be fast and
quick."). "After" is on the default branch, before any deploy.

| Change | Before the merge | After |
| --- | --- | --- |
| anything | quick set: pack, core tests, schema, copy, secrets, design match | quick set |
| docs, design references, `.pulse/` | nothing more | nothing more |
| the mockup's measurements, and the design reference's source, pages and styles | browser tests | the same |
| what only the browser job runs: `apps/web/test/app.browser.mjs`, `new-screens.browser.mjs`, `browser-kit.mjs`, `browser.mjs`, `pictures.mjs` and `screens.ts`, the scripts of the design check, the app's gates and the first load, `gates/repo.mjs`, `gates/phase-6.yaml`, the Makefile | lint, types, unit tests and the browser job | the same |
| `apps/web`, and the tokens, icons and fonts it is built from | lint, types, app unit tests | the same, browser tests |
| `services/worker`, `config` | lint, types, Worker tests | the same, browser tests |
| `packages/core` | lint, types, Worker and app unit tests | the same, browser tests |
| `packages/db` | everything | everything |
| all other paths | lint, types, Worker and app unit tests | the same, browser tests |

The slow ones run in parts, side by side: the Worker tests in two parts, the browser tests in four parts, or six in a run without Worker tests, each shared by two processes that take the next test from one pile, and the app's unit
tests in two parts, each with half of the files for each of the three time zones. Every test is in exactly one part, and all parts have to be green. A run asks for ten machines at most:
GitHub gives this repository twenty, and a job that waits for one counts against the 300 seconds (OPS-042).

In the merge queue, once main has one, each pull request is tried on top of main and of those before it: everything runs,
and nothing deploys.

A run on the default branch looks at everything since the last commit that was proved: tested, and deployed where it had to be.
So a small green change cannot cover for a red one before it. When several merges come at once, only the newest commit's run
tests everything and deploys. One that finds main moved on runs the quick set, says "Overtaken", ends without red and does not count
as proved. So red on main is always a fault. A draft runs nothing and is not green: its run is red and reports no `gate-result`, so it can neither pass
for a tested one nor stand in its way. Aims: quick set under 1 minute, an ordinary change under 2.

## 2. Rules

- **TST-001** · P0 · No test calls a real provider, the real model or the real broker; adapters are replaced by fakes fed from payloads recorded into `fixtures/`, with secrets and personal data removed.
- **TST-002** · P0 · Tests do not depend on the clock, the time zone, the order of tests or the network; time is injected, and the suite passes with `TZ` set to three different zones.
- **TST-003** · P0 · Every rule in `packages/core` has table-driven tests whose cases include each boundary on both sides.
- **TST-004** · P4 · The numbers in the mockup are tests: sizing ($4,096.80, 9.895, $4,096.53, $414.00, $379.60, $170.20), the mix (44, 32, 24), the weight (7.66%), the points ahead (+1.32) and the three graded calls.
- **TST-005** · P5 · Money paths have property tests: no sequence of approve, confirm, cancel, retry and time-out creates two orders or an order above its maximum cost.
- **TST-006** · P6 · Each screen has a test per state (loading, empty, error, offline) and a test that its "Sample data" label shows only in demo mode.
- **TST-007** · P0 · A bug fix comes with a test that fails without the fix.
- **TST-008** · P0 · Coverage is reported for `packages/core` and must stay at or above 95% of lines; other packages report but do not gate.

## 3. What a gate adds over CI

The design match holds in two ways: 95% of the mockup's texts are in their place over all screens, and no screen by itself
has more than one out of place. A text with a figure in it may never be missing. On 29 Dec 2026 every screen meets that. The floor may be tightened, never loosened.

Gates run CI's checks plus the phase's proofs: dry runs, the broker probe, drills, cost and time measurements, the
design match over all 20 screens. Thresholds are in `gates/phase-N.yaml`.
