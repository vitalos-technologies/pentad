# Broker spec

How Pentad connects to Alpaca, what it sends, and how it knows what happened. The broker is an adapter: the engine
talks to an interface, and Alpaca is one implementation, a deterministic fake is another.

## 1. Connection

The Owner signs up with Alpaca and creates paper API keys. They are stored as Worker secrets (`ALPACA_KEY_ID`,
`ALPACA_SECRET_KEY`). The Worker calls Alpaca's trading API over HTTPS with those keys; the phone never sees them.
Paper and live are different hosts and different keys; the adapter picks the host from `TRADING_MODE` and refuses to
start if the keys do not belong to that host's kind of account.

- **BRK-001** · P5 · The `Broker` interface has: account, positions, clock, asset, place order, get order, list open orders, cancel order, list activities; the engine uses nothing else.
- **BRK-002** · P5 · A `FakeBroker` implements the same interface with deterministic fills from recorded prices; every engine and API test runs against it.
- **BRK-003** · P5 · At start-up and on `/api/health` the adapter confirms the account is the kind `TRADING_MODE` says (paper or live) and reports its status without revealing keys. A Worker has no start of its own, so it is asked before the first order each time one is built, and when health is read. Health says how the account stands in one word: right, not of that kind, keys refused, blocked, or able to sell short or borrow; never a figure or its number. All but the first are one and the same warning, "needs a look", because a deploy's log is public and prints it; Agents has the reason. None of them holds up a deploy. While no broker is connected nothing is asked. What a connection needs is handed out in one place, for reading and for orders alike, and it is shut in the code (`broker/connect.ts`): no setting opens it.
- **BRK-004** · P5 · The Agents screen's "Connected" comes from a real account call no older than 5 minutes; on failure it reads "Not connected" with the reason. The screen asks the account itself, and a good answer is kept for a minute. With an order open or something held, the last good round must also be under 10 minutes old, or nobody is watching.

## 2. Orders Pentad sends

| Case | Type | Time in force | Notes |
| --- | --- | --- | --- |
| Buy shares | limit | Day | fractional quantity to 0.001; queues for the next session if the market is closed |
| Sell shares | market | Day | whole position; sent only in market hours; confirmed at another time, it waits in Pentad with its stop in place and is checked again when the market opens; if it could not leave by that session's close it ends, and the Owner is told |
| Buy coins | limit | gtc | limit 1% above the reference price, on the asset's price step; quantity on its increment |
| Sell coins | market | gtc | whole position |
| Stop on shares | stop (sell) | Day, re-placed before each session | quantity = filled quantity |
| Stop on coins | stop-limit (sell) | gtc | limit 1% below the stop |

A stop whose holding is gone is cancelled. One that has sold a part is right for what is left of it, and stays.

A resting stop holds its shares, so a sale first cancels it, reads back that it is closed and reads the position again; only
then is the sale sent. If any of that cannot be read, nothing is sent: a sale that waited for the market goes on waiting, and
one confirmed just now has to be sent again by the Owner. If the sale fails, the stop is placed
again in the next round. That Alpaca holds the shares back is for the probe to confirm (BRK-050).

- **BRK-010** · P5 · Every order carries a `client_order_id` derived from the proposal id and the purpose, with no attempt number; sending the same proposal twice returns the first order and never creates a second.
- **BRK-011** · P5 · An order is sent only by the confirm action after the second gate pass (`docs/33-risk-gate.md`); no other code path can place a buy.
- **BRK-012** · P5 · If the send fails or times out, the adapter looks the order up by `client_order_id` before anything else; one "not found" straight after a time-out proves nothing, so only a "not found" at least a minute later lets the Owner try again, with the same id.
- **BRK-013** · P5 · A Day limit buy that is not filled by the close of its session ends as expired; the proposal is closed as "not filled" and graded as a call. Its session is the first to close after it was sent, so one confirmed on a Friday evening or before a holiday waits for the next trading day, and no evening run in between ends it. One that Alpaca still shows as open an hour after that close is cancelled, and the Owner is told if it stays open.
- **BRK-015** · P5 · A coin limit buy that is not filled is cancelled when the next evening run is due, whether or not that run finishes; the proposal is closed as "not filled" and graded as a call. An order that never reached the broker ends at the same time and frees its name and its cash.
- **BRK-016** · P11 · The Owner's own sale (ADR-031) is an exit like any other: a market order for the whole holding, with its own proposal and one fixed key, after the stop-loss has been moved out of the way. It never buys, never sells a part, and two taps never make two orders. Its proposal names the Owner's action in place of a run and a call.
- **BRK-014** · P5 · Pentad never sends short sales, margin orders, options, or extended-hours orders. It buys only on an account that is set so that it can neither sell short nor borrow. A stop-loss or a sale goes out also when that setting has changed or cannot be read (RSK-021): it only gives back what is held, a share's sale says so to Alpaca (`sell_to_close`), and the Owner is told what changed. No order at all goes out on an account that says it is blocked or is no paper account. While it does not answer, buys wait and a stop-loss or a sale goes out.

## 3. Order life cycle

```
approved -> confirmed -> (a share sale waits for the open) -> submitted -> accepted -> queued (market closed) -> partially filled -> filled
                              \-> rejected          \-> cancelled (by the Owner or the kill switch)   \-> expired
```

Shown to the Owner as: Queued (amber), Filled (mint), Cancelled (grey). The "Pending" filter covers submitted,
accepted, queued and partially filled.

- **BRK-020** · P5 · Order state is learned by polling: every minute while any Pentad order is open (and never when none is), the Worker asks the broker for each open order and its fills and writes each change as an `order_events` row. An order's end is written last, after its fills, snapshot and notification, so a round that was cut short is done again. Only a snapshot that cannot be taken for 10 minutes no longer holds the end back.
- **BRK-024** · P5 · The round runs every minute while an order is open (a sale that waits for the opening counts), something is held or a comparison is due (BRK-030); otherwise it ends after reading the database, and without a connected broker it reads nothing. One round runs at a time: a second one skips. A round asks the broker nothing more after 2 minutes, and one that died gives way after 3. A round that fails leaves a job row. A second cron, every five minutes, reads the database only and tells the Owner once when something needed watching and no round has gone well for 10 minutes, and once more when a close of New York passes meanwhile with a share held: its stop-loss ends at that close and nobody has placed the next one, so until then the notice says that stop-losses stay in place, and from then on that one on shares ends when New York closes; `/api/health` gives the time of the last good round, so that a check from outside can notice when Cloudflare runs neither.
  While a share is held, each round holds Alpaca's clock against its calendar for that New York day, which is asked for once a day. More than five
  minutes from an opening or a close the two must agree, holidays and short days included. When they don't, the Owner is told, once a day for each direction; nothing
  goes by it. A calendar that can't be read says nothing and is asked for again after 15 minutes.
- **BRK-021** · P5 · A fill writes `fills` rows with quantity, price and time from the broker, triggers the protective stop (`RSK-030`), an equity snapshot and a notification.
- **BRK-022** · P5 · Cancel asks the broker, then confirms the final state by reading the order; the screen shows "Cancelled" only after the broker says so, and "Too late: already filled" when that is what happened. The Owner's wish is written down first, so an order that turns up late is still cancelled. A protective stop cannot be cancelled this way.
- **BRK-023** · P5 · The Order status timeline is built from journal events: risk checks passed, approved by you, waiting for market open (with the next session's UK time), awaiting fill, filled or ended.

## 4. Reconciliation

- **BRK-030** · P5 · After every change to an order and every 15 minutes in market hours, positions, cash and open orders at the broker are compared with the journal; cash and quantities must match to the cent and the quantity step; the same job looks for the daily loss limit (RSK-025), then also every hour outside market hours while a coin is held.
- **BRK-031** · P5 · A difference that the journal cannot explain within two polls raises an alert and turns on the kill switch. The second poll comes a minute after the first. The same thing is meant, cash or one name, by whatever amount, so money that keeps leaving stops trading too; so does any difference at all in three finished polls running. A poll that could not finish counts for nothing and forgets nothing. A coin's fee is listed only at the end of the day, so until the day after the trade is over a shortfall up to Alpaca's highest fee (0.25%), in the coin bought or the dollars received, is no difference. What an order says it has filled counts from the order itself while the broker's list does not show the fill yet, to within 0.1% of its value; after 10 minutes of that the round has failed and the Owner is told. The journal keeps the difference; no issue is opened, because issues here are public (ADR-013).
- **BRK-032** · P5 · Something done in Alpaca's own app (a manual trade, a deposit) is recorded as an external event, shown in Order history marked "Outside Pentad", and does not trip the switch when the broker's activity log explains it. For an order, a trade, a transfer or anything unknown the Owner is asked "Was this you?", and no buy passes until he has answered; "No" turns on the kill switch first and as a stop of its own, also after a "Yes", and a "Yes" that comes after a "No" changes nothing. Dividends, fees and splits explain themselves. While a name that was never in the universe is held or on order, no buy passes either: it may be a name Pentad is about to buy, written another way.
- **BRK-033** · P5 · Dividends, splits and fees from the activity log are journalled and included in equity. Alpaca gives them, and deposits, a date and no time: they are kept by that date, and whether one was in the account already when Pentad first looked is told by its id.
- **BRK-034** · P5 · A difference that nothing ever explains would stop trading again after each Resume, so the Owner can take Alpaca's figures over, on Agents, with his passkey, for exactly the figures shown. It is offered only when two finished rounds in a row found each of the differences, the last one went through less than two minutes ago, nothing outside was written down since, and no order of Pentad's own can be part of it: none that Alpaca has not answered for, none that cannot be read, and none with fills still to be listed. An order that Pentad has open and Alpaca does not list is shown beside the figures, by its name. Once Alpaca has said in two rounds in a row that it has no such order, it can be accepted too: it then ends in the records with its proposal, and if it was a stop-loss the next round places a new one. Not beside a gap in the same share that such an order would explain, because it may be the one that filled; nor is that gap offered while an order that was ended so could still fill. An order that was ended so stays in sight for as long as it could still fill: a share's for seven days, longer than its day can last, a coin's until Alpaca has closed it. It is asked for by its own id in every round, trading stopped or not. If it is there after all, it is a difference, it is cancelled at once and the Owner is told; what it had filled goes into the records as its own, and the holding gets its stop-loss like any other, also when one was turned down or placed before that was known. A protective stop that comes back is shown and not cancelled. The other way round counts as well: an order that has ended in the records and is on Alpaca's open list is a difference until it is gone. One that Alpaca knows and only does not list is never offered, because it may still fill. The passkey signs the figures and the orders together, and the same tap sent again after a lost answer is answered as accepted. The gaps are written down as outside events, with the figures he saw. Trading stays stopped until he resumes it. Only the records change: a share whose number changed gets no new stop from it, because it may be a split (RSK-033).

## 5. Paper and live

- **BRK-040** · P5 · In paper mode the account label is "Alpaca paper" everywhere an account is named.
- **BRK-041** · P10 · Live mode needs live keys created by the Owner, `LIVE_UNLOCK`, and the two live caps; the adapter refuses live when any is missing.

## 6. To confirm against the paper account in Phase 5

Listed in `docs/40-data-spec.md` section 9: queuing of Day orders sent after the close; stop orders on fractional
quantities; minimum order value; how the paper engine fills limit orders; rate limits on the trading API.

- **BRK-051** · P10 · The live-readiness report covers, from Alpaca's rules at that time, what applies to the Owner's live account type and size: day-trade limits (a buy stopped out the same day is a day trade), settlement of sale proceeds, fees, and whether Alpaca opens a live account for a UK resident.
- **BRK-050** · P5 · A Phase 5 probe script exercises each case in the table in section 2 against the paper account, records what Alpaca did in `docs/reports/broker-probe.md`, among it when a coin's fee leaves the holding and whether the cash equals the fills to the cent when an order fills in parts, and the spec is corrected where Alpaca differs. One question for it: is a coin's stop-limit refused when the quantity at its limit price is worth less than $10? A holding of $10 to about $11 then cannot have its stop.
