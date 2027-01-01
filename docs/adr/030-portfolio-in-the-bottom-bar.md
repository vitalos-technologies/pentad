# ADR-030: Portfolio in the bottom bar

Status: accepted, 30 Dec 2026, by the Owner: "Add portfolio icon to the bottom nav". The bar has six places since ADR-039. It changes nothing about what Pentad may trade, spend or decide.

**Context.** The mockup's bar has four places. What is owned was two taps away, behind the value on Today or in the menu.

**Decision.** This goes before ADR-010 for the places of the bottom bar and for the top of Portfolio, and for nothing else.

1. The bar has five places: Today, Portfolio, Proposals, Scorecard, Agents. Portfolio has the menu's own icon, the wallet. The labels are 12 px, the mockup's 13,
   and smaller on a narrow phone: five of them stand in one line at 320 px and with a larger text.
2. Portfolio is a tab screen like the other four: the menu button, the wordmark, the mode and the bell, and no way back to Today.
3. Its place is lit on what belongs to it: Position, Cash ledger, Allocation, Profit and loss, Portfolio history, Closed positions. Position goes back to
   Portfolio as before. Order history stays under Today.

**How it is held.** `make design-check` measures the bar on each of the 20 screens, which it didn't before: each label in the middle of its fifth, at one
height, within the same tolerance as every other text (`BAR` in `scripts/design_check.mjs`). The walkthrough's tap areas still lead where they led.

**Consequences.** At 180 px, a small phone with everything twice as large, a place is about 34 px wide and 64 px tall: five times 44 px don't fit there.
