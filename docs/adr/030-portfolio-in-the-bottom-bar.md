# ADR-030: Portfolio is a tab on Today

Status: accepted, 30 Dec 2026, by the Owner: "Add portfolio icon to the bottom nav". Changed on 1 Jan 2027 by the Owner: "Mv the portfolio icon from the the bottom
nav and create a tab for it in the today page under balance", and "I can't find all the 150 lists, also add to to a switchable tabs with the watclilist tab in the
today page". The later wish replaces the earlier one. It changes nothing about what Pentad may trade, spend or decide.

**Context.** The mockup's bar has four places. What is owned was two taps away, behind the value on Today or in the menu. For two days it had a place of its own in
the bar. With News (ADR-039) the bar had six. The list of all names stood on Discover alone, which only the menu and the watchlist lead to.

**Decision.** This goes before ADR-010 for the places of the bottom bar and for what stands under the balance on Today, and for nothing else.

1. The bar has five places: Today, Proposals, News, Scorecard, Agents. The labels are 12 px, the mockup's 13, and smaller on a narrow phone.
2. Under the balance, the run and a waiting proposal Today has three lists, one at a time: **Watchlist**, **All stocks**, **Portfolio**. They look like the three
   ways to fill an order, a control that the mockup has. The one that was open is open again when the Owner comes back.
3. The line above a list says of when its prices are. In the watchlist it has "Edit" beside it, in place of the heading and its sliders; in All stocks their number.
4. All stocks (the Owner's name for it, coins included) is the whole list, one after another, with four chips: All, US, Global, Crypto. Nothing is cut off and no page is turned. Searching stays on Discover.
5. The tab Portfolio has what is held and a way to the whole page, which has the back link to Today again that the mockup gave it. Position, Cash ledger,
   Allocation, Profit and loss, Portfolio history and Closed positions light Today.

**How it is held.** `make design-check` measures the five labels on each of the 20 screens (`BAR` in `scripts/design_check.mjs`). The walkthrough's tap areas still
lead where they led, except that the heading "Watchlist" is a tab now and "Edit" opens the watchlist.

**Consequences.** All stocks is a second answer of the server, asked only when the tab is opened. 150 rows stay light because the phone lays out only those that are
near the screen.
