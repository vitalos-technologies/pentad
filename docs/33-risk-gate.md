# The risk gate

The fifth agent. It is code (`packages/core/risk`), it runs on every proposed order, and nothing the AI returns can
change it. The mockup's line is the rule: "Agents cannot override these checks."

## 1. The five checks the Owner sees

Shown on Proposals, Risk review and Review order, in this order, each with its value.

| # | Check | Passes when | Value shown (mockup) |
| --- | --- | --- | --- |
| 1 | Position limit | (value already held in the name + the order's maximum cost) / portfolio value <= `MAX_POSITION_PCT` (10%) | "4% of 10%"; on failure "Failed" |
| 2 | Stop-loss attached | a buy carries a stop price `STOP_LOSS_PCT` (8%) below its reference price, on the price step and above zero, and the broker can rest it | "-8%" |
| 3 | New trades today | approved buys in this London day, counting this one, <= `MAX_NEW_TRADES_PER_DAY` (3) | "1 of 3" |
| 4 | Daily loss | today's loss on the portfolio is smaller than `DAILY_LOSS_LIMIT_PCT` (2%), and buys are not stopped (RSK-025) | "0.2% of 2%" |
| 5 | Kill switch | the kill switch is off | "Off" |

Definitions:

- Portfolio value = cash + positions at the latest prices, worked out from the broker's cash and quantities. It is unknown,
  and so blocks, when a holding has no fresh price (15 minutes while it trades, 4 days for a share while the US market is
  closed) or when the broker's own figure for the account differs by more than 0.5%.
  Four days, because a long weekend is the longest time without a trade; 0.5% is a quarter of the daily loss
  limit: a wrong price can put off the loss day by at most that much. Both are named in the Phase 4 report.
- What is held is valued by the gate from its quantity, at the higher of the order's limit and reference prices. The gate
  is never told a value.
- The order's maximum cost is worked out by the gate from the quantity and the limit price. The gate is never told a cost, and
  a buy without a limit price is blocked.
- Today's loss = max(0, (value at the previous US close + deposits - withdrawals since then - value now) / base), where
  the base is the smaller of the value at the previous US close and that value + deposits - withdrawals. A base of zero
  or below fails the check. The previous US close is the last one before the current London day began, so the evening run
  compares with the day before, not with the close 15 minutes earlier.
- The reference price is the one stored on the proposal, also when the gate runs again at approve and confirm. The gate
  works the stop out again from it and blocks when the order's stop differs.
- New trades: the order being checked counts once, also at confirm, when it is already an approved buy.
- A sell skips checks 2, 3 and 4 (shown as "n/a"): a loss day stops buying, never getting out (ADR-016). Check 1 uses the weight after the sale, which is zero (ENG-054), so
  a holding that has grown past the limit can be sold. It needs a known quantity held, above zero, and not the portfolio's
  value: one holding without a fresh price must not keep every other from being sold. A buy needs the value.
- A missing or invalid input fails the check that needs it, shown as "Unknown". That includes the kill switch's state.

- **RSK-001** · P4 · The five checks are one pure function from (order, portfolio, limits, today's counters, switch) to five results; it has a table-driven test with at least 60 cases including each boundary value on both sides.
- **RSK-002** · P4 · A proposal is created as `awaiting_approval` only if all five pass; otherwise it is created as `blocked` with every check's result stored, and no order can ever be made from it. The database holds this too: it refuses an order to enter or to leave unless it names a proposal of the same account, name and side, for no more than its quantity, that was not blocked, that the Owner confirmed and that is not closed, and it refuses a `confirmed` for any other proposal.
- **RSK-003** · P5 · The gate runs again when the Owner approves and again when he confirms, on fresh prices and positions; if any check now fails, nothing is sent and the screen shows which check failed.
- At approve and confirm the pre-checks of section 2 run too. The order's terms come from the stored proposal, and
  everything else is read fresh. A proposal that fails becomes `failed_recheck`. It may be approved again while it waits,
  because the cause may pass; a proposal that was blocked when it was made stays blocked.
- An approval lasts 10 minutes. After that confirm sends nothing and asks for a new review, and the old approval holds no
  cash and no place among the day's trades. "New trades today" counts buys confirmed or sent in this London day
  and buys whose approval is live; one that was lost and is sent again the next day counts on both days.
- A proposal is good until the next evening run is due (21:15 London), whether or not that run finishes.
- The account must be one that can neither sell short nor borrow; otherwise the account pre-check fails.
- The decision is written only if no proposal, order, switch or loss-day row was added since the checks began. Otherwise
  the checks run again. So two approvals at once cannot both take the day's last trade or the same cash.

- **RSK-004** · P4 · The block reason shown to the Owner is built by code from the numbers ("This purchase would exceed the limit by 2 percentage points."); no model writes it.

## 2. Pre-checks (before a proposal exists)

A proposed action that fails one of these never becomes a proposal. It is stored as a rejected action with the reason
and shows in the Daily run's notes.

- the name is in today's universe and Alpaca marks it tradable (and fractionable when the quantity is fractional);
- the price is fresh (at most 15 minutes old while the name trades; while the US market is closed, a share's last trade is
  from the session the proposal was made from, or later), and a buy's limit price is within 2% of the last trade when the
  order is about to be sent;
- a buy's stated maximum cost, the one the Owner sees, is exactly what its quantity and limit price give;
- cash not already reserved by other open or approved buys covers the maximum cost; no open order exists for the name
  other than its protective stop; a buy is not for a name already held; a sell is for the whole position;
- a coin is sold down to its own quantity step, because a fee taken in the coin can leave a quantity the broker will not
  take. What stays behind is a leftover: it counts by its value in the portfolio and in the position limit,
  and the coin may be bought again beside it. It is a leftover only while it is worth less than the smallest order for a
  coin at the buy's limit price, worked out by the check from the quantity held, and never at $10 or more. The evening run
  calls it a leftover only when the broker's price and Pentad's own stored one both say so and are no more than a quarter
  apart. What was paid for it, from the journal, has to say so too, at every check: no wrong price of today can change that
  figure, so none can hide a real holding. While an old stop of the coin is still open, no buy goes beside a crumb. A sale that is not made always leaves a reason. Any other
  position, and any share however small, is a holding, so the name is "already held". The Phase 4 report states this rule;
- a buy's quantity and price are on their steps; the order is at least Alpaca's minimum order value;
- the account in use matches `TRADING_MODE`;
- a share is not bought for some days after its company told the SEC of something grave on a Form 8-K (ADR-024): item 1.03,
  bankruptcy or receivership, 365 days; item 4.02, earlier accounts not to be relied on, 90 days; item 3.01, a notice of
  delisting, 30 days (`filings` in `config/trading.json`). The day of the filing is the first, by London's date. **The days are a
  judgement and not a measured best.** Item 3.01 is also used by a company that moves to another exchange by its own choice; the
  number can't tell the two apart, and a wrong stop costs one missed buy. It is asked before the manager sees the name, when the
  proposal is made, and again at approve and confirm, before the decision is written. The last two times and for the proposal the company's
  list is read anew; when the SEC does not answer, the stored one stands with its own time. Not known is no: a share whose list
  was not read whole for 3 days, or that has an 8-K without its numbers inside the longest of these times, is not bought. Sells
  and stops are never asked, and nothing is sold for it. **A company that files Form 6-K alone gives no such numbers and is not
  covered**; if it files an 8-K all the same, that counts like any other's;
- a name, a share or a coin, is not bought for some days after a headline about it speaks of something grave (ADR-023, "The news brake";
  `NO_BUY_DAYS_AFTER_NEWS` in `config/trading.json`). Code alone reads the headlines, in the evening run; approve and confirm ask what is stored. A name
  without news has no reason to wait; a name whose own news did not all come this evening is not bought. Sells and stops are never asked.

- **RSK-010** · P4 · Pre-checks are a second pure function with its own tests, and their outcome is stored for every proposed action.

## 3. The kill switch ("Stop all trading")

- **RSK-020** · P5 · Turning the switch on: cancels every open Pentad order that is not a protective stop, marks every waiting proposal expired, blocks any new proposal, approval or order, sells included, and writes who, when and why to the journal. The row in the journal comes first and needs nothing but the sign-in and the database; the cancels follow at once and are repeated every minute until each order is closed.
- **RSK-021** · P5 · Protective exits keep working while the switch is on: stop-loss orders already resting at the broker stay in place and the software stop (RSK-031) still acts; the switch itself sells nothing. A holding that has no working stop gets one while the switch is on, for example after the switch cancelled a sale that had moved the stop out of the way.
- **RSK-022** · P5 · The switch turns itself on when: reconciliation finds a position or order the journal cannot explain; the broker rejects two orders in a row; an order is filled for more than its maximum cost; a holding has had no working stop for 10 minutes (RSK-030); or the Owner says that something done in the account was not him (BRK-032).
- **RSK-025** · P5 · When the daily loss limit is reached, buys stop and the switch stays as it is: every open buy order is cancelled, coin buys included, waiting buy proposals expire, and no buy passes the gate until the next London day's evening run has completed its own check, also when the value recovers in between; a late or failed run never lifts the stop, nor does the clock; the breach is one journal row per London day, looked for every 15 minutes in US market hours and every hour outside them while a coin is held; sells, resting stops and the software stop carry on.
- **RSK-023** · P5 · Only the Owner can turn the switch off, from the Agents screen and with a passkey proof made for the stop it ends (ADR-018), and the journal records it.
- **RSK-024** · P8 · A kill-switch drill is part of the Phase 8 gate: on, verify the cancels and blocks, off, verify normal service.

## 4. Stops

- **RSK-030** · P5 · Every filled buy gets a protective sell stop for the filled quantity at the after-fill stop price within one minute of the fill being seen; a position without a resting stop for more than 10 minutes during market hours raises an alert and turns on the kill switch. A stop counts as working only when this very round has read it as open at the broker: a sale of this name, of the kind and at the prices that were placed, for all that is held. The minutes without one add up over the gaps, and only a stop that has worked for ten minutes on end sets the sum back to zero, so a broker that drops each stop soon after taking it cannot start the count again. A stop of Pentad's own that was changed at the broker is cancelled and placed right in the same round, twice at most; after that the Owner is told what to do. A stop changed in the broker's own app ends there, and another order, which names ours in `replaces`, takes its place; it is treated in the same way. When the broker's list of open orders or of holdings cannot be read, the Owner is told once for the account, from the second lost round, in a row or not. The alert comes at once, and until a stop works again no buy passes at approve or confirm. While New York is closed the ten minutes don't run, and a share without one is told a quarter of an hour after the close (ALR-013); two stops in a row that the broker turns down stop trading at any hour (RSK-022). A stop that was cancelled at Alpaca, and not by Pentad, is told at once while the name trades (ALR-014), and the next one is placed as before. A buy that is filled in part has the rest of it cancelled first, and what was bought gets its stop once the broker says the rest is closed. A coin's leftover (section 2) is the one exception: no order that small can rest at the broker, so it needs no stop, raises no alert, holds up no buy and turns nothing on. The broker's price, one of ours that is at most 60 minutes old and agrees with it, and what was paid must all make it one, so no single price of today decides. A round without such a price of ours counts it as a holding, and that minute counts towards the ten. A coin's stop that is worth less than the smallest order at its own limit is not sent while there is no price of ours, nor a second time after the broker turned it down: the ten minutes run, and the notice says that the way out is to sell it in Alpaca's own app. An old stop still open beside it is cancelled first. Minutes as a crumb do not count towards the ten without a stop. For a coin whose smallest order is worth more than $10 the exception does not hold: a rest under that has no stop, and trading stops after ten minutes, which is the safe side. The same goes for a coin bought for $10 or more that has fallen below it, and for a crumb that has grown past $10 while no stop for it is taken. When such a coin falls through its stop, its market sale is turned down as well, and trading stops after about two minutes (RSK-022). Each of these notices says the way out: sell it in Alpaca's own app, then resume.
- **RSK-031** · P5 · Where the broker cannot rest a stop past the day (fractional shares), a keeper re-places the stop before every session; a software check on each price poll sells at market if the price is at or below the stop and no stop order is working. A coin's stop-limit whose price has fallen below its limit no longer counts as working: it is cancelled, and the coin is sold at market. A holding that has had no price from the last 15 minutes, for 10 minutes on end while it trades cannot be checked in this way: the Owner is told once a day for each name, and whether its stop at the broker stands.
- **RSK-032** · P5 · A stop is never moved down. Version one does not trail stops.
- **RSK-033** · P5 · After a share split or a symbol change, the resting stop is cancelled and re-placed at the adjusted price and quantity, and the journal records both. When a share that Pentad bought is gone from the account, neither a list of trades nor the journal says that it was sold, or that the Owner accepted Alpaca's figures, and a share stands there that Pentad never bought, its ticker may have changed. Is Alpaca's own id of the share the one on Pentad's buy, and are as many held as were bought, it is the same holding: then the stop-loss moves to the new ticker in that round, at the same price, and the account's comparison and the gate count the holding under it, so that trading doesn't stop. Not while a listed split is still open: then no stop-loss goes out until it is settled, the comparison finds a difference meanwhile, and trading stops until the Owner presses Resume. No buy of any name passes, though, while the new ticker isn't on the list of names (a held name that Pentad doesn't know), and the Owner is told so. Splits are looked for under both tickers, as are the closes and what was settled before: a list that can't be read under either counts as not read, while a split that the other one or the evening run's store names still counts. A holding whose number changed by a split before its ticker did is not proven in this way. None is ever placed there by a guess: without that proof its stop-loss is not taken away, unless the account could sell short or can't be read: then it goes before anything else is asked, and the Owner is told when it is still open a round later. Pentad's own order says first whether it was sold, because Alpaca may list the trade late; while an order can't be read, and for the first two minutes, nothing is told, because it isn't known. Then the Owner is told whether Alpaca still shows the stop-loss, that it ends at the next close, and that none follows, and trading stops in the round after that. A stop at the price from before a split would sell the whole holding, so for shares none is placed, and no sale stands in for one, while a split may be under way: the number held has changed and neither a trade in the broker's activities nor the price provider's list of splits explains it, a listed split is due and the shares have not followed, or no stop is resting and the price is more than a quarter below the last close. The Owner is told, and RSK-030's ten minutes run. A changed number has to be explained by a trade or by a listed ratio that fits it; an empty list is never enough, nor is a row at the broker that says only that there was a split. In the round that moves the stop for a split nothing is sold at market, and a price from before the day's opening is not used. For a fall in price alone, a list read after the day's opening that shows no split lets the stop go ahead. A resting stop is checked against the list again in the last 15 minutes before each opening; if it cannot be read by then, and the last evening's run could not read it whole either, the stop stays and the Owner is told, by name. This is a limit: a split that nobody has told Pentad of sells the holding at the opening. Prices are asked for once a round for everything held, and a provider that does not answer within 10 seconds keeps no stop waiting. A list of splits that cannot be read counts for its own name only, and the splits stored by the evening's run still hold the old price back. A stock dividend below 25% is no split here: its shares come days or weeks after the ex-date, so the old stop stays as it is until the broker shows more shares, and then follows in number and price. From 25% on it is one, because then the ex-date is the first business day after the day the shares are paid (FINRA rule 11140(b), read on 29 December 2026; for shares of foreign companies FINRA sets the date case by case). A stop covers what the broker shows, never what a list promises. Where the listed day has come and the shares have not followed, as on Alpaca's paper accounts, which carry no split out, the price decides, for a split and for a reverse split alike: one of Pentad's own, from after that day's opening, never the last one kept. Within `SPLIT_PRICE_WIDTH_PCT` (`config/trading.json`) of the last close divided by the ratio, and not as near to that close itself, it has split, and the stop goes to the new price for the number that is held. If it has not done so in that whole session, then near the old close the old stop comes back, and if the price cannot tell, the lower of the two is placed; either way that is settled once, and the Owner is told. A split that was settled as not happened stays on the provider's list and is left out from then on, unless its shares come after all. The account's value really falls by such a split, so it can reach the daily loss limit (RSK-025), which holds as ever; the notice then says that the split is probably why. Until then there is no stop, and RSK-030's ten minutes run. If the shares come later, in the number the list gives, the stop follows in number and keeps its price. A coin has no splits, so its stop always works. The evening before a listed split of a share that is held the Owner is told, and no share is bought with a split listed within the next nine days, which always hold the next five sessions, or while the list cannot be read. A symbol change without that proof is not followed in version one: the holding under its new name is a difference that the journal cannot explain (RSK-022). A fill of the buy that Pentad hears of only after the split counts as well: when all that was bought less all that was sold, times the listed ratio, is exactly what is held, the stop follows for all of it. Which splits come after a buy is told by the broker's time of its last fill.

## 5. Limits: who can change them

Limits are values in `config/trading.json`, shown read-only on the Agents screen. Raising one is an Owner decision
recorded as an ADR and a commit; the build agent may not do it on its own (`CLAUDE.md` section 4). Lowering one is
pre-approved.

- **RSK-040** · P4 · The limits in force are stored with every risk review, so a past decision can always be explained with the limits of its day.

## 6. Live mode (after Phase 10 only)

- **RSK-050** · P10 · In live mode the same gate runs with the live account's numbers plus two more hard limits: a cap on total money at work (`LIVE_MAX_INVESTED_USD`) and a cap on a single order (`LIVE_MAX_ORDER_USD`), both set by the Owner at Phase 10.

## 7. Known limits

- **A share whose trading was halted after the close.** At night an old price is right, so a halt that began after the close is not seen when the Owner confirms, and the
  limit order can be filled at the reopening, far below its limit, after bad news. While the market is open a price is at most 15 minutes old, so a halt is seen after that. A long
  halt shows by itself: no price that day, and no proposal. Nasdaq's list of halts would tell of the first case and is not used (ADR-024). **Looked at again
  before real money,** together with the other cheap way: reading the news of that one share again when the Owner confirms.
