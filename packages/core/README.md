# @pentad/core

The rules, as pure TypeScript with no I/O, no clock and no dependencies. Everything here can be tested in plain Node in
milliseconds (`make test-core`), and the same code runs in the Worker and the app.

| File | Rule | Spec |
| --- | --- | --- |
| `src/rules.ts` | `config/trading.json` to exact limits and sizing rules; a missing value is an error | `docs/30-engine-spec.md` section 10 |
| `src/sizing.ts` | notional, limit price, quantity, maximum cost, stop price, order terms | `docs/30-engine-spec.md` section 7 |
| `src/risk.ts` | the five risk checks, each with its value and, when it fails, its title and sentence | `docs/33-risk-gate.md` section 1 |
| `src/days.ts` | the London date, and which close the daily loss is measured from | `docs/33-risk-gate.md` section 1 |
| `src/prechecks.ts` | the checks before a proposal exists | `docs/33-risk-gate.md` section 2 |
| `src/grading.ts` | Right, Wrong or Open for a call or a check, when a call is opened, the hit rate | `docs/34-journal-and-scorecard.md` section 3 |
| `src/scorecard.ts` | since start, drawdown, the buy-and-hold basket | `docs/34-journal-and-scorecard.md` section 2 |
| `src/decimal.ts` | decimal text to BigInt units of 1e-9 and back, for prices and quantities | `docs/46-database.md` section 1 |
| `src/indicators.ts` | which closes a run may read (`asOf`, stale bars, a coin's day), rolling sums, the average line | `docs/30-engine-spec.md` section 3 |
| `src/technicals.ts` | the 200-day trend check and its sentence | `docs/30-engine-spec.md` section 3 |
| `src/signals.ts` | a score or news labels to a signal and its label | `docs/30-engine-spec.md` section 4 |
| `src/candidates.ts` | the chase guard, eligibility, the score, the manager's shortlist | `docs/30-engine-spec.md` section 5 |
| `src/manager.ts` | what each of the manager's decisions may become | `docs/30-engine-spec.md` section 6 |
| `src/discover.ts` | movers, sector trends, search | `docs/30-engine-spec.md` ENG-013 |
| `src/replay.ts` | the code-only replay: point-in-time history, the fill model, the day loop, the check that the books balance | `docs/30-engine-spec.md` section 9 |
| `src/replay-report.ts` | the replay's report, with its comparison tables and notes | `docs/30-engine-spec.md` section 9 |
| `src/format.ts` | money, percentages, weights, the investment mix, points ahead | `docs/10-product-spec.md` APP-008 |
| `src/right-pct.ts` | how often something was right, in whole percent | `docs/10-product-spec.md` APP-243 |

`test/mockup-numbers.test.ts` holds the Owner's mockup to account: every figure on screens 01, 03, 04, 15, 16, 17, 18 and
20 that a rule produces is asserted there. `format.ts` is still the pack's
worked example: the build finishes it and adds validators and the rest, in the same style
(integers for money, table tests with both sides of every boundary).

Tests use Node's built-in runner and Node's own TypeScript support, so there is nothing to install. Keep the syntax
erasable (no enums, no parameter properties): `tsconfig.base.json` enforces it.
