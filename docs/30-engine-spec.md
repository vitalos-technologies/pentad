# Engine spec

The rules the daily run follows. Everything here is code in `packages/core` (pure rules) and `services/worker`
(fetching, storing, calling the model, placing orders). Numbers the code reads live in `config/trading.json`; this page
says what they mean. Requirement lines: `id · phase · text`.

## 1. Universe: "all the major names"

The Owner's decision (29 Dec 2026): cover all the major stocks and coins, and global companies too.

| Group | Default size | Rule |
| --- | --- | --- |
| US companies | 100 | common stocks of companies with headquarters in the US (the country in Finnhub's profile) on NYSE or Nasdaq, largest by market value |
| Global companies | 30 | companies with headquarters elsewhere whose shares or ADRs are listed on NYSE or Nasdaq, largest by market value |
| Coins | 20 | coins Alpaca trades against USD, largest by market value, stablecoins and wrapped coins excluded |

While Finnhub and CoinGecko are switched off (ADR-019), "largest" means most traded in dollars over 30 days on Alpaca, and country
and sector come from SEC's record. `RANK_BY` in `config/trading.json` says which it is, and so does the version's own name.

- **ENG-001** · P1 · The universe is built by code from Alpaca's asset list (active, tradable; fractionable for stocks), ranked by market value from Finnhub (stocks) and CoinGecko (coins), using `config/universe.seed.json` only as the candidate pool to rank, never as the answer.
- **ENG-002** · P1 · Funds, ETFs, preferred shares, warrants, units and second share classes of a company already included (the more liquid class is kept) are excluded.
- **ENG-003** · P1 · Over-the-counter symbols are excluded unless `UNIVERSE_ALLOW_OTC` is true, and it may only be set true after a Phase 1 test proves daily prices arrive for them.
- **ENG-004** · P1 · The universe is versioned: each member has `valid_from` and `valid_to`; a rebuild closes and opens rows and never edits one, apart from filling an empty `valid_to` once; a company whose country changes is recorded; any past run can be replayed with the universe as it was.
- **ENG-005** · P1 · The universe is rebuilt on the first Saturday of each month and on demand; a name that leaves while it is held stays researched until the position is closed.
- **ENG-006** · P1 · Group sizes come from `UNIVERSE_US`, `UNIVERSE_GLOBAL` and `UNIVERSE_CRYPTO`; a rebuild that would change more than 20% of members, or leave a group short, stops: the universe in force stays, `job_runs` says why, and the Owner gets a notification in the app (not an issue: this repository is public, ADR-013).
- **ENG-007** · P1 · Each member carries its sector (from Finnhub's profile) so Discover can group names; coins use the sector "Crypto".

## 2. The pinned watchlist ("Your five")

- **ENG-010** · P2 · The pinned names are an ordered list of at most `WATCHLIST_SLOTS` (default 5) universe members: the first five of the watchlist, `watchlist_items`. They control what Today shows first and nothing about what is researched. What the Owner follows beyond them (APP-107) is in a table of its own, `followed_names`, which no code of the run reads.
- **ENG-011** · P2 · A swap or reorder is saved at once and applies from the next run; removing a pin never closes a position; a pinned name that leaves the universe stays pinned and researched until the Owner unpins it.
- **ENG-013** · P2 · Discover's data is computed by code after each run: search over names and tickers, the group filter, each sector's equal-weight trend, and market movers for a day, a week and a month.
- **ENG-012** · P2 · On first start the watchlist is the five largest US companies in the universe, until the Owner changes it (Q-001).

## 3. Prices and the Technicals check (code)

Inputs: daily bars, adjusted for splits and dividends. Stocks use US trading days; coins use UTC days.

- `avg200` = the mean of the last 200 daily closes.
- `above_pct` = (last close / avg200 - 1) x 100.
- `rising_weeks` = how many weeks in a row, counting back from today, `avg200` ended the week higher than the week
  before (a week is 5 trading days for stocks, 7 days for coins).

| Signal | Rule | Label |
| --- | --- | --- |
| `+` | last close above `avg200` and `rising_weeks` >= 4 | Pass |
| `-` | last close below `avg200` and `avg200` lower than 4 weeks ago | Fail |
| `=` | anything else | Mixed |
| none | fewer than 200 closes | Not enough history |

- **ENG-020** · P2 · Technicals is computed for every universe member in every run by `packages/core/indicators`, with the three numbers stored beside the signal.
- **ENG-021** · P2 · The sentence shown to the Owner is built by code from the numbers ("12% above the 200-day average, which has risen for 9 weeks."); no model writes it.
- **ENG-022** · P2 · A name with no signal is never eligible for a Buy and shows "Not enough history".
- **ENG-024** · P2 · Coins use completed UTC days for the 200-day average and its trend; the day change shown for a coin is its last complete UTC day against the one before, as a share's is its last session against the one before: both are closes Pentad has stored, so the figure can be checked later.
- **ENG-023** · P2 · A price bar is used only when its session date is the run's session; a stale bar marks the name `stale` and it is not eligible for a new Buy that day.

## 4. Fundamentals and Sentiment (AI, from fact sheets)

The agents' contracts, prompts, validators and safety rules are in `docs/31-agents.md`. The engine's part:

- **ENG-030** · P3 · For every name, code builds a Fundamentals fact sheet and a Sentiment fact sheet from rows with `fetched_at <= as_of`, gives every item an id, and stores the sheet and its hash.
- **ENG-031** · P3 · Fundamentals judges company figures and filings, or a coin's figures, and never news (ADR-021); it returns a score from 0 to 10; code maps 7 to 10 to `+` ("Positive"), 4 to 6 to `=` ("Neutral"), 0 to 3 to `-` ("Negative") and shows "Positive · 7/10".
  - While the company has told the SEC of a bankruptcy (Form 8-K, item 1.03), of accounts that can't be relied on (4.02) or of a delisting
    or a move to another exchange (3.01), a `+` is a `=`, and the text says which and since when. The days are those of the stop on buying
    (`NO_BUY_DAYS_AFTER_8K`, ADR-024). It never makes a `-` and never lifts one, so it can't cause a sale.
- **ENG-032** · P3 · Sentiment labels each news item bullish, bearish or neutral; code computes bullish share = bullish / (bullish + bearish); 60% or more is `+`, 40% or less is `-`, between is `=`; with fewer than 4 labelled items the signal is `=` and reads "Not enough news". A `+` needs a second count as well, in which at most 2 stories of one direction within 3 hours count and at least 4 that take a side are left (ADR-022).
  - The second count goes from the oldest story on, by the time the provider gives. It can take a `+` away and never makes one. A `-` and
    a plain `=` are those of all stories, so many bad stories at once are still a warning.
  - Where a `+` stands or was taken away, the lower of the two shares is shown and scored, with a sentence that says why. With
    fewer than 4 stories left that take a side it reads "Not enough news".
  - The run's record counts how often a `+` was taken away, by the cap and for too few stories, how many labels were neutral, and how
    many sheets were full.
- **ENG-033** · P3 · When a name's fact sheet hash equals the last run's, the last verdict is reused, stored as `reused`, and no model call is made (carry-forward).
- **ENG-034** · P3 · Research order is open positions, then pinned names, then the rest by market value; if the AI budget runs out, the names not reached carry forward and the run reports "N of M researched".
- **ENG-035** · P3 · A verdict that fails validation is dropped and recorded with the reason; the name shows "No verdict" for that check, counts as `=`, and is not eligible for a new Buy.

## 5. From signals to candidates

- `agree` = how many of the three signals are `+` ("3 of 3 agree").
- A name is **eligible to buy** when: at least two signals are `+`; none is `-`; its news is not negative (40% or less, of at
  least 4 stories that take a side) once the bullish stories of their busiest 3 hours are left out (ADR-022; it reads "A check
  is negative", stops buys only and changes no signal); it has a Technicals signal; its price
  is fresh; it is tradable; it is not already held; no order for it is open; its company told the SEC of nothing grave that
  still stands, and its filings were read whole of late (ADR-024, `docs/33-risk-gate.md` section 2); no headline about it
  of the last days speaks of something grave, and its own news came whole this evening (ADR-023, "The news brake"); none of its verdicts was carried forward from
  an earlier day (a verdict reused because its fact sheet did not change counts in full). A Fundamentals or Sentiment
  verdict counts as today's only when it is linked to a call of this run, for this name and this check, whose outcome is
  `ok`, or `reused` with no reason beside it. "No data" (AGT-012) needs no call: it is always `=`, never a reason to buy.
  Anything else is from an earlier day.
- A price is the day's close only when it was stored after the day ended: 16:00 in New York for a share, the end of the
  UTC day for a coin.
- A holding that was never in the universe (bought in the broker's own app, BRK-032) is noted and not researched, and
  counts by its value in the limits; the run goes on. While there is such a holding, or an open order for such a name other
  than a protective stop, nothing is bought: it may be a name Pentad knows, written another way. Sales go on. A name that
  was in the universe and has left it is known, and stops nothing.
- Candidate score (higher first; ties by symbol): `100 x (pluses - minuses) + 3 x fundamentals score + (bullish share
  - 50) / 5 + min(above_pct, 25) / 5`. It is stored as a whole number of thousandths of a point, which is exact.

- **ENG-040** · P4 · Eligibility and the candidate score are computed by code in `packages/core/candidates`, stored with the run, and covered by table-driven tests.
- **ENG-041** · P4 · The manager's shortlist is every open position, every pinned name and the top `MANAGER_SHORTLIST` (default 12) eligible candidates; the manager never sees the other names.
- **ENG-042** · P4 · Chase guard (the Owner: "it can be a fomo"): a name whose close has risen more than `CHASE_GUARD_PCT` (15% for shares, 25% for coins) over the last 5 sessions is not eligible to buy that day and shows "Rose too fast: waiting"; the replay reports how often the guard fired and what followed.
- **ENG-043** · P4 · Sentiment alone can never make a name eligible: the two-pluses rule is tested for every combination of the three signals, and no combination with a single `+` is eligible.
- **ENG-044** · P4 · The news brake: for the days of `NO_BUY_DAYS_AFTER_NEWS` after a headline about a name speaks of bankruptcy,
  accounts that can't be relied on, fraud, delisting, a halt, a recall or an investigation, it is not bought. Code reads the headline, no
  model does; it never causes a trade. A name whose own news did not all come this evening is not bought, and neither is a share
  that is new on the list before its headlines of the last ten days were read (ADR-023).

## 6. The Portfolio manager (AI) and what code does with its answer

- **ENG-050** · P4 · The manager returns one decision per shortlist name: buy, hold or sell, a size for buys, and a reason that cites the checks it relied on.
- **ENG-051** · P4 · Code enforces: a buy only for an eligible name; a sell only for a held name; one decision per name; a missing decision for a held name becomes Hold and is flagged; a size outside 2% to 5% is clamped.
- **ENG-052** · P4 · At most `MAX_NEW_TRADES_PER_DAY` buys go forward, in the manager's order; the rest are stored as calls with the note "over the daily limit".
- **ENG-053** · P4 · Every decision is stored as a call (Buy, Hold or Sell) whether or not it becomes a proposal; calls on names that are not held are views only and never orders.
- **ENG-054** · P4 · A sell closes the whole position; version one never trims, adds to, or shorts a position.

## 7. Sizing and prices (integers; `packages/core/sizing`)

For a buy of `weight_pct` (default 4) of a portfolio worth `V`, with reference price `P` (the last close for shares; a
fresh price for coins, whose last close can be most of a day old):

| Quantity | Rule | Mockup example |
| --- | --- | --- |
| notional | `weight_pct` x `V`, rounded down to the cent | 4% x $102,420.00 = $4,096.80 (shown as "$4,097") |
| limit price | `P` x (1 + the buffer / 10,000), rounded to the price step; the buffer is `LIMIT_BUFFER_BPS` for shares and `COIN_LIMIT_BUFFER_BPS` for coins | $412.60 x 1.0035 = $414.04, step $0.10, so $414.00 |
| quantity | notional / limit, rounded down to the quantity step | 9.895 shares |
| maximum cost | quantity x limit, rounded up to the cent | $4,096.53 |
| stop-loss (proposal) | `P` x (1 - `STOP_LOSS_PCT` / 100), rounded to the price step | $412.60 x 0.92 = $379.59, so $379.60 |
| stop-loss (after the fill) | average fill price x (1 - `STOP_LOSS_PCT` / 100), rounded | $185.00 x 0.92 = $170.20 |

Price step: $0.10 at $100 or more, $0.01 below (A-007; chosen because it reproduces the mockup's figures and every
value is a valid price). Quantity step: 0.001 shares. Coins use the asset's own price and quantity increments from
Alpaca at every price: a $0.01 step would turn the stop on a very cheap coin into zero. Every buy is a limit order, so it
can never cost more than the maximum the Owner was shown (ADR-015).

- **ENG-060** · P4 · Sizing uses integer arithmetic (cents, basis points, units of 1e-9 for prices and quantities) and a test reproduces every figure in the table above from the mockup's inputs.
- **ENG-061** · P4 · Buys are limit orders, Day for shares and good till cancelled for coins; sells are market orders (`docs/45-broker-spec.md`).

## 8. Run life cycle

States: `scheduled`, `running`, `complete`, `degraded` (finished with something missing, listed), `failed` (nothing
published). The Daily run screen shows the state, the five agent steps with their finish times, and the result.

- **ENG-070** · P1 · Each step writes a `job_runs` row with start, end, counts, cost and any drop; the Daily run timeline is read from those rows.
- **ENG-071** · P4 · A run publishes its calls and proposals in one final step; a run that fails before that publishes nothing and the previous run's proposals are not touched.
- **ENG-072** · P4 · Waiting proposals from the previous run expire when a new run publishes; an expired proposal can no longer be approved and is graded like any call.
- **ENG-073** · P4 · A run that publishes while the kill switch is on stores calls but creates no proposals, and says so.

### Where the steps join

What must hold whenever a step is cut off, tried again or fails for good. Written down by the Checker, who tests each point
with restarts.

**Research to candidates**

1. Candidates start only when every research step has ended, a failed one included. A missing verdict counts as "=" and never makes a name eligible.
2. The list is written once, from one moment. After a restart the stored list stands.
3. When the broker cannot be read, nothing is stored and the run is degraded. No rows means there is no list, and the manager is not asked; rows with none shown mean a list with nobody on it.

**Candidates to manager**

4. The answer, the record of its call and "no usable answer" are stored in one batch before anyone uses them. After a restart the stored one is used.
5. No usable answer stays that for the whole run: holdings hold, nothing is bought, and the run is degraded. A restart is no second chance.
6. When the step died before storing, asking again is right, and the first asking still counts against the day's cap.
7. The answer belongs to the exact sheet, whose hash is stored with it. A name that is not on the sheet cannot become a call.

**Manager to publish**

8. Cash, positions, open orders, the loss check, the switch and the reason for no buys are read inside publish, in the same try that writes.
9. Nothing changes between that reading and the writing, by the same check as approve and confirm.
10. All or nothing, once a run, in one batch, with a mark of its own: an evening without calls leaves none.
11. From the moment the next evening's run is due, a run that is still going chooses and publishes nothing.
12. An older run never expires a newer run's proposals.
13. When publish fails for good, last evening's proposals are untouched and the run is not "complete".
    When something about the account cannot be read, publish waits for the Workflow's next try, and publishes at the fourth with
    what it has: the calls are kept, a buy that needs the missing figure is refused or blocked. Without the positions it publishes
    nothing, because nobody could say what is held. The run is then not "complete",
    and the Daily run screen says that the account could not be read in full. A wait that worked is no fault.

**After publish**

14. No evening goes by without a word, and each is told once. A run's end and the word about it are one batch: how many of the names were reviewed, and what was not whole. A run that died without an end is told by the next one. A day without any run is told at once when the cron could not start it, and otherwise by the next run or by the cron at 03:20 UTC.
    What a run goes without until somebody sets it up (a provider's key, a source not confirmed for the model, a broker there never was) is told beside it, once, when it appears, changes or goes; the run's record names it every evening. Never a broker does not make a run degraded; the others do. Once there was a broker (an order, or a run that read what is held), none is a fault, told every evening until it is back.
15. The run's end says what was missing. A try for the shares' prices that failed is no fault when a later try, which asks for all of them again, got every one: the run is whole, the failed try stays in `job_runs`, and the practice report says it as a fact. With one name still without its price after the last try, or a price that is not believed, everything counts as it failed. At the end a step of its own, `price check`, looks name by name whether the day's own price is stored, coins included. It has the last word: a run with one missing is not whole, whatever the tries said, and neither is one with a share's price from a single exchange, which stands in until the consolidated feed has its own. When one is missing, the Daily run says in Technicals' row that not all prices are new. A name counts as reviewed when all three checks have a verdict of this run and an agent had something to go by; "complete" and "all" are said only when that is every name. On a day the US market is closed, the word says so. A run ends once: the first end that is written down stands.
16. A run keeps to the data source, the broker, the mode, the models and the version of the code it was started with. They are looked at before every step; when one has changed, no more is asked, decided or published, and the run ends as failed and says why; of proposals that were already stored, and that still wait for an answer or were blocked, the Owner is told all the same. So a deploy during an evening ends it.

## 9. Replay (walk-forward, code-only)

- **ENG-080** · P2 · `replay` runs the code-only rules (Technicals, sizing, risk gate, stops, a fill model) day by day over stored history, reading only data dated before each simulated day, and writes a report to R2, never to this public repository (ADR-013).
  The report opens with what it had prices for: the share of the universe that could be judged, the names that never
  could, and each holding that was without a price, with the number of sessions. A holding whose prices stop keeps its
  last one, so the books balance and only this tells. Below 95%, the history gate's floor, the report says that no figure
  in it may be used. It also says that it is a replay of the past and not what is going to happen.
- **ENG-081** · P2 · A test plants a future-dated row and proves the replay does not read it.
- **ENG-082** · P4 · The Phase 4 replay report states plainly that the AI agents are not replayed on history (a model may already know what happened next), so their worth is measured only on fresh paper days (`docs/55-evaluation-protocol.md`).

## 10. Settings the engine reads (`config/trading.json`; changing a risk value needs the Owner)

| Key | Default | Meaning |
| --- | --- | --- |
| `UNIVERSE_US`, `UNIVERSE_GLOBAL`, `UNIVERSE_CRYPTO` | 100, 30, 20 | universe sizes |
| `UNIVERSE_ALLOW_OTC` | false | over-the-counter symbols |
| `WATCHLIST_SLOTS` | 5 | pinned names |
| `RUN_TIME_LONDON` | 21:15 | daily run start |
| `MANAGER_SHORTLIST` | 12 | candidates shown to the manager |
| `DEFAULT_POSITION_PCT` | 4 | size of a new position |
| `MAX_POSITION_PCT` | 10 | risk gate: position limit |
| `STOP_LOSS_PCT` | 8 | risk gate: stop distance |
| `MAX_NEW_TRADES_PER_DAY` | 3 | risk gate: new trades |
| `DAILY_LOSS_LIMIT_PCT` | 2 | risk gate: daily loss |
| `LIMIT_BUFFER_BPS` | 35 | shares: limit price above the last close |
| `COIN_LIMIT_BUFFER_BPS` | 100 | coins: limit price above the reference price |
| `MIN_ORDER_VALUE_USD` | 1 shares, 10 coins | the smallest order the broker takes (to be confirmed in Phase 5) |
| `WITHOUT_NEWS` | true | the Owner has decided to work without news: no story reaches a model, Sentiment has no opinion and is not asked, and the evening says so once (ADR-023) |
| `TRUSTED_SOURCES` | six sources, in eight spellings | whose news counts for Sentiment (ADR-023); a name is added only on the Owner's word |
| `SENTIMENT_BURST_HOURS`, `SENTIMENT_BURST_MAX` | 3, 2 | stories of one direction within so many hours, and how many of them count for a `+` |
| `SENTIMENT_MIN_SIDED` | 4 | stories that take a side and must be left in that count |
| `CHASE_GUARD_PCT` | 15 shares, 25 coins | no buy after a rise this large in 5 sessions |
| `SPLIT_PRICE_WIDTH_PCT` | 15 | how near a price must lie to a listed split's price, or to the old one, to tell which it is (RSK-033) |
| `APPROVAL_MODE` | manual | every order needs the Owner's tap |
| `AI_DAILY_BUDGET_USD` | 6.00 | hard cap on model spend per run day (ADR-027) |
| `AI_DAILY_TELL_USD` | 1.00 | an evening that cost more is told and nothing is stopped (`docs/70-ops-monitoring.md`) |
| `X_ENABLED`, `X_DAILY_BUDGET_USD` | false, 0 | X posts (off; ADR-008) |
