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

- **EVL-001** · P9 · The trial starts on a recorded date with the Alpaca paper account reset to a recorded starting cash; rules, prompts, models and limits in force are stored as the trial's baseline.
  The baseline is `settingsOf(env)` (`services/worker/src/run/settings.ts`), all five parts: with one left out, the first
  evening after the start begins a second segment.
- **EVL-002** · P9 · During the trial every order needs the Owner's approval; a proposal he skips is still graded.
- **EVL-003** · P9 · A change to a rule, prompt, model or limit during the trial is journalled and starts a new segment; results are reported per segment and never blended.
  The evening compares `config/trading.json`, the prompt version, both model ids and the rules' version with the newest
  segment, and begins a new one at the next US close (`services/worker/src/run/settings.ts`). A rule in code cannot be
  compared: whoever changes one that could change a call, an order or a grade raises `RULES.version` there, with the reason.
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

At 12 weeks without all eight: no live trading. The report says which failed and the Owner decides what changes;
a changed system starts a new trial.

- **EVL-010** · P9 · `gates/phase-9.yaml` holds these thresholds and the weekly report prints each condition's state against them.
- **EVL-011** · P10 · The live-readiness report lists each condition with its evidence, the incidents during the trial, the differences between paper and live (fills, hours, fees, taxes are the Owner's to check), and the two live caps to be set.

## 5. The live gate (Phase 10)

Live trading needs, together: all eight conditions; the Owner's written "go" on the needs-you issue; his own funding of
the Alpaca account; live keys he creates; `LIVE_UNLOCK` set by him; and the two caps from `docs/33-risk-gate.md`
section 6. The first live month keeps manual approval and the smallest caps he is comfortable with.

- **EVL-020** · P10 · Switching to live is one reviewed change that the build agent prepares and the Owner triggers; the agent cannot trigger it.
