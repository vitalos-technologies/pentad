# Product spec

What the Owner sees and can do. The look is in `design/` (mockups first, then `design/screens/NN-*.md` for each
screen's exact copy, data and taps). The rules behind the numbers are in the engine specs. Requirement lines have the
form `id · phase · text`; `COMPLETION.md` is generated from them.

## 1. Principles

1. **The mockup is the design.** Layout, copy, colours and order of every screen follow `design/mockups/`. Where real
   data changes a number or a name, the layout stays.
2. **Nothing is hidden.** Every proposal shows why, every block shows which limit, every call is graded in the open.
3. **Paper mode is always visible** while trading is paper: the "Paper mode" pill, "Alpaca paper", "No real money moves".
4. **One thumb.** The primary action is the lime button at the bottom of the screen. Destructive actions are coral
   outlines and always ask once more.
5. **Copy states only what the code does** (`CLAUDE.md` section 5).

## 2. Structure

Five tabs in the bottom bar: **Today**, **Proposals**, **News**, **Scorecard**, **Agents** (ADR-030, ADR-039). Portfolio is a tab on Today. The menu button opens the
**menu drawer**, the wordmark opens Today (ADR-025). The "Paper mode" pill opens Agents. The bell opens Notifications. Full tap map: `design/navigation.md`.

| # | Screen | Route | Opened from | Tab lit |
| --- | --- | --- | --- | --- |
| 01 | Today | `/` | tab | Today |
| 02 | Menu | `/menu` | its address, and the drawer's last row | Today |
| 03 | Portfolio | `/portfolio` | Today, Menu | Today |
| 04 | Position | `/portfolio/:symbol` | a holding | Today |
| 05 | Discover | `/discover` | Menu, Watchlist | Today |
| 06 | Watchlist | `/watchlist` | Today, Menu, Discover | Today |
| 07 | Market news | `/news` | tab, Menu, Agents | News |
| 08 | Calendar | `/calendar` | Menu, Market news | News |
| 09 | Asset detail | `/asset/:symbol` | any name that is not held | Today |
| 10 | Advanced chart | `/asset/:symbol/chart` | Asset detail chart | Today |
| 11 | Price alert | `/asset/:symbol/alert` | Advanced chart, Position, Alert centre | Today |
| 12 | Notifications | `/notifications` | bell, Menu | Today |
| 13 | Agents | `/agents` | tab, Paper mode pill | Agents |
| 14 | Daily run | `/runs/latest`, `/runs/:id` | Today, Menu, Agents | Agents |
| 15 | Proposals | `/proposals` | tab, Today card | Proposals |
| 16 | Risk review | `/proposals/:id/risk` | a blocked proposal | Proposals |
| 17 | Review order | `/proposals/:id/review` | Approve | Proposals |
| 18 | Order status | `/orders/:id` | Confirm, Order history | Proposals |
| 19 | Order history | `/orders` | Portfolio, Menu, Order status | Today |
| 20 | Scorecard | `/scorecard` | tab, Today chart | Scorecard |
| 21 | Activity | `/activity` | Today, menu drawer, Menu | Today |
| 22 | Search | `/search` | menu drawer, Discover | Today |
| 23 | Manage shortcuts | `/shortcuts` | menu drawer | Today |
| 24 | Cash ledger | `/cash` | Portfolio | Today |
| 25 | Allocation | `/allocation` | Portfolio | Today |
| 26 | Profit and loss | `/profit-loss` | Portfolio | Today |
| 27 | Portfolio history | `/portfolio-history` | Portfolio, Scorecard | Today |
| 28 | Saved watchlists | `/lists` | Watchlist | Today |
| 29 | Market movers | `/movers` | Discover | Today |
| 30 | Trade ledger | `/trades` | Order history, Position | Today |
| 31 | Closed positions | `/closed-positions` | Order history, Profit and loss | Today |
| 32 | Research centre | `/research` | menu drawer, Daily run | Agents |
| 33 | Agent report | `/research/:runId/:symbol` | Research centre, Asset detail, Position | Agents |
| 34 | Decision journal | `/decisions` | menu drawer, Scorecard | Agents |
| 35 | Research schedule | `/schedule` | menu drawer, Daily run | Agents |
| 36 | Earnings calendar | `/earnings` | Calendar | Today |
| 37 | Risk dashboard | `/risk` | menu drawer, Agents | Agents |
| 38 | Position protection | `/protection` | Risk dashboard | Agents |
| 39 | Reconciliation | `/reconciliation` | Risk dashboard, Agents | Agents |
| 40 | Incident | `/incidents/:id` | Notifications, Risk dashboard | Agents |
| 41 | Alert centre | `/alerts` | Menu ("Price alerts"), Price alert | Today |
| 42 | Notification preferences | `/notification-settings` | Notifications | Today |
| 43 | Performance breakdown | `/analytics` | Scorecard | Scorecard |
| 44 | Broker and account | `/account` | menu drawer, Agents | Agents |
| 45 | Security | `/security` | menu drawer | Agents |
| 46 | Display and privacy | `/preferences` | menu drawer | Today |
| 47 | System health | `/system` | menu drawer | Agents |
| 48 | AI usage and costs | `/costs` | menu drawer, Agents | Agents |
| 49 | Audit trail | `/audit` | menu drawer | Agents |
| 50 | Help and glossary | `/help` | menu drawer | Today |
| 51 | Help topic | `/help/:topic` | Help and glossary | Today |
| 52 | Help article | `/help/:topic/:article` | Help topic, Get started | Today |
| 53 | Get started | `/start` | menu drawer | Today |
| 63 | Settings | `/settings` | menu drawer | Today |
| 64 | Buy or sell | `/asset/:symbol/order` | Asset detail | Today |
| 65 | Risk limits | `/settings/limits` | Settings, menu drawer | Today |
| 66 | Learn | `/learn` | menu drawer, Settings | Today |
| 67 | Lesson | `/learn/:lesson` | Learn, its notice | Today |
| 68 | Intelligence | `/intelligence` | menu drawer | Today |
| 70 | Sectors | `/intelligence/sectors` | Intelligence | Today |
| 71 | Crypto | `/intelligence/crypto` | Intelligence | Today |
| 72 | Risks and opportunities | `/intelligence/findings` | Intelligence | Today |
| 73 | Sources | `/intelligence/sources` | Intelligence | Today |
| 74 | Intelligence scorecard | `/intelligence/scorecard` | Intelligence | Today |
| 75 | Intelligence report | `/intelligence/reports/:id` | Intelligence, Stock intelligence | Today |
| 69 | Stock intelligence | `/intelligence/:symbol` | Intelligence, Asset detail, Proposals | Today |
| 77 | Article | `/news/:id` | Market news, another article | News |

A coin's name has a slash, and so has the id of a proposal about one. In an address `~` stands for it: `/asset/BTC~USD`. An
encoded slash (`/asset/BTC%2FUSD`) opens as well, but the file server writes it out again at a reload.

## 3. Shared requirements

- **APP-001** · P0 · The app is a PWA: installable, with a manifest, icons from `design/brand/`, and a service worker that caches the shell so it opens offline and says so.
- **APP-002** · P0 · Design tokens come only from `design/tokens.json`; no colour, radius or font is written by hand in a component.
- **APP-003** · P0 · Fonts are self-hosted (Montserrat 600, Figtree 400 to 600); no request leaves for a font host.
- **APP-004** · P6 · The bottom bar shows Today, Proposals, News, Scorecard, Agents, lights the tab from the table above, and every target is at least 44 by 44 px, on a phone of 320 px and wider (below that the bar's five places share the width, ADR-039). Where the mockup stacks rows closer than that, the 44 px around a row's middle belong to it or to the row beside it. What moves money, trading or a passkey always has its 44 px to itself.
- **APP-005** · P6 · The header of a tab screen shows the menu button (opens the drawer), the wordmark (opens Today), the "Paper mode" pill (opens Agents) and the bell (opens Notifications), with a mark on the bell while something is unread; all other screens show a back link with the parent's name and the pill (ADR-025).
- **APP-006** · P6 · While `DATA_SOURCE=demo`, every screen shows the "Sample data" label exactly where the mockup has it; on real data the label is not rendered.
- **APP-007** · P6 · Every screen has four states: loading (skeleton in the final layout), empty (one line that says what will appear and when), error (what failed, a retry) and offline (last saved data with its time). `design/states.md` has the wording.
- **APP-008** · P6 · Money, percentages, quantities and times are formatted by one module (`packages/core/format`): dollars with thousands separators, a true minus sign, UK times as `21:42`, dates as `28 Dec`.
- **APP-009** · P6 · Positive numbers are mint, negative coral, neutral white; colour is never the only signal (a sign or a word is always there too).
- **APP-010** · P6 · The app passes WCAG 2.2 AA for contrast and focus order; every icon-only control has a label; charts have a text alternative.
- **APP-011** · P6 · The first load ships under 170 KB of JavaScript (gzip), whichever screen is opened first; each screen is a file of its own that is loaded when it is opened, or some seconds after the start; there is no chart library: the app draws its charts itself, the advanced one on screen 10 included.
- **APP-012** · P6 · In live mode (after Phase 10) the pill reads "Live" in coral and every paper-only phrase changes as listed in `design/states.md`; no paper wording can appear in live mode and no live wording in paper mode.
- **APP-013** · P6 · Asset logos are a coloured circle with the name's first letter (colour from a fixed hash of the symbol); no third-party logo is fetched or shown.
- **APP-015** · P6 · The eye on Today hides money amounts on this device (percentages stay) and the choice is remembered on the device only.
- **APP-014** · P6 · Wording that names a data source follows the configuration: with X off, Sentiment's line "reads the news and weighs what speaks for and against", proposal reasons read "62% bullish in the news", and the third risk-limit row reads "AI budget" with the daily cap; with X on they read as in the mockup.
- **APP-016** · P6 · The menu drawer opens from the menu button on every tab screen. It has the destinations of the Menu screen that no other screen leads to, from one list in the code, a search that finds all of them, also by everyday words ("cash", "history", "stop", "security", "research"), and a foot that stays in sight: "Go to “Stop all trading”" at the left, which opens the controls for stopping and never switches anything itself, and "Sign out" at the right. A finger that goes from the left half of the screen to the right draws it in, unless it reads a chart, moves a row or scrolls a list sideways, and a finger to the left closes it. The phone's back, Escape and a tap outside close it too, and the focus returns to the button. It fits 320 px. From a width of 1024 px on, the same list stands beside the content.
- **APP-017** · P6 · Every price on a screen says from when it is: its UK time, or the day of the close it is. A list says it once, beside its heading, and under a price only where that one is of another time (ADR-029). A new answer from our server never makes an old price look new. When no newer price may be asked for that day (`docs/60-capacity-and-budgets.md`), the screen says so.
- **APP-018** · P7 · A screen that stays open keeps itself current. One timer for the whole app asks `GET /api/now` every 15 seconds while a run is going or an order waits for its end (a resting stop-loss is none) and every 30 seconds otherwise, and reads the screen again only when the answer changed. A screen with prices is read again for them as well: with shares once a minute from New York's opening to its close (09:30 to 16:00 there, its holidays and short days known, `config/market-days.json`) and once more after it, with coins every five minutes, day and night, and else not. It rests while the page is hidden or the phone is offline, waits longer after each error, and stops when the sign-in has ended. What changes by the clock alone (a proposal that expires, a market that opens or closes, a check that is overdue) the screen works out from the times it has. Whenever the timer can't ask, is waiting after errors or is off, the screen says so and since when. The answer itself carries `SCREEN_REFRESH`, so `off` reaches a page that is open already; that page asks again when it is next entered or comes back to the front.
- **APP-019** · P7 · Only a person's act counts as the Owner opening the app (ALR-009): entering a screen, a tap, coming back to the app. That is said by the call that belongs to the act; a read without it counts as nobody looking, and `GET /api/now` never counts, whatever it sends. So neither the timer, nor the screen it reads again, nor a second try after an error or a lost connection, nor a reload the app makes by itself can end the repeats of a safety notice. On every screen with a button that changes something (Review order, Proposals with Skip, Cancel order, Resume, "Use this list", accepting differences, a form) the timer never swaps what that button is about: the screen says "This has changed" and offers to load it. Stopping all trading stays possible at once. The timer never sends anything, and an older answer never takes the place of a newer one.
- **APP-021** · P11 · A screen shows names, figures, states and buttons; what explains them opens behind one small "i", the same on every screen (ADR-029). What the Owner has to know without a tap, as that record lists it, is never behind it, nor is a button. The words of each screen have a limit, as it usually looks and in its other states.
- **APP-022** · P11 · The bar at the top (the menu button or the way back, the mode, the bell) stays in place on every screen while the rest scrolls, below the phone's own bar, solid, in a shade that the phone's own bar and the bar at the bottom share, with a thin line once something is behind it. Nothing that is jumped to stands under it.
- **APP-023** · P11 · "Sign out" stands at the end of the menu, apart from the screens and from "Go to “Stop all trading”", and asks once. It clears what Pentad keeps on the phone, but not that amounts are hidden, in every tab; then it ends the sign-in at Cloudflare, and says "You are signed out." only when the Worker has refused. It changes nothing about trading, orders or stop-losses. Security (screen 45) asks with the same question from the same code.

## 4. Screens

Each screen's full spec is `design/screens/NN-name.md`. Activity (21) has no mockup: its page is written with the screen, from the parts the other 20 are made of (ADR-025). The lines below are the behaviour each must have.

- **APP-101** · P6 · Today shows portfolio value, return since start against buy and hold, the equity chart, how many names the last run researched and when, a card for waiting proposals, and three lists, one at a time (APP-306), of which the pinned watchlist comes first, with each name's move, price, day change and call.
- **APP-102** · P6 · Today's proposal card is absent when nothing is waiting, and reads "N proposals to review" with the first one's summary when several are.
- **APP-103** · P6 · Menu shows the paper portfolio value, the four market tiles and the activity rows with the unread count, the last run's state and the live lock.
- **APP-104** · P6 · Portfolio shows value, return, invested and cash, the investment mix (largest-remainder rounding so the shares sum to 100), and holdings with value and return.
- **APP-105** · P6 · Position shows quantity, value, all-time return, a chart with range tabs, average cost, last price, portfolio weight, the resting stop-loss, the manager's latest view, and buttons to set an alert and see history. The name leads to its page, the chart to Advanced chart, and the manager's view to the agents' report of that evening on this name, or to the whole run while there is none.
- **APP-106** · P6 · Discover lists the whole universe: search by name or ticker, filter by All, US, Global or Crypto (APP-304), sector tiles with the sector's trend, market movers for the chosen period, and the star that puts a name on the watchlist or takes it off (APP-107).
- **APP-107** · P6 · Watchlist holds up to 50 names. Its first five are the pinned names of ENG-010: the page shows their slots, lets the Owner reorder and swap them, and saves; a swap takes effect at the next run and never touches open positions. Who is swapped out stays on the list behind the five, in the place of the one that came up; when the list is full the page says, before it is saved, who goes off it. What is followed beyond the five stands in a list of its own and on Today, and reaches nothing of the evening's run. The star of a name, on its own page and on Discover, is filled while the name is on the watchlist; one tap adds it, the next takes it off, it shows at once, and a refusal puts it back and says why. It fills a free place among the five first and goes behind them after that; a place that comes free is never filled by itself. Add stocks and coins, on Watchlist and on Today, opens Discover with the whole list to choose from.
- **APP-108** · P7 · Market news shows a feature story and, below it, the other stories, each with who tells it or its ticker, its age, and a picture or a drawn cover. Saved has what was bookmarked; a story that a verdict of the newest evening used says which agent, and leads to that evening's Daily run, as in the Owner's walkthrough. What the page is made of: APP-305.
- **APP-109** · P7 · Calendar shows a week strip and the earnings and economic events of each day in UK time, with a bell that sets or clears a reminder.
- **APP-110** · P6 · Asset detail shows price and day change, the price against its 200-day average, the three checks with their verdicts and reasons, how many agree, and the waiting proposal if there is one.
- **APP-111** · P6 · Advanced chart shows candles, the 200-day average, volume, a last-price line, range tabs, an indicators menu and the trend check; it links to Price alert.
- **APP-112** · P7 · Price alert lets the Owner choose rises above or falls below, a target, a frequency and push delivery; it states that an alert never places an order.
- **APP-113** · P7 · Notifications lists Today and Earlier, filters by All, Trades, Research and Alerts, marks all read, and each row opens the thing it is about.
- **APP-114** · P6 · Agents shows the five agents with AI or Code, the broker and its connection, Paper selected with Live locked, the risk limits, install and alert state, and "Stop all trading".
- **APP-115** · P5 · "Stop all trading" asks for confirmation, then sets the kill switch (`docs/33-risk-gate.md`) and the screen shows the switch is on and how to turn it off.
- **APP-116** · P6 · Daily run shows the run's state, date and window, counts of assets and proposals, duration, the five-step timeline with times, the result and the next run.
- **APP-117** · P5 · Proposals shows each waiting proposal with position size, limit price, stop-loss, broker, the three reasons, the five risk checks with their values, and Approve and Skip.
- **APP-118** · P5 · Skip records the Owner's skip with the time; the proposal leaves the list and is graded like any other call.
- **APP-119** · P5 · Risk review shows a blocked proposal: what was proposed, the limit, by how much it failed, all five checks, and that no order was sent.
- **APP-120** · P5 · Review order shows maximum cost, quantity times price, cash before and after, order type, limit, stop-loss, how long the order is good for and account, the risk result, and what happens next if the market is closed.
- **APP-121** · P5 · Confirm sends the order once (idempotent), shows Order status, and a failure says what failed and that nothing was sent.
- **APP-122** · P5 · Order status shows filled quantity, limit, cash reserved, the timeline, and Cancel, which asks once more and reports the result.
- **APP-123** · P5 · Order history lists orders by day with search and the All, Pending, Filled and Cancelled filters, and exports the activity as CSV.
- **APP-124** · P6 · Scorecard shows Pentad against buy and hold for 30 days, 90 days and All, points ahead, hit rate, max drawdown, weeks into the trial, each check's accuracy and the recent calls with their grades.
- **APP-125** · P7 · Activity lists what happened, newest first and by day, from the records that are kept anyway: orders, research, alerts, and the system's own events such as a stop. Each line has its time and opens the thing it is about; it can be filtered by these four. Looking at it marks nothing as read. Amounts follow the eye on Today (APP-015), and sample data is labelled as on every screen. Its links lead only to the app's own screens, and what the phone keeps of it goes at sign-out with the rest.
- **APP-126** · P7 · Today shows at most three lines of what is new since the last visit, and a way to all of it. The last visit is remembered on the device only; an absence of less than ten minutes is no new visit. With nothing new the block is absent.

## 4b. Thirty more screens (Phase 11, ADR-026)

They show and do not act; what is unknown, too old or without a price is said to be so. `APP-2NN` is what screen NN needs: 201 to 220 is
what the 20 screens gain, 222 to 250 the new ones (21 is APP-125 and APP-126). No mockups exist for them; each page in `design/screens/` is
written with its screen. Screens 51 to 53, the welcome and the picture while the app opens were ordered by the Owner on 30 December 2026.

**What the 20 screens gain**

- **APP-201** · P11 · On Today what waits for a decision stands above everything that is new, and a run in progress shows how far it has come, from names really finished.
- **APP-202** · P11 · Menu has every other screen below its drawn rows, in the same groups and from the same list as the drawer (APP-016). The drawer shows only those without a parent; every other one is reached from its parent and found by the drawer's search.
- **APP-203** · P11 · Portfolio leads to cash, allocation, profit and loss and history, and says of what time its values are. An order that waits changes no quantity.
- **APP-204** · P11 · Position lists the fills it is made of and leads to the latest report; a part fill adds only what was bought.
- **APP-205** · P11 · A ranking made of closes carries the day of those closes, after a refresh too.
- **APP-206** · P11 · A change of the pinned names that could not be saved puts the last saved order back and says so.
- **APP-207** · P11 · Market news can be filtered by what is held and what is pinned. A story never stands as evidence for a decision made before it arrived.
- **APP-208** · P11 · Calendar shows when New York opens and closes that day; an event that moves takes its reminder along, and there is never a second one.
- **APP-209** · P11 · Asset detail says when a price is from and when the research is from, separately; a new price never changes a stored call.
- **APP-210** · P11 · Advanced chart names the source, the interval and a bar that is not finished; a bar that comes again replaces itself, and the zoom stays.
- **APP-211** · P11 · Price alert leads to all alerts; an alert that was not saved never reads as one that watches.
- **APP-212** · P11 · Notifications keeps a safety incident that is not over apart from messages that are only unread; reading one ends nothing.
- **APP-213** · P11 · Agents leads to risk, account and costs; a daily limit is never shown as money spent.
- **APP-214** · P11 · Daily run counts what is done, missed and still to come, and an older run opens with the facts of its own day. A practice run gives nothing to approve.
- **APP-215** · P11 · Proposals keeps waiting, blocked and replaced ideas apart and says what changed since the last call on that name. One that has expired can't be approved.
- **APP-216** · P11 · Risk review shows the limit as it was at the decision, also after it has changed, and leads to the incident it belongs to.
- **APP-217** · P11 · Review order that changes under the reader shows what it was before beside what it is now, and has to be reviewed again.
- **APP-218** · P11 · Order status lists each fill, what is still open and the broker's time; an older message never reopens an order that has ended.
- **APP-219** · P11 · Order history can be filtered by rejected orders; an order cancelled after a part fill still shows what was bought.
- **APP-220** · P11 · Scorecard leads from each figure to the calls and days behind it, for the same period; a call without a grade is in no rate.

**The new screens**

- **APP-222** · P11 · Search finds screens, names, orders and decisions, in groups. The phone does the searching, in one list that it gets from the server, so what is typed is never sent: it reaches no address, no log and no database, and no late answer can replace a newer one. It is limited in length; recent searches stay on the device and go at sign-out. It looks through every name, the newest 500 orders and the newest decision on each name, and says so when there are older orders. A held name opens Position, any other Asset detail, and every result leads to one of the app's own screens.
- **APP-223** · P11 · Manage shortcuts pins up to five screens to the top of the menu, in an order of the Owner's; a sixth asks which one goes. The pinned names on Today are something else and stay.
- **APP-224** · P11 · Cash ledger begins with the cash at the start and lists what changed it, each thing once: fills, fees, dividends, transfers, trades made outside Pentad, differences the Owner accepted and whatever else the broker booked. Reserved cash is the risk gate's figure and stands apart; an order that is cancelled gives its share back once. Buying power that isn't known is said to be unknown.
- **APP-225** · P11 · Allocation shows weights by name, class and sector, all of one time, beside the limits that apply. A holding without a price is named as not valued, and the weights then say that they aren't complete.
- **APP-226** · P11 · Profit and loss splits the change in value over a period into gains made, changes not realised, income, fees, money paid in or out, and what isn't explained, and these add up to it. Money paid in is no gain, and what isn't explained never hides in one. Where a cost isn't known, the total it belongs to is left out and says why.
- **APP-263** · P11 · Under the value on Today, Portfolio and Position one line says how the last day went, in dollars and per cent, and which day it means: from New York's opening on "since" the last US close, until then "on" the day that is over. It is the calculation of the daily loss limit, so money paid in or out is no gain and the two can't disagree; on Position it is that holding's part. With a price missing it says that it isn't known, never zero.
- **APP-264** · P11 · Below that line, on Portfolio alone, code names the one holding whose gain or loss in dollars was the largest in that time, with its amount. It says which and never why. None is named while the change of one of them isn't known, because that could be the larger.
- **APP-227** · P11 · Portfolio history shows value, cash and holdings as they were at a past close, with what happened that day. A day without a record is a gap and never filled with today's holdings.
- **APP-228** · P11 · Saved watchlists can be made, renamed and removed after a second question. A list is only a way of looking: making, changing or removing one changes no holding, no pin, no alert, and nothing about what is researched or may be bought. Making it the pinned names goes through Watchlist.
- **APP-229** · P11 · Market movers ranks a stated session by its closes and names the close it compares with, stocks and coins apart. Closes never stand as moves of the running session.
- **APP-230** · P11 · Trade ledger lists every fill by day with its order, quantity, price and time, and exports what is shown, through the same guard as the export of Order history. Two part fills stay two lines of one order; fees that come by the day are shown by the day.
- **APP-231** · P11 · Closed positions lists the time from the first buy to zero with its fills, length and outcome. A part sale closes nothing, and a later buy begins a new one.
- **APP-232** · P11 · Research centre lists every name a run was due to research, with its verdicts, what changed since the last run and what was missing. What the letters F, S and T and their signs mean stands behind an "i" beside the first list, and a screen reader hears whole words. How many were due, done and pinned are three figures. A name that wasn't researched has no verdict.
- **APP-233** · P11 · Agent report shows one name in one run as it was stored then: the facts each agent had, its verdict, the manager's reasons and where they disagreed. A missing fact is said to be missing, and one taken from an earlier day has that day's date. Headlines and names of filings are a stranger's text: plain text only, with links only as the 20 screens allow them.
- **APP-234** · P11 · Decision journal follows each call, no trade included, through the limits, the Owner's answer, the order and the grade. A blocked idea has no fill and no grade of a trade.
- **APP-235** · P11 · Research schedule shows the next runs, days New York is closed, the last good run and what was missed, read only. A holiday or a change of the clocks makes no run twice.
- **APP-236** · P11 · Earnings calendar shows past and coming reports, by date alone when the hour isn't confirmed; a missing estimate is missing and never zero. It waits for a provider we may use.
- **APP-237** · P11 · Risk dashboard shows what is used of each limit, what stops buying at the moment, and the way to "Stop all trading". When a state can't be read, it says so and never that all is well.
- **APP-238** · P11 · Position protection compares every holding with the stop-losses that are confirmed at the broker and with those the software watches, as two things. One that is only sent is no protection yet.
- **APP-239** · P11 · Reconciliation shows the last comparison with the broker and every open difference. Looking at it clears nothing and resumes nothing.
- **APP-240** · P11 · Incident shows what set it off, what it touches, what Pentad did, and when it was seen and when it was over, as two times. For that incidents get a record of their own that is only ever added to; for one from before that record the screen shows its notice and says that its end isn't known. When one is over is written by code alone. The record is for reading: neither the switch nor the risk gate ever asks it.
- **APP-241** · P11 · Alert centre lists all price alerts with threshold, state and when each last went off. One that stays past its threshold doesn't go off again unless it was set to. "Price alerts" in the menu opens it, and "New alert" on it asks for the name before anything else.
- **APP-242** · P11 · Notification preferences sets devices, quiet hours and the kinds that aren't about safety. Those kinds are a closed list on the server; whatever isn't on it, a new kind too, is safety and can't be turned off or fall into quiet hours. What the phone refuses never reads as on. Safety notices (ALR-009) stand above quiet hours, and the screen says so.
- **APP-243** · P11 · Performance breakdown compares names, sectors and the checks over one period, with the number of cases beside each. Few cases are shown as a count and not ranked. How often a check was right and what a trade earned are two things.
- **APP-244** · P11 · Broker and account shows the mode, the broker's last answer as a state from a closed list with its time, and that live is locked. No account number stands there, not in part either. That the app is signed in says nothing about the broker.
- **APP-245** · P11 · Security shows of each passkey its name, when it was added, and when and for what it was last used, and whether there is a recovery code and since when; never an id, a key, a counter, a code or its hash. It signs out: the phone is cleared first (saved answers, recent searches, shortcuts, the last visit), without a connection too, and only the choice to hide amounts stays. It says that notifications still come to this phone until the device is removed. That single sign-ins can't be listed or ended here is said, with the place where they can.
- **APP-246** · P11 · Display and privacy holds what this device remembers: hidden amounts, less motion, larger rows, how to install. Amounts that are hidden stay hidden in charts, in Activity and at the next visit.
- **APP-247** · P11 · System health shows prices, research, broker, comparison and notifications each by itself, with its last success. Its data comes from an address of its own, `/api/system`, and nothing is ever built below `/api/health`. It holds states from a closed list and times: no text of an error, no address and no name of a key.
- **APP-248** · P11 · AI usage and costs shows what Pentad has counted by day, agent and run beside the limit, and says that Anthropic's bill may differ. A day without a count is not a day without cost.
- **APP-249** · P11 · Audit trail lists what the Owner did and what the system changed, read only, with filters, by the rule of APP-255. It never holds a proof of a passkey, a recovery code or a key.
- **APP-250** · P11 · Help and glossary explains the signals, paper and live, the states of an order, why a price can be old and how to install, and can be searched and read offline. It leads from the first sign-in to the hard parts, in stages, and explains every screen of the app; its figures come from the settings, and a test compares its names and closed lists with the code. What is typed in its search is sent nowhere and kept nowhere.
- **APP-256** · P11 · Get started lists the set-up as it really stands: Home Screen, two passkeys, recovery code, messages, the list of names, watchlist. Each step leads to where it is done, and one that could not be read is never ticked. A welcome of three cards comes once by itself, only over Today on real data, never while trading is stopped or a passkey reset runs, and can be left at any card.
- **APP-257** · P11 · While Pentad opens, its mark shows for 0.7 seconds from the start of the page and the app loads beneath it. It is part of the page itself, needs no style or script in it, and is not shown on a reload or to whoever comes for another screen than Today.
- **APP-266** · P11 · On Proposals and Asset detail the reasons lead to what they rest on, and one line says what speaks against a buy or a sale: a check that says the opposite, else one that is neutral, which is called undecided, else the strongest figure against it, in the sentence code wrote that evening. On Proposals a check says it in its own row. It opens the agent report at that part, once that evening has finished. A check that isn't against it leads where it always does: Fundamentals and Technicals by the Owner's walkthrough, Sentiment to the name's Intelligence. No model is asked, and with nothing against it there is no line.

**For all of them**

- **APP-286** · P11 · Settings holds in one place what can be set and leads to what is set elsewhere: this phone's messages and hidden amounts, notifications, the account, the limits, stopping, passkeys, help and signing out. It is one tap from the menu. Each switch has one home: what another screen in the app holds is a way there, never a second switch.
- **APP-287** · P11 · Asset detail is the page to trade from (ADR-034): a chart with its ranges in place as a line or candles, what is held with its return (and of when, if the broker didn't answer), the last day and year in figures, and the newest headlines with their source and link. A range that doesn't load leaves the rest of the page as it is.
- **APP-288** · P11 · A row of the watchlist on Today says how far the price has moved since the last close, with a sign and in words a screen reader can say; without a price to compare with it says nothing.
- **APP-289** · P11 · Risk limits changes the maximum position, the daily loss limit and the AI budget within ends that are code, by the rules of ADR-033. Until after the ten practice evenings a change is kept and not in force: the screen names the value in force beside it and says so, before a lower one too.
- **APP-290** · P11 · Buy or sell (ADR-036): a name that is held can only be sold there, always whole, and one that isn't can only be bought, for an amount in dollars. A button on Asset detail and, for what is held, on Position leads to it. It makes a proposal of the Owner's own, which the same checks judge, and goes on to Review order, where "Your own order" stands and the passkey confirms it within ten minutes. While none can be made, the page says why and has no form and no button that could send. The Worker alone decides that; until the paper account is connected by the Owner's word it says "Orders by hand are not open yet".
- **APP-291** · P11 · Learn holds five paths of four short lessons, one for each blade of the mark, and offers the next lesson that isn't done. What is done is kept on the phone and nowhere else, and lights the path's blade.
- **APP-292** · P11 · A lesson is five or six cards of one thought each, with a picture, something to try or a question. It says what Pentad does with the same figures as Help, advises nobody to buy or sell anything, and names no real company.
- **APP-293** · P11 · Learn offers one lesson that isn't done in a small notice, a day after the first look and then after 3, 7 and 14 days while it is left alone. It comes only on Today, Portfolio, Discover, Watchlist, Market news and Scorecard, never while a proposal waits, an order is open, a run goes on, trading is stopped or a passkey reset runs, and it can be turned off in Settings.
- **APP-294** · P11 · News is a place of the bottom bar, between Proposals and Scorecard. It opens Market news, which has the top of a tab, and is lit there and on Calendar; its row in the menu stays (ADR-039).
- **APP-295** · P11 · No letter of the app is drawn heavier than 600. One place, `base.css`, draws each weight of the mockup a step lighter, and no other style names a font file (ADR-039).
- **APP-303** · P11 · The lines on the screens are of the day and move. A list's small line has New York's newest session, or a coin's last 24 hours, from bars within the day (DAT-061), as a smooth curve that is never above or below the two prices it goes between, with the close before as a fine dashed line. It ends at the price written beside it: where that price is later than the last bar, a fainter straight piece leads to it, and the screen says up to when the lines go, with the day when that isn't today. Where the last bar is the later of the two, because the free exchange's newest trade can be some minutes old, the line goes on to that bar. On an open Discover price, change and the end of the line go on together, as often as APP-018 reads them. Rows and sectors are ranked by the newest prices when you enter, come back or choose, and keep their places in between. In the evening run's time (20:45 to 23:00 in London, and as long as a run has no end) the whole list makes do with the prices last known, with their times; a name's own page and Today still ask, and whatever an approval, an order or a stop rests on is asked for at any hour. A line of another day than the price is not drawn: its place stays empty. The dot at the end breathes only while that price is under 15 minutes old and its market open. With `prefers-reduced-motion` nothing of it moves. The ranges 1D and 1W of a name's chart are drawn from finer bars, as a line or as candles, and the daily closes stand in where those don't come. A finger that moves across the chart of a stock, the advanced chart, the line of a holding or the portfolio's own line on Today and Scorecard reads its prices, or what it was all worth (hidden where amounts are): a fine line, a dot and a tag with the price and its day, or its time, go along, always at a price the chart has and never between two. Moving up or down scrolls the page as before, a tap on a line that leads somewhere leads there as before, and soon after the finger is lifted the page is as it was. The arrow keys read the same prices.
- **APP-304** · P11 · Discover's groups are US, Global (companies of other countries, listed in the US) and Crypto. Choosing one shows all of it, with the count as the heading. Under All stand the largest moves, and **All stocks** below them opens the whole list, coins included. A sector's name is never cut off.
- **APP-305** · P11 · Market news is an edition, not one list (ADR-040): a big story of the last twelve hours or none, Your stocks (held, on the watchlist, or with a proposal that waits) with one story for each, then Markets, Economy, Companies, Technology and Crypto with up to four stories each, no stock twice and at most two of one outlet while there are others, and the outlets together at the end. A story's subject is found by plain rules from its headline and its address; one of no subject stands in its outlet's list alone. No story stands twice, and what several outlets tell stands once and says how many others tell it. A wire's ticker counts only where the headline names the stock. One row at the top chooses a section: Your stocks stock by stock, a subject, Saved; an outlet's whole list opens from its name at the end. Between Your stocks and the subjects stands what official bodies published (INT-084). It says how old its news is when that isn't of just now. A section that nothing can fill isn't offered, and a source that sent nothing isn't there. Beside a stock stands its move of today when Pentad has it without asking, and under a story about one stock the engine's stored reading of that stock with its age, worded as the stock's and never as the story's.
- **APP-306** · P11 · Under the balance Today has three lists, one at a time: Watchlist, All stocks, Portfolio. The one that was open is open again when the Owner comes back from a name. Each asks for its answer only when it is opened, and one that doesn't come leaves the rest of Today as it is. Portfolio has what is held and leads to the whole page; it has no place in the bottom bar (ADR-030).
- **APP-307** · P11 · All stocks is the whole list that Pentad looks at, coins included, each with its name, its line, its price and its move, all of them or the US, the global or the crypto ones, with their number and of when the prices are. Searching and filtering stay on Discover, one tap away.
- **APP-308** · P11 · Until Pentad has a value of its own, Today shows what the Owner's paper account at Alpaca holds, with the day and the time it was read, and says that it is Alpaca's practice money, not connected for orders, and no result of Pentad's. It is read with one GET, at most every five minutes, never during the evening run or once its share of the calls is used, and then it says "Not asked just now". No figure of it is stored, by the server or the phone, and nothing Pentad decides or records rests on it. When Alpaca doesn't answer the screen says so, and shows no zero and no old figure. The Owner has said yes to it (ADR-041).
- **APP-310** · P11 · Drawing a page down from its top asks everything on it anew and leaves what stands there until the new figures are here: no screen is emptied for it. The app's mark comes down with the finger and turns until the answers are in. When a newer version of the app is there, this brings it, unless the page holds something that would be lost: a new recovery code, a field with something in it, or a watchlist that isn't saved. While the balance of APP-308 is on its way on a first opening, a block of its size keeps its place, and no dash that looks like an answer.
- **APP-311** · P11 · While Today, Discover, a stock's page or its chart is open, the prices on it come by themselves (ADR-046): coins day and night, shares while New York trades, the first 30 of a list. A new price stands with its move since the same close; on the stock's page and the chart its time, UK time as everywhere, has seconds. It lights up for a moment, green when it rose and red when it fell, and not with less motion. Rows keep their places (APP-019). Once the connection ends, the last price stays and the prices of the minute go on (APP-018). On a sample, on an answer the phone kept and on a page that asks for an order or an alert at a price nothing comes by itself.
- **APP-313** · P11 · On Market news the row of subjects stays in place under the bar while the stories scroll, in the bar's own shade with a thin line once it has stayed. A subject that is tapped there begins at its own top and the row stays where it is. Nothing that is jumped to stands under it. On a very small page the row goes with the rest, to leave room for the stories.
- **APP-314** · P11 · The app begins on Today, or on the screen that a notification or a link opened. The phone's back from there says "Press back again to leave Pentad." for three seconds, and only a second one leaves. Going to Today is going back to that beginning: no screen that was opened since is left behind it. Where older screens still lie behind, as after a notification that was tapped while Pentad was open, nothing is said and back leads to them. Nobody is ever held: in a browser that doesn't tell a page of that step, back leaves at once, as before.
- **APP-315** · P11 · Signed out looks the same on every screen that wants a sign-in: Pentad's mark among the five agents, "You are signed out.", why, one button "Sign in", and how the sign-in goes. None of the screen's own title, choices or figures stands beside it. An act that was cut off keeps its own words (APP-007).
- **APP-316** · P11 · The chart on a stock's page has prices at its side: two to five even figures with a faint line across for each, for the line and for the candles. A figure that a tag would cover is left out, and the line ends before them. The advanced chart stays as the Owner drew it, with its two tags.

**Intelligence (ADR-037, `docs/36-intelligence.md`)**

- **APP-296** · P13 · A chart of these screens has one axis. A day without a value is a gap and never zero, and any day can be read with a finger, the arrow keys or a screen reader.
- **APP-297** · P13 · The mood of the crypto market is shown as one figure for all coins together, with its maker named right under it, and never as a reading of one coin.
- **APP-298** · P13 · Risks and opportunities open to their triggers, what speaks against them, their evidence and what ends them. A third tab says what the news means for each holding. That none is open, or that nothing is held, is said only after a look that succeeded in the last six hours, and when the holdings are known; until then it says "Not known yet."
- **APP-299** · P13 · Sources says of each source how it stands, what may be stored and sent to the AI, and its credit, and shows how well stories are matched to names and what the AI cost against its limit. A share of right turns is told from 20 judged turns on. The scorecard tells of two portfolios only while they run. It lists what the News page asks for itself as well, and the offices whose records stand on it, each with its last good answer or what it did instead.
- **APP-300** · P13 · Settings opens the alerts of Intelligence in place: each kind on or off, from which level, for which names, and the quiet hours. They are asked for only when opened. While none is sent at all, that stands above them.
- **APP-301** · P13 · Intelligence begins with how the engine itself stands (off, no source that answers, or how many of its own sources work, one that is switched off counted among them), then the market's readings, the day's brief, the names that changed most, open risks and opportunities, sectors, the days ahead and the feed, a page at a time. The other screens of the engine are one tap from it, and it is one entry in the menu.
- **APP-302** · P13 · A name's intelligence has its overall reading with direction, evidence, age and time; the analyst's report, each statement with its kind and one tap from what it rests on; each reading with its parts; the reading and the stories by day; insider trades; company events with the move after them beside the sector's; connected names, marked as inferred; and earlier reports.
- **APP-309** · P13 · An article of Pentad's own has a page (`docs/37-newsroom.md`): a drawn cover, its text with graphics that code filled in, its sources with links and times, and how it was made and checked. One whose record was corrected shows what was changed in place of its text, and one with a figure revised since says so at its head. It has no price, and no advice. Market news lists the three newest under "From Pentad", between Your stocks and Official news, and up to 30 in a section of their own; a stock's page has the newest that names it among its news. A withdrawn one is in no list, an article never leads the page, and while there is none, or the newsroom is off, nothing speaks of them.
- **APP-251** · P11 · On real paper records the figures of money on screens 24, 25, 26, 27, 30, 31, 38, 39 and 43 agree to the cent with the journal and with each other for the same day.
- **APP-252** · P11 · A screen is loaded when it is opened. The app keeps all of them for use without a connection; one that can't be loaded says so and offers to try again, or leads to the sign-in when that is what has ended.
- **APP-253** · P11 · Rows by day with a filter, a search, a next page and a link are one part of the app, used by every screen that is such a list. New rows never move what is being read.
- **APP-254** · P11 · No screen from 21 to 53 acts. Their data comes from GET requests alone, and opening an address changes nothing. What they may change is a closed list: saved watchlists, price alerts, and notification preferences with their devices; shortcuts, display and recent searches stay on the device. Resuming, approving, confirming, accepting a difference and using a new list of names each stay in the one place they have, with the passkey where it is asked for now; a link or a notification leads there and carries no action. A test reads the routes and fails on any other.
- **APP-255** · P11 · In Activity, Incident and Audit trail each kind of record has a fixed sentence and a closed list of fields it may show. A stored note, a reason, the content of a request or the broker's own words are never passed on as they are; a kind that isn't known shows as "another event" with its time.
- **APP-262** · P11 · While trading or buying is stopped, a holding has no working stop-loss, or one of these is not known, every main screen (Today, Menu, Portfolio, Position, Proposals, Market news, Scorecard) says so in one line under the top bar, which stays there with it: what, why, and a tap to where it is put right. Of several the worst is in sight, with how many more there are. What it says comes from `GET /api/now`: closed lists and tickers, no amount, from the database only. What no round has looked at since the last buy filled, or for ten minutes while something is held or on order, is "not known" and never shown as fine. Without a new answer the last line stays, with its time; with none at all it says that nobody knows.
- **APP-265** · P11 · Each trade says in figures what it means: a buy its loss if it sells at its stop-loss, a sale its gain or loss and that its stop-loss is cancelled, a filled order its average price, its total and a sale's gain or loss. A proposal says until when it is good and an approval until when to confirm, and one message under "Proposal alerts" comes two hours before proposals end. A figure that is not known is left out, never zero.
- **APP-268** · P11 · Position has "Sell this holding" (ADR-031): the whole holding at the market price, by way of Review order and the Owner's passkey. It says before the tap is confirmed that the stop-loss is cancelled when the sale goes, and that a sale of shares waits for New York to open. While trading is stopped the button is off and says why. An order made with it reads "Sold by you" wherever orders are listed. A proposal to buy a name that the Owner sold in this way in the last 30 days says on which day; the manager is never told.

## 5. Calls and signals shown to the Owner

- A **signal** is one check's verdict on a name: `+`, `=` or `-`, shown as `F+ S= T-`.
- A **call** is the manager's view of a name: Buy (mint), Hold (grey) or Sell (coral). On a name that is not held, Sell
  means "would not hold"; it creates no order. Pentad never sells short.
- A **proposal** is a call that would change the portfolio and has passed, or been blocked by, the risk gate.

## 6. What is not in version one

Options, short selling, margin, more than one user, deposits and withdrawals, tax reports, sharing, a public page,
values shown in pounds (everything is in US dollars, as the mockup shows), languages other than English.
