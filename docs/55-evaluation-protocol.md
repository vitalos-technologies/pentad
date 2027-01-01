# Evaluation protocol: the paper trial and the live gate

Written before the trial so the result cannot bend the rules. Once Phase 9 starts, this page is frozen: a change needs
the Owner's word, an ADR, and it starts a new trial segment (ADR-009).

## 1. What is being tested

Whether Pentad, run exactly as specified, on paper, for 8 to 12 weeks:

1. works without breaking its own rules, and
2. does at least as well as buying the whole universe once and holding it.

It is not a test of whether the Owner should invest. That is his decision, and this is not financial advice.

## 2. Three kinds of evidence, in order of trust

| Evidence | What it can show | What it cannot |
| --- | --- | --- |
| Replay of the code-only rules on history (Phase 2, Phase 4) | the plumbing is right; the trend rule and the stops behave as specified | anything about the AI agents |
| Recorded-answer tests of the agents (Phase 3) | validators and safety hold | whether the verdicts are any good |
| Fresh paper days (Phase 9 onwards) | how the whole thing does on days no model has seen | an edge, in so short a time |

The AI agents are **not** replayed on past dates: a model may already know what happened next, so a historical test
would flatter them. They are judged only on days after the run.

## 3. Trial rules

Changed before the trial, 30 Dec 2026: a check that had nothing to judge is no longer graded (SCR-011). No condition for going live rests on it: they count calls.

- **EVL-001** · P9 · The trial starts on a recorded date with the Alpaca paper account reset to a recorded starting cash; rules, prompts, models, limits and data sources in force are stored as the trial's baseline.
  The baseline is `settingsOf(env)` (`services/worker/src/run/trial-settings.ts`), all six parts: with one left out, the first
  evening after the start begins a second segment.
- **EVL-002** · P9 · During the trial every order needs the Owner's approval; a proposal he skips is still graded.
- **EVL-003** · P9 · A change to a rule, prompt, model, limit or data source during the trial is journalled and starts a new segment; results are reported per segment and never blended.
  The evening compares `config/trading.json` without its remarks (keys that begin with "_"), the prompt version, both model ids, the rules' version and which providers are asked
  (`switched_off` in `config/providers.json`; not how often, and not FRED, whose dates only the Calendar shows) and the everyday names by which the news brake knows a company
  (`config/entities.json`; an entry for a name that came later carries its day as `added` and doesn't count, because a new list of names is no change of settings) with the newest segment, and begins a new one at the next US close (`services/worker/src/run/settings.ts`). A rule in code cannot be
  compared: whoever changes one that could change a call, an order or a grade raises `RULES.version` in `trial-settings.ts` beside it, with the reason. What
  the agents are given of a source is such a rule.
- **EVL-004** · P9 · The comparison with buy and hold charges Pentad's trades a cost of 5 basis points a side for shares and 25 for coins (`COST_MODEL_BPS`), because paper fills cost nothing.
- **EVL-005** · P9 · Grades are reviewed at 7, 14 and 30 days after each call in the weekly report, beside the 5-day final grade.

## 4. Go-live conditions (all must hold; defaults, Q-003)

| # | Condition | Threshold |
| --- | --- | --- |
| 1 | Length | at least 8 full weeks in one segment |
| 2 | Sample | at least 60 final grades (extend to 12 weeks if short) |
| 3 | Result | Pentad at or ahead of buy and hold after the cost model |
| 4 | Drawdown | no worse than -10%, and no more than 2 points worse than buy and hold's |
| 5 | Hit rate | 50% or better on final grades; calls let go for want of prices count with their last grade, or as wrong (`docs/34-journal-and-scorecard.md` section 3) |
| 6 | Discipline | zero orders outside the risk gate, zero duplicate orders, zero unexplained positions in the last 4 weeks |
| 7 | Reliability | at least 95% of scheduled runs complete or degraded-with-results; no run failed twice in a row |
| 8 | Spend | AI and data spend inside the budgets every week |

### How each is measured

Proposed by the build before the trial; the Owner sees it in the Phase 4 report. No threshold is touched. The code is
`packages/core/src/golive.ts` and `services/worker/src/pipeline/weekly.ts`. A condition that cannot be measured is not met,
and every limit is compared with the exact figure, never with a rounded one.

Only the running segment counts. The first one begins on the trial's recorded date (EVL-001): practice evenings before it, their
calls, runs, closes and spend are in nothing. A call counts in the segment in which it was opened. A name whose action was
already the same before the segment began is not opened again, and is not counted there until its action changes: opening it
afresh would grade the same view twice.

1. **Length.** From the segment's first close to the newest one: 56 days are 8 full weeks. After 84 days the answer is no,
   also when all the others hold.
2. **Sample.** Calls only. The three checks are graded for 150 names a night, so with them 60 would be reached on one evening.
3. **Result.** Both lines at the same newest close. Every fill in the account is charged by the cost model, stops and the Owner's own
   trades in Alpaca's app too, because what came of them is in Pentad's line. The charge comes off that day's return, as a part
   of what the account was worth at the close before. Buy and hold is not charged for its one purchase.
4. **Drawdown.** On the daily line without the cost model (SCR-003), and buy and hold's in the same way. Exactly -10% passes.
5. **Hit rate.** The calls of point 2, those let go for want of prices included.
6. **Discipline.** Over the last 28 days. *Outside the gate*: a buy or sale of Pentad's own that reached the broker without the
   Owner's confirmation and a check that passed whole at that moment; a stop needs none. *Duplicate*: more than one buy or sale at
   the broker for one proposal, by the broker's own order numbers; stops, and what replaces them, are not counted. An order that
   the Owner changes in Alpaca's own app gets a new number there and can count; the report lists the orders it counted. *Unexplained position*: a holding that
   differed from the journal in two finished comparisons running, which is what stops trading (RSK-022); each question about
   something done outside Pentad for as long as the Owner has not answered it; and each one answered with "No".
7. **Reliability.** Every London day since the segment began is a scheduled run, and a day without one is a day without a result.
   Degraded with results means that the run published. Two such days in a row without a result fail the condition whatever the share.
8. **Spend.** The highest day of AI spend against `AI_DAILY_BUDGET_USD`, a call that is not settled yet at its worst cost. For data,
   each provider's busiest day against its calls in `config/providers.json`, and the number of paid data sources as read from the
   configuration: none, and one would fail it.

At 12 weeks without all eight: no live trading. The report says which failed and the Owner decides what changes;
a changed system starts a new trial.

- **EVL-010** · P9 · `gates/phase-9.yaml` holds these thresholds and the weekly report prints each condition's state against them.
- **EVL-011** · P10 · The live-readiness report lists each condition with its evidence, the incidents during the trial, the differences between paper and live (fills, hours, fees, taxes are the Owner's to check), and the two live caps to be set.

## 5. The live gate (Phase 10)

Live trading needs, together: all eight conditions; the Owner's written "go" on the needs-you issue; his own funding of
the Alpaca account; live keys he creates; `LIVE_UNLOCK` set by him; and the two caps from `docs/33-risk-gate.md`
section 6. The first live month keeps manual approval and the smallest caps he is comfortable with.

- **EVL-020** · P10 · Switching to live is one reviewed change that the build agent prepares and the Owner triggers; the agent cannot trigger it.
