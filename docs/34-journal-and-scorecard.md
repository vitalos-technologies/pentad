# Journal and scorecard

The journal is the record nobody can quietly change. The scorecard is what the Owner reads from it. Together they
answer the only question that matters before real money: is this better than doing nothing clever?

## 1. The journal (immutable)

Insert-only tables. Each row carries `created_at` and, where a run made it, that run and so the versions of the rules and
prompts in force; a row made outside a run says what caused it (JRN-002): `runs`, `job_runs`, `fact_sheets` (hash and R2 key), `agent_calls`, `verdicts`, `calls`, `rejected_actions`,
`proposals`, `risk_reviews`, `owner_actions`, `orders`, `order_events`, `fills`, `stops`, `equity_snapshots`, `grades`,
`switch_events`. State that changes (a proposal's or an order's current status) is a view over its events, never an
updated cell.

- **JRN-001** · P4 · Journal tables reject UPDATE and DELETE through database triggers; a test tries both on every journal table and expects failure.
- **JRN-002** · P4 · Every journal row stores the versions that produced it, or points at the run that does: rules (`config/trading.json` hash), prompt version, model id, universe version. A row made outside a run (an order, a fill, the switch, a comparison with the broker) points at what caused it (the proposal, the order, the Owner's action) or names it in words, as the switch and an order Pentad did not make do.
- **JRN-003** · P4 · After each run a manifest of the day's journal rows (table, id, row hash) is written to R2 with a hash that chains to the previous day's; `verify-journal` recomputes the chain and fails on any difference. There is one manifest a London day, made after the run's end. It takes every row that came since the last one, by SQLite's row number and not by time, so a second run, a run that died and a fill in the night are each in exactly one. The run looks at the last manifest and its rows first, and builds nothing on what does not fit. A manifest whose record is missing, from a run that died in between or because somebody took the record out, goes back on record when it follows the last one and all its rows still fit; otherwise the journal is broken. An evening that could not be sealed is told. The evening's word to the Owner names the day and the first twelve characters of the seal before it, so a copy is kept outside Cloudflare.
- **JRN-004** · P4 · A correction is a new row that points at the row it corrects; the scorecard reads corrections, and the original stays.
- **JRN-005** · P5 · Every Owner action (approve, skip, confirm, cancel, pin, switch on or off) is a journal row with the time and what was shown to him: the terms of the proposal, how far the order was, whether trading was stopped, why and since when, or the question as he read it.

## 2. Equity and the benchmark

- **Pentad's line**: portfolio value at each US close (cash + positions at closing prices), from Alpaca's account and
  positions, stored as `equity_snapshots`.
- **Buy and hold**: on the first day of the paper trial, the same starting cash is put, on paper, into every member of
  that day's universe in equal parts, and never touched again. Its value at each close is the benchmark line.
- A second comparison, the same cash in the SPY fund alone, is kept in the report but not shown on the Scorecard screen.
  The evening run stores SPY's daily prices beside the shares'. It is in no universe: it is not researched, proposed or counted, and an
  evening without its price is still whole.

- **SCR-001** · P4 · An equity snapshot is taken after every US close and after every fill; the benchmark basket is fixed on the trial's first day and stored.
- **SCR-002** · P6 · "Since start" is (value now / starting value - 1), without what was paid in or out (below); "Ahead of buy and hold" is Pentad's percentage minus the benchmark's, in points, to two decimals.
- **SCR-003** · P6 · Max drawdown is the largest fall from a peak of Pentad's daily closing value over the chosen range.
- **SCR-004** · P6 · A split the provider lists changes no figure of the Scorecard or the weekly report, whether or not the paper account carried it out.

Splits. A paper account may leave a holding as it was when the share splits, which would show a loss that never happened.
This rule is fixed before the paper trial starts (ADR-009):

- When a listed split explains the change, Pentad's line, its drawdown and buy and hold all use the number of shares and
  the prices as the split makes them. The broker's raw figures stay in the journal beside it.
- Each correction is a journal row of its own (JRN-004) with the split's date, its factor and its source, and the weekly
  report lists them.
- A split that is not on the provider's list is never corrected by guess. That day is marked "not explained", and its
  figures stay as they are.
- A stock dividend is corrected by the same rule as a split.
- Cash dividends count everywhere: grades and buy and hold use prices adjusted for them, and a dividend on a holding that
  the paper account did not pay is added to Pentad's line as a correction, so both lines are measured alike.
  Dividends count before tax, on both lines alike. Alpaca's paper accounts pay none (asked, 29 December 2026), so on
  paper every one is added by Pentad, from the provider's list and for the shares held the evening before the ex-date; the
  Scorecard and the weekly report say how much was added. In an account that does pay, the amount is taken off again when
  the cash comes, so it never counts twice.
- An account may follow a split some days late, and sell or buy on that same day. What it holds at each close tells on which
  day it followed; the missing shares are counted until then and never beside the new ones. Paper accounts do not apply
  splits as live ones do, so the list says that there was a split and the number held only how far the account has followed.
  The explanation that ends nearest to that number counts. When none ends within one share of it, or two that end alike are
  worth different things, the day is marked "not explained".
  One small miss is left, on the careful side: when everything is sold between the split and the day the account follows, a
  dividend in between on the shares that come later is not counted.
- A merger or a spin-off is not corrected. The name is marked "not comparable" from that day, and the weekly report counts
  and names such cases.

Money paid in or out. It is never a gain or a loss. A day's return is what the account did without it: (value at the close -
paid in + paid out that day) / value at the close before. Pentad's line and "since start" chain those daily returns from the
starting value; without any payment that is exactly what the account is worth. Buy and hold is chained in the same way and gets
no payment, since the two are compared in per cent. The day of a payment is the day the broker lists it for, and it is marked
on the line. What brought money or shares and cannot be told to be a payment is marked "not explained" and is never a gain; what
cost money and cannot be told stays a loss. This rule too is fixed before the paper trial starts (ADR-009).

Which close counts. For each session it is the first one that was read after the close, on that same London day. One read on a
later day is not used, because it can hold the next day's prices. A day without a close has no point on the line.

A member of buy and hold without a price on the first day is left out, its part goes to the others, and the Scorecard names it.
Up to Alpaca's highest fee, 0.25%, is taken from a coin that was bought; that explains itself and gets no mark.

## 3. Grading calls

A **call** is the manager's Buy, Hold or Sell on a name in a run. To keep the count honest, a call is **opened** only
when the action for a name changes (or the name appears for the first time); repeating yesterday's Hold opens nothing.

- **Reference price**: the next session's open after the call (for an executed order, the average fill price).
- **Move**: (latest close / reference price - 1), shown as "rose 2.0%" or "fell 5.4%".
- **Band**: a move counts as meaningful at 2.0% for stocks and 4.0% for coins (`GRADE_BAND_PCT`).
- **Horizon**: 5 trading days (`GRADE_HORIZON_DAYS`); the grade becomes final at the horizon's close.

| Call | Right when | Wrong when |
| --- | --- | --- |
| Buy | the move is at or above +band | otherwise |
| Sell | the move is at or below -band | otherwise |
| Hold | the move is inside the band | the move is at or beyond the band, either way |

Before the first session after the call has closed, the grade is "Open". Until the horizon, the Scorecard's recent
calls show the grade so far ("Right · fell 5.4%"). The hit rate counts final grades only.

How grades are stored:

- A call gets a grade row each day until its horizon. A check gets one row, at the horizon: no screen shows how a check
  stands before that.
- When a name has no price for a session, its grade waits for that price. A later day never stands in for it. The
  sessions are those of the market calendar and of the whole universe's prices, not only of the names due. The step
  names the name every evening until then.
- A call or a check that still has no final grade after 30 days, because its prices never came, is let go. It counts in
  the hit rate with the last grade it had, and as wrong when it never had one: a share that crashes is the likeliest to
  lose its prices, and leaving it out would flatter the score. The Scorecard and the weekly report show how many there
  were, beside the hit rate. They are the final grades with fewer days than the horizon. A name that was never in the
  universe is not graded at all.
- An order that ended part filled counts as executed, at its average fill price. When a split or a dividend changes past
  prices, the fill price moves by as much as the open of its day.
- So a listed split in the middle of a call gives the grade there would have been without it. A fall that no listed split
  explains is graded as the fall it looks like, and is never corrected by guess.
- On a day the US market is closed a share's checks are those of the session before, and are not graded again.

- **SCR-010** · P4 · Grading is a pure function in `packages/core/grading` with tests that reproduce the mockup's three rows (Open; Sell graded Right on a 5.4% fall; Hold graded Wrong on a 2.0% rise).
- **SCR-011** · P4 · Each check is graded the same way on its own signal (`+` as Buy, `-` as Sell, `=` as Hold), every run, for every name it had something to judge on, and "Check accuracy" is the share of final grades that were right.
  - A check that had nothing to judge had no opinion and is not graded: one that reads "No data", and Sentiment while news isn't used (ADR-023). Graded as a Hold it would be right whenever the price
    hardly moved, which says nothing about the check. "Not enough news" is an answer and is graded. The Scorecard and the weekly report say how often a check had no opinion, and
    show "Not used" or "No data" and no share for one that never had any. For a proposal nothing changes: "No data" is `=`, never a reason to buy.
- **SCR-012** · P4 · Grades are journal rows; a final grade is never changed.
- **SCR-013** · P6 · The Scorecard shows hit rate as "57%" with "24 of 42 calls correct", and says "Not enough calls yet" below 10 final grades.
- **SCR-014** · P6 · Skipped, expired and blocked proposals are graded like any other call and counted in the report, so the Owner can see what his skips and the gate's blocks were worth.

## 4. The weekly report

- **SCR-020** · P8 · Every Saturday a report is written to R2, never to this public repository (ADR-013): equity against both benchmarks, drawdown, hit rates by call and by check, costs, runs completed, orders, incidents, and the state of each go-live condition.
  It is written at 06:30 UTC on Saturday, or after the next evening's run when that failed, for the week that ended the night before: `reports/weekly/<date>.md` to read and the same
  as `.json`. Its row in `job_runs` says which conditions were measured and met, for the gates, which cannot open R2
  (`services/worker/src/pipeline/weekly.ts`). SPY runs from the line's first close to its last,
  and is "not known" when its price of either day is missing.

## 5. Honest limits (shown in the report, not hidden)

- Paper fills are kinder than real fills; the report says so and applies the cost model in
  `docs/55-evaluation-protocol.md` when it compares with buy and hold.
- Eight to twelve weeks cannot prove an edge. Passing the trial means "nothing is obviously broken and it did not do
  worse than doing nothing", no more.
