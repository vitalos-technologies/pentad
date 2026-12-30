# ADR-028: The amounts on the screens are compared every night

Status: accepted by the Planner, 30 Dec 2026. Reversible.

**Context.** Phase 11 asks that the figures of money agree with the journal and with each other on real paper records (APP-251). This
repository is public (ADR-013), so a gate may not read those figures out, and one look on the day of the gate would say little about the days before it.

**Decision.**

- The Worker compares them itself, every night at 03:20 UTC, with sums of its own from the journal
  (`services/worker/src/ops/money-agrees.ts`). It leaves a row in `job_runs` with the numbers of the screens and never a figure.
- `gate:money-agrees` reads those rows and says one fixed sentence. It passes with at least **5 compared nights in the last 14 days**, the
  newest no more than 2 days old, none of them with a difference or a failed comparison. On one of them a name was held and another had
  been sold, and the newest one covered all nine screens of APP-251.
- Each part of Profit and loss is compared by itself, dividends, fees and payments with the journal, because parts under the wrong word still add up.
- The screens are asked one after the other. When the account moves meanwhile, the look is made again, up to three times; after that the night
  has no row, which is neither an agreement nor a difference.
- A difference is told to the Owner: a line on Agents and one notice a night, without a figure. It stops nothing: the risk gate and the
  comparison with Alpaca do not read the screens.
- A comparison that failed is shown on Agents as not normal and isn't told as a difference, because no screen is known to be wrong.

**Consequences.** A screen that shows money for the first time has to be added to the comparison. A difference is known by the next
morning, not at once. After one, the gate waits until that night is more than 14 days ago.
