# API

The Worker's HTTP API, used only by the app. JSON in and out. Every route is behind Cloudflare Access and the Worker
checks the Access token again. Shapes are Zod schemas in `packages/shared/schemas`; the app and the Worker import the
same ones. The demo fixture (`packages/shared/fixtures/demo.json`) is the worked example of every read.

## 1. Rules

- **API-001** · P0 · Every request must carry a valid Cloudflare Access token for the Owner's email; anything else gets 401 before any work is done. The one exception is the service token that may read `/api/health` and say there that the live version was looked at (ADR-014).
- **API-002** · P0 · Reads are GET and never change state; every change is a POST with an `Idempotency-Key` header and our own address in `Origin`, and repeating a key returns the first result. Four changes run every time instead, because their code is safe to run twice and an old answer can be out of date: `approve`, `confirm` and `skip` of a proposal, and turning the kill switch on. Repeating a key to turn it off is refused, so a late repeat cannot undo a newer "on".
- **API-003** · P0 · Responses carry `as_of` and `mode` (paper or live); errors are `{ "error": { "code", "message" } }` with a message fit to show the Owner. `no_data_yet` carries `mode` as well.
- **API-004** · P0 · Every response is validated against its schema in tests; an API contract test fails if a schema changes without the app's types changing.
- **API-005** · P5 · Changing routes are rate limited (10 a minute) and written in the journal: to `owner_actions`, a change of the passkeys to its own tables.
- **API-006** · P6 · With `DATA_SOURCE=demo` every read returns the fixture's values, so the app can be compared with the mockup.

A name in an address is encoded: `BTC/USD` is `/api/assets/BTC%2FUSD`, and `/asset/BTC%2FUSD` in the app and in the `link` of a notification.

## 2. Reads

| Route | Screen | Returns |
| --- | --- | --- |
| `GET /api/health` | none | build, migrations, secrets present by name, providers' last success, the last good round over the orders, how the broker's account stands in one word (BRK-003), how each watched thing stands (`docs/70-ops-monitoring.md`), the last look at the whole journal in counts, last night's try at the lock on its files, how the last ten evenings' runs ended, and what the last seven days took (OPS-041). The scripts that read it print into a public log, so they print named fields and never this last one |
| `GET /api/today` | 01 | portfolio value and returns, equity series, last run summary, waiting proposals summary, pinned names with signals, price, change, call |
| `GET /api/paper-balance` | 01 | while Pentad has no value of its own: what the Owner's paper account at Alpaca holds, with the time it was read, or that it isn't asked now or didn't answer. Nothing of it is stored (APP-308, ADR-041) |
| `GET /api/menu` | 02 | paper portfolio value, unread count, last run state, live lock |
| `GET /api/names` | lists | every name Pentad covers or has covered, for a field that finds one on the phone. What the Owner types goes into no address, as Cloudflare logs them; a ticker that was picked may |
| `GET /api/now` | the timer | how many are unread (100 at most), the run's state, with names done and expected while it runs, how many proposals wait, how many orders are open, whether trading is stopped, `safety` (APP-262: why it is stopped, whether buys alone are, and which holdings have no working stop-loss with whether a new one is on its way, as the minute's round last found them; null when no round has looked since the last buy filled, or for ten minutes while something is held or on order), and `mark`: a word that changes when any of the records behind the screens changed. Also whether the timer is allowed at all: `refresh`, false while `SCREEN_REFRESH` is `off`. The Owner's own changes move the mark too; what changes by the clock alone doesn't, except the two warnings on Agents that a watch is late, when they begin and when they end. From the database only: it asks no provider, reads under 300 rows on a database of some years (one open page asks up to 5,760 times a day), and up to 10,000 while a run goes on, and never counts as a visit (APP-018, APP-019) |
| `GET /api/activity?filter=&before=` | 21 | what happened, newest first, a page at a time: when, which kind, one line of text, an amount beside it if money moved, and where it leads (APP-125). Each kind has a fixed sentence (`services/worker/src/routes/activity-words.ts`); a kind without one reads "Another event." (APP-255). Thirty to a page; `before` is the `next` of the page before. About 40,000 rows read after three years of records |
| `GET /api/portfolio` | 03 | value, return, invested, cash, mix, holdings |
| `GET /api/allocation` | 25 | what each name, class and sector is of the whole, cash too, all of one time, with the names that have no price and the most one name may be when it is bought |
| `GET /api/profit-loss?range=` | 26 | from one US close to another: the change in value and its parts, which add up to it: gains made, open gains, income, fees, money paid in or out, and what is not explained; the gains by name; names whose cost is not known. The parts are null while there are not two closes |
| `GET /api/portfolio-history?day=` | 27 | every day New York traded since the first stored close, newest first, with the value then or null where nothing was stored; and for one day the cash, the holdings and what happened since the stored close before it. It is never filled with the holdings of today |
| `GET /api/performance?range=` | 43 | how often calls and checks were right, by check, name and sector, and apart from that what the trades earned, by name and sector; each with its number of cases, and below `enough` of them not ranked |
| `GET /api/positions/:symbol?range=` | 04 | position, series with its days, details, manager view with the evening it is from (`run_id`, null while that evening has no report on the name) |
| `GET /api/discover?period=` | 05 | sectors, movers and every name with its group and pin state, each at its newest price with the time of it; the app searches and filters them |
| `GET /api/lines` | lists | the small line of every name on the list (DAT-061): shares over New York's newest session, coins over the last 24 hours, each with the time it is of and the minutes between two points. `null` where none is known |
| `GET /api/watchlist?add=` | 06 | slots, pinned names, and the name about to take a slot |
| `GET /api/news?tab=` | 07 | `tab=all`: the edition (big story, Your stocks, Top stories, Latest, a block for each outlet). Any other: one list, for `names`, `crypto`, `saved` or an outlet; one that is gone is answered with `all`. Beside it the sections there are, Alpaca and each outlet that has something, with the time of what it sent and `ok` or `old` (`silent` for Alpaca when there is nothing of it), and `waits` while nobody is asked. Each stock has its move of today (`change_bps`, null when it isn't known without asking), and a story about one stock the engine's reading of it (`reading`), once for each. It may ask Alpaca and the outlets for headlines first (DAT-062), never for a price |
| `GET /api/pictures/:id` | 07 | one story's picture, by the story's id: only from the news provider's picture host, at most 2 MB, only what is an image by its own first bytes; 404 otherwise |
| `GET /api/calendar?week=` | 08 | week strip, events by day, reminders |
| `GET /api/assets/:symbol` | 09 | price, series with its days and average, the last day and year in figures, what is held, the newest headlines, three verdicts, agreement, waiting proposal, and `waiting`: "Rose too fast: waiting" when the chase guard alone kept it from being bought (ENG-042), or "No buy before …" after a word to the SEC or a grave headline (ENG-044) |
| `GET /api/assets/:symbol/ticket` | 64 | what an order by hand is made from; on the sample only (ADR-036) |
| `GET /api/assets/:symbol/bars?range=` | 09, 10 | candles, average, volume, trend check. `step` is the minutes of one bar for 1D and 1W, and `null` where each is a day |
| `GET /api/alerts?symbol=` | 11 | alerts for a name |
| `GET /api/alerts/all` | 41 | every alert that is set and the newest 50 that are over, each with its state, the price at the last look and when it last went off |
| `GET /api/notifications?filter=` | 12 | today and earlier, unread |
| `GET /api/agents` | 13, 63, 65 | agents, which sources they have, broker state (`broker.state` is one word from a closed list, beside its sentence), limits, device state, switch state |
| `GET /api/universe/waiting` | 13 | the newest list of names that waits for the Owner's word, or null: how many names, who comes in, who goes out with the held first, who was left out and why, whether it can still be used, whether a build is running and how many companies it has read, builds left today. Also when none waits: the list in force with how many names came in and went out, and why the last build the Owner asked for gave no list |
| `GET /api/passkeys` | every screen | passkeys by name and date, whether there has ever been one, what happened to them in the last 7 days, whether there is a recovery code, a reset that is running, and whether any passkey counts after a restore (ADR-018) |
| `GET /api/movers?period=` | 29 | shares and coins apart, from the largest rise to the largest fall, with the days of the two closes compared and how many names lack one of them |
| `GET /api/schedule` | 35 | the next seven runs with what each covers, the weekdays New York is closed as the exchange has published them (`config/market-days.json`), the last complete run, and the days of the last 14 whose run was missing or not whole |
| `GET /api/runs/latest`, `GET /api/runs/:id` | 14 | run state, counts, timeline, result, next run |
| `GET /api/research?run=` | 32 | one finished evening, or the newest: how many names were due, done and pinned, and each name with the sign of its three checks, the call, what changed since each check last had something to judge, at most 14 days back (`on` is that day when it isn't the evening before; null when there is none for the name) and why a check is missing. `compared_with` has that evening's day and whether it was whole |
| `GET /api/research/:symbol?run=` | 33 | one name in one finished evening: for Fundamentals and Sentiment the verdict and what the agent had, as it was stored then, with the figures that were missing and which it rests on; Technicals' figures; the manager's call and reason; which checks point which way. A verdict carried over from an earlier day has that day (`from`) and that day's facts. Headlines are plain text without a link. 404 when the evening did not look at the name |
| `GET /api/decisions?only=&before=` | 34 | every call, a Hold too, or with `only=trades` each to buy or sell; newest first, 40 at a time, `next` for the page after: whether that evening has a report on the name (`has_report`), its reason, the proposal with the limits it failed and the Owner's answer, the order, and the grade with what was graded (`trade` or `call`). A practice evening's calls are marked and have no proposal |
| `GET /api/broker` | 44 | how the broker stands, in one word from the closed list of `broker.state` on Agents, and its last good answer; paper or live, and that live is locked; what the account allows, null when Alpaca did not say; the buying power of the Cash ledger; the last comparison as on Reconciliation. There is no field for an account number or a key (APP-244) |
| `GET /api/cash?filter=&name=&before=` | 24 | the cash at the start and what changed it, newest first, 30 at a time, each line with the cash after it: fills, trades outside Pentad, dividends, fees, transfers, differences the Owner accepted and whatever else Alpaca booked. Beside it the cash at Alpaca and by the records, what is held back (the risk gate's figure, no line of its own) and the buying power, null when either isn't known. `filter` is `all`, `trades`, `income`, `transfers` or `other`; `name` is a ticker (APP-224) |
| `GET /api/risk` | 37 | what is used of each limit, by the risk gate's own reading and check, every reason why no buy passes from a closed list, cash and what is held back, and the incidents that are not over. What could not be read is null and is a reason itself; `open` is said only when every reason was looked at (APP-237) |
| `GET /api/protection` | 38 | each holding, the least protected first: what Alpaca showed as resting in this read (`whole`, `part`, `none`, `selling`, `crumb`, `unknown`), whether a stop-loss is only sent, and whether the watch of the minute stands beside it, with the reason when it does not. The journal's word that a stop rests counts for nothing here. `holdings` is null when they could not be read or no broker is connected, never an empty list (APP-238) |
| `GET /api/reconciliation` | 39 | the last comparison with the broker that finished: `never`, `match`, `apart` or `accepted`, every open difference and order, how many comparisons in a row found something, the last try when it did not finish, what waits for "Was this you?", and whether trading is stopped. From the journal alone; it asks the broker nothing and changes nothing (APP-239) |
| `GET /api/incidents/:id` | 40 | one safety incident, by its own id or by that of the notice that told of it: its kind and cause from closed lists, when it was seen, when it was over (`over_at` null while `state` is `open`, or `unknown` for one from before the record), and what Pentad did meanwhile, from the journal. No stored sentence is passed on (APP-240, APP-255) |
| `GET /api/ai-usage` | 48 | what the model calls of the last 30 London days cost by Pentad's own count, by day, agent and run, beside the daily limit, and the month so far. A day without a count is null and not zero; a call whose cost never came counts at the most it could have cost |
| `GET /api/system` | 47 | prices, research, broker, comparison and notifications, each with a state (`ok`, `bad`, `late`, `off`, `unknown`) and the time of its last success. No text of an error, no address, no name of a key. For the Owner alone: the health check's pass doesn't open it |
| `GET /api/audit?filter=&before=` | 49 | what the Owner did and what Pentad changed, newest first, 40 at a time as `items` with `next` for the page after: when, which kind of a closed list, and the few fields that kind may show (APP-255). `filter` is `all`, `trading`, `security`, `settings` or `system`. A kind that isn't known is `other`, with its time alone. No stored note, no id of a passkey or a device, no code |
| `GET /api/proposals` | 15 | waiting and recently blocked proposals with checks; an expired one says why in `expired_because`: `newer_run`, `stopped`, `daily_loss`, `too_old`, or null when it is not known, here and in every answer that holds a proposal |
| `GET /api/proposals/:id` | 16, 17 | one proposal with its latest risk review and order preview |
| `GET /api/orders/:id` | 18 | order, timeline |
| `GET /api/orders` | 19 | whether trading is stopped, the open questions about things done outside Pentad, and every order, newest first; the app groups them by day, searches and filters |
| `GET /api/lists` | 28 | the Owner's saved lists: name, version, names with whether each is held; how many lists there may be, and the names pinned now |
| `GET /api/trades?filter=&name=&before=` | 30 | every fill once, newest first, 40 at a time as `items` with `next`: name, quantity, price, amount, its order and which part of it; trades made in the broker's own app; and fees, which the broker gives by the day. `filter` is `all`, `buys`, `sells` or `fees`; `name` is one ticker, as picked from `/api/names` |
| `GET /api/closed-positions?before=` | 31 | each time a name was held, from the first buy to nothing, by the last sale, newest first, 40 at a time: how long, how many fills, bought, sold and the outcome before fees and dividends, null where it isn't known. `not_told`: names of which nothing is held any more although no record says how |
| `GET /api/trades/export.csv?filter=&name=` | 30 | the same list as CSV, all pages of it. Figures have no sign; `side` says buy, sell, or in or out for a fee |
| `GET /api/orders/export.csv` | 19 | activity as CSV, newest first: a line for each order, and for each trade, transfer, dividend, fee and split beside them (`kind`). Figures have no sign; `side` says buy, sell, in or out |
| `GET /api/push/key` | 13 | the public key a browser needs to ask for pushes; null while pushes are not set up |
| `GET /api/push/devices` | 12 | who gets notifications: a kind of device, when it was added and last reached, and a mark by which it finds itself; never its address |
| `GET /api/scorecard?range=` | 20 | this trial segment only: both lines with the days to mark, the stats, accuracy, recent calls. `null` where nothing is known yet |
| `GET /api/intelligence` and the routes below it | 68 to 75 | the Intelligence Engine: `docs/36-intelligence.md` section 8 has each route and its shape. Until there are stored rows to read, 503 `no_data_yet` |

## 3. Changes

| Route | Does | Gate |
| --- | --- | --- |
| `POST /api/proposals/:id/approve` | runs the risk gate; says whether it is approved, for 10 minutes, and which checks failed; sends nothing | RSK-003 |
| `POST /api/proposals/:id/challenge` | takes the figures on the screen; returns the question for the passkey to sign, for this order only, for 5 minutes | ADR-018 |
| `POST /api/proposals/:id/confirm` | takes the quantity, limit, stop and maximum cost that were on the screen and the passkey's `proof`, and refuses if the figures are not the proposal's (`screen_differs`), if a send would need a fresh proof (`proof_needed`) or if the proof is wrong (401 `proof_wrong`, which is not a sign-out); runs the gate again; sends the order once; says what happened (`outcome`, `message`), the order's id if there is one, and any failed check | RSK-003, BRK-010 |
| `POST /api/proposals/:id/skip` | records the skip | none |
| `POST /api/orders/:id/cancel` | asks the broker to cancel; returns the final state | BRK-022 |
| `POST /api/universe/let-in` | takes the name of the list on the screen and brings it into force. Only the newest list that waits, whole, at most three days old, and made after the list in force; not while a build runs. A run that has begun keeps its own list. The phone is told each time | the sign-in, no passkey: the list is one Pentad built, and every buy still needs the passkey on a screen that names the share. **To be decided again before real money**, or if an order could ever go without a passkey (ADR-019) |
| `POST /api/universe/build` | builds the list anew, and takes nothing from the request | 3 a London day, a failed one counted; never two at once; not when it might take calls to SEC that are kept for the evening run (`calls_kept`); not from 15 minutes before the evening run until it has ended, or until 22:15 UK when it hangs. The phone is told when the new list comes into force by itself |
| `POST /api/health` | the look at the live version ended well: writes the time, reads nothing of the request, answers 204. It has no `Idempotency-Key` and no `Origin`, because it comes from no page | the health check's service token alone (ADR-014) |
| `PUT /api/watchlist` | saves order and members | at most `WATCHLIST_SLOTS`, universe members only |
| `POST /api/lists`, `PUT /api/lists/:id`, `DELETE /api/lists/:id` | make, change and remove a saved list; each answers like `GET /api/lists` | a name of 40 characters in plain text, 50 names, 20 lists; a change names the `version` it was made on, and 409 means that a newer one is there. It changes no pin and nothing about what is researched or may be bought (APP-228) |
| `POST /api/alerts`, `DELETE /api/alerts/:id` | creates or removes a price alert | none |
| `POST /api/reminders/:id`, `DELETE /api/reminders/:id` | sets or clears the reminder for a calendar event, by the event's id | none |
| `POST /api/news/:id/save`, `DELETE /api/news/:id/save` | saves or unsaves | none |
| `POST /api/notifications/read` | marks read | none |
| `PUT /api/intelligence/alerts` | takes one kind with its switch, level and names, or the quiet hours (`null` for none), and returns all settings; written down as the Owner's action | none |
| `POST /api/push/subscribe`, `DELETE /api/push/subscribe` | takes the browser's own subscription (`endpoint`, `keys`) and turns "Proposal alerts" on; with `alerts_only: true` that switch stays as it is; DELETE turns them off for every device and keeps the devices, for safety notices. Only the push services of Apple, Google, Mozilla and Microsoft are taken, 10 devices at most | none |
| `DELETE /api/push/devices/:id` | removes a device; the others are told | none |
| `POST /api/outside/:id/answer` | `{ "mine": true }` explains something done outside Pentad; `{ "mine": false }` stops all trading | none |
| `POST /api/passkeys/challenge` | returns what making a passkey needs, and the question for an old one to sign unless this is the first, or `with` is `code` while a reset is open | ADR-018 |
| `POST /api/passkeys`, `DELETE /api/passkeys/:id` | stores a new passkey and returns a new recovery code, this once (`new_code`); removes one, without a proof | ADR-018 |
| `POST /api/passkeys/code/challenge`, `POST /api/passkeys/code` | a new recovery code without a new passkey, with a proof. No answer with a code in it is stored for a repeat | ADR-018 |
| `POST /api/passkeys/code/confirm` | takes the new code typed back; only then it replaces the old one | ADR-018 |
| `POST /api/passkeys/reset`, `DELETE /api/passkeys/reset` | starts a reset with the recovery code (422 `wrong_code`); cancels it, without a proof or a code | ADR-018 |
| `POST /api/switch` | `{ "state": "on" }` stops trading, `{ "state": "off", "ends": "<event id>", "proof": … }` resumes it if that is still the newest stop | off needs the Owner's confirm (RSK-023) and a passkey (ADR-018); on never does |
| `POST /api/switch/challenge` | takes `{ "ends": "<event id>" }`; returns the question for the passkey to sign, for ending that stop only | ADR-018 |
| `GET /api/differences`, `POST /api/differences/challenge`, `POST /api/differences/accept` | what Alpaca has and Pentad's records do not explain, the orders that only one of the two has open (`open_at` says which), and `settled` when the last comparison found nothing; the question for the passkey about exactly those figures and orders; takes them over with its proof. Trading stays stopped. 409 `not_now` when they are not fresh, 409 `figures_moved` when they are others by now | ADR-018, BRK-034 |

Confirm carries the figures the Owner saw. When one differs from the stored proposal, nothing is sent. The order is always
made from the stored proposal, never from the request. Its answer says `sent`, `blocked`, `rejected`, `not_sent` (the
broker has no such order, so it may be sent again) or `checking` (the broker did not answer, so it may have been sent).
"Nothing was sent" is said only when that is known.

A route that asks for a passkey, or takes its proof, answers `no_passkey` (409) when none counts, `passkeys_unavailable`
(503) when it cannot be read which ones do, `proof_needed` (409) when a proof is missing, spent or too old, and `proof_wrong`
(401). Questions are counted by themselves, ten a minute as well, so asking never uses up the change it is for.

- **API-010** · P5 · `approve`, `confirm` and `cancel` are covered by tests for: a repeated key, two taps at once, an expired proposal, a proposal blocked on re-check, the switch on, the broker down, and a time-out followed by a lookup.
- **API-011** · P6 · No route returns a secret, a provider key, raw provider payloads or another account's data; a test scans every response in the contract suite for key-shaped strings.
