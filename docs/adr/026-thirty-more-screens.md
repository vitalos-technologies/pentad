# ADR-026: Thirty more screens, with a gate of their own

Status: accepted, 30 Dec 2026, by the Owner, who sent a list of 50 screens (the 20 there are and 30 more) and said to build them; it reached
the build passed on from another session. It allows nothing that was not allowed before: live data, the broker, live trading, the approval of
each order, the limits and the gates of Phases 0 to 10 stay as they are.

**Context.** The 20 screens show what Pentad proposes and what became of it. They leave open where a figure comes from: which fills, which
report, which cash movement, which comparison with the broker. Nearly every fact for that is in the journal already.

**Decision.**

1. **Thirty new screens,** numbers 21 to 50 in `docs/10-product-spec.md`; 21 is Activity (ADR-025). One requirement each, `APP-2NN` for screen NN.
2. **Phase 11 with its own gate.** It runs beside Phases 7 to 10 and none of them waits for it, the paper trial above all. Phase 6 keeps its 20 screens.
3. **They show and do not act.** No new screen approves, sends, resumes, loosens or clears anything. Where a control exists, the new screen leads to it.
   Reading an incident or a difference changes neither. What little they may change is a closed list with a test (APP-254).
4. **Unknown is never good news.** What was not read, is too old or has no price is said to be so. It never counts as nothing, as zero or as "all clear".
5. **The same figure is worked out once.** Reserved cash is the risk gate's figure; what a holding cost is the average cost in
   `packages/core/src/holding.ts`, for gains too. Two screens can't disagree.
6. **Built, and proven.** A screen's own requirement is ticked by its test on sample data. That its figures of money agree with the journal is
   APP-251, ticked only with real records, after the first paper orders. A page without content counts as neither.
7. **No mockups.** The new screens use the cards, rows, filters and tokens of the 20 and bring no look of their own. The Owner sees pictures of each
   batch. The design match stays with the 20.
   This goes before ADR-010 for what the 20 screens gain, and only for what `APP-201` to `APP-220` name: links, times, filters and lines. They
   stand below what is drawn or in a row of their own, on sample data too, so that every drawn part keeps its words and its place and the
   design match keeps its measure. The Menu screen keeps its drawn rows and has the rest of the list below them, so it and the drawer still
   have one list (APP-016).
   **Amended 1 January 2027:** the whole list made the drawer too long. It shows the screens that no other screen leads to, its search finds
   them all, and Menu keeps the whole list (APP-202). What stops trading and "Sign out" stand in a foot that doesn't scroll (ADR-038).
8. **Loaded when opened** (APP-252), so that the first load stays inside its budget; **one list** (APP-253) for everything that is rows by day.

**Left out, and said so on the screen where one would look for it:** a list of sign-ins with "sign out that device", because the sign-in is
Cloudflare's and gives us none; amounts in other currencies, because we have no source of rates; movers during the session, until it is measured
what a price of a single exchange is worth there. The earnings calendar waits for a provider we may use.

**Alternatives.** Putting these facts on the 20 screens: they were drawn to be read with one thumb in a minute. Making the screens part of
Phase 6: the paper trial would wait for pages that change nothing about what it measures.
