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

Four tabs in the bottom bar: **Today**, **Proposals**, **Scorecard**, **Agents**. The menu button opens the
**menu drawer**, the wordmark opens Today (ADR-025). The "Paper mode" pill opens Agents. The bell opens Notifications. Full tap map: `design/navigation.md`.

| # | Screen | Route | Opened from | Tab lit |
| --- | --- | --- | --- | --- |
| 01 | Today | `/` | tab | Today |
| 02 | Menu | `/menu` | its address, and the drawer's last row | Today |
| 03 | Portfolio | `/portfolio` | Today value, Menu | Today |
| 04 | Position | `/portfolio/:symbol` | a holding | Today |
| 05 | Discover | `/discover` | Menu, Watchlist | Today |
| 06 | Watchlist | `/watchlist` | Today, Menu, Discover | Today |
| 07 | Market news | `/news` | Menu, Agents | Today |
| 08 | Calendar | `/calendar` | Menu, Market news | Today |
| 09 | Asset detail | `/asset/:symbol` | any name that is not held | Today |
| 10 | Advanced chart | `/asset/:symbol/chart` | Asset detail chart | Today |
| 11 | Price alert | `/asset/:symbol/alert` | Advanced chart, Position, Menu | Today |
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

A coin's name has a slash, and so has the id of a proposal about one. In an address `~` stands for it: `/asset/BTC~USD`. An
encoded slash (`/asset/BTC%2FUSD`) opens as well, but the file server writes it out again at a reload.

## 3. Shared requirements

- **APP-001** · P0 · The app is a PWA: installable, with a manifest, icons from `design/brand/`, and a service worker that caches the shell so it opens offline and says so.
- **APP-002** · P0 · Design tokens come only from `design/tokens.json`; no colour, radius or font is written by hand in a component.
- **APP-003** · P0 · Fonts are self-hosted (Montserrat 700/800, Figtree 400 to 800); no request leaves for a font host.
- **APP-004** · P6 · The bottom bar shows Today, Proposals, Scorecard, Agents, lights the tab from the table above, and every target is at least 44 by 44 px. Where the mockup stacks rows closer than that, the 44 px around a row's middle belong to it or to the row beside it. What moves money, trading or a passkey always has its 44 px to itself.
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
- **APP-014** · P6 · Wording that names a data source follows the configuration: with X off, Sentiment's line reads "News, bull and bear cases", proposal reasons read "62% bullish in the news", and the third risk-limit row reads "AI budget" with the daily cap; with X on they read as in the mockup.
- **APP-016** · P6 · The menu drawer opens from the menu button on the four tab screens. It has the same destinations as the Menu screen, from one list in the code, a search that also finds a destination by everyday words ("cash", "history", "stop", "security", "research"), and a shortcut that opens the controls for stopping and never switches anything itself. The phone's back, Escape and a tap outside close it, and the focus returns to the button. It fits 320 px. From a width of 1024 px on, the same list stands beside the content.
- **APP-017** · P6 · Every price on a screen says from when it is: its UK time, or the day of the close it is. Today's list has it too. A new answer from our server never makes an old price look new. When no newer price may be asked for that day (`docs/60-capacity-and-budgets.md`), the screen says so.
- **APP-018** · P7 · A screen that stays open keeps itself current. One timer for the whole app asks `GET /api/now` every 15 seconds while a run is going or an order waits for its end (a resting stop-loss is none) and every 30 seconds otherwise, and reads the screen again only when the answer changed. A screen with prices is read again for them as well: with shares once a minute while New York trades, with coins every five minutes, and else not. It rests while the page is hidden or the phone is offline, waits longer after each error, and stops when the sign-in has ended. What changes by the clock alone (a proposal that expires, a market that opens or closes, a check that is overdue) the screen works out from the times it has. Whenever the timer can't ask, is waiting after errors or is off, the screen says so and since when. The answer itself carries `SCREEN_REFRESH`, so `off` reaches a page that is open already; that page asks again when it is next entered or comes back to the front.
- **APP-019** · P7 · Only a person's act counts as the Owner opening the app (ALR-009): entering a screen, a tap, coming back to the app. That is said by the call that belongs to the act; a read without it counts as nobody looking, and `GET /api/now` never counts, whatever it sends. So neither the timer, nor the screen it reads again, nor a second try after an error or a lost connection, nor a reload the app makes by itself can end the repeats of a safety notice. On every screen with a button that changes something (Review order, Proposals with Skip, Cancel order, Resume, "Use this list", accepting differences, a form) the timer never swaps what that button is about: the screen says "This has changed" and offers to load it. Stopping all trading stays possible at once. The timer never sends anything, and an older answer never takes the place of a newer one.

## 4. Screens

Each screen's full spec is `design/screens/NN-name.md`. Activity (21) has no mockup: its page is written with the screen, from the parts the other 20 are made of (ADR-025). The lines below are the behaviour each must have.

- **APP-101** · P6 · Today shows portfolio value, return since start against buy and hold, the equity chart, how many names the last run researched and when, a card for waiting proposals, and the pinned watchlist with each name's three signals, price, day change and call.
- **APP-102** · P6 · Today's proposal card is absent when nothing is waiting, and reads "N proposals to review" with the first one's summary when several are.
- **APP-103** · P6 · Menu shows the paper portfolio value, the four market tiles and the activity rows with the unread count, the last run's state and the live lock.
- **APP-104** · P6 · Portfolio shows value, return, invested and cash, the investment mix (largest-remainder rounding so the shares sum to 100), and holdings with value and return.
- **APP-105** · P6 · Position shows quantity, value, all-time return, a chart with range tabs, average cost, last price, portfolio weight, the resting stop-loss, the manager's latest view, and buttons to set an alert and see history.
- **APP-106** · P6 · Discover lists the whole universe: search by name or ticker, filter by All, US stocks or Crypto, sector tiles with the sector's trend, market movers for the chosen period, and a bookmark that pins or unpins a name.
- **APP-107** · P6 · Watchlist shows the pinned names with their slots, lets the Owner reorder and swap them, and saves; a swap takes effect at the next run and never touches open positions.
- **APP-108** · P7 · Market news shows a feature story and the latest items for Watchlist, Markets or Saved, each with its ticker, age and picture; a story that a verdict of the newest evening used says which agent, and leads to that evening's Daily run, as in the Owner's walkthrough.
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
- **APP-120** · P5 · Review order shows maximum cost, quantity times price, cash before and after, order type, limit, stop-loss, time in force and account, the risk result, and what happens next if the market is closed.
- **APP-121** · P5 · Confirm sends the order once (idempotent), shows Order status, and a failure says what failed and that nothing was sent.
- **APP-122** · P5 · Order status shows filled quantity, limit, cash reserved, the timeline, and Cancel, which asks once more and reports the result.
- **APP-123** · P5 · Order history lists orders by day with search and the All, Pending, Filled and Cancelled filters, and exports the activity as CSV.
- **APP-124** · P6 · Scorecard shows Pentad against buy and hold for 30 days, 90 days and All, points ahead, hit rate, max drawdown, weeks into the trial, each check's accuracy and the recent calls with their grades.
- **APP-125** · P7 · Activity lists what happened, newest first and by day, from the records that are kept anyway: orders, research, alerts, and the system's own events such as a stop. Each line has its time and opens the thing it is about; it can be filtered by these four. Looking at it marks nothing as read. Amounts follow the eye on Today (APP-015), and sample data is labelled as on every screen. Its links lead only to the app's own screens, and what the phone keeps of it goes at sign-out with the rest.
- **APP-126** · P7 · Today shows at most three lines of what is new since the last visit, and a way to all of it. The last visit is remembered on the device only; an absence of less than ten minutes is no new visit. With nothing new the block is absent.

## 5. Calls and signals shown to the Owner

- A **signal** is one check's verdict on a name: `+`, `=` or `-`, shown as `F+ S= T-`.
- A **call** is the manager's view of a name: Buy (mint), Hold (grey) or Sell (coral). On a name that is not held, Sell
  means "would not hold"; it creates no order. Pentad never sells short.
- A **proposal** is a call that would change the portfolio and has passed, or been blocked by, the risk gate.

## 6. What is not in version one

Options, short selling, margin, more than one user, deposits and withdrawals, tax reports, sharing, a public page,
values shown in pounds (everything is in US dollars, as the mockup shows), languages other than English.
