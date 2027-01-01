# ADR-038: Four clearer places

Status: accepted, 1 Jan 2027, by the Owner after seeing the pictures. It changes nothing about what Pentad may trade, spend or decide.

**Context.** A comparison with other trading apps found four places where the mockup, or what was built from it, misleads: a loss in the colour of a
gain, a lit button that could only be refused, a menu row that opened the form of one example name, and a menu too long to find anything in.

**Decision.** This goes before ADR-010 for these four places and for nothing else.

1. **A loss is coral, and nothing is lit while a check fails.** "Since start" on Today and Pentad's figure on Scorecard are coral below zero; their key
   and line stay lime. In place of the lit "Approve paper trade", Proposals has an outlined "Try to approve again", and says from when the check can
   pass where its limit was reached. The checks run anew at each try, as before.
2. **"Price alerts" in the menu opens the list of all alerts** (APP-241). In the walkthrough it opened NOVA's form. "New alert" on the list asks for the
   name first.
3. **Words in place of terms.** Review order says "Good for: One US session" where the mockup has "Time in force: Day", and "Good until: Cancelled" for a
   coin. One "i" beside the first list of Research centre says what F, S, T and the signs mean: the watchlist
   has the letters no longer (ADR-034).
4. **The menu is shorter and its foot stays in sight** (APP-016, APP-202). The drawer shows the screens that no other screen leads to; its search finds
   them all, and the Menu page keeps the whole list. At the left of the foot stands "Go to “Stop all trading”", which opens Agents at that button and
   stops nothing by itself; at the right "Sign out" (APP-023).

**How it is held.** `make design-check` looks for "Good for" in the place of "Time in force" and fails if the old words come back. The test of the
walkthrough's tap areas has the one other target. A test holds what the drawer leaves out to the table in `docs/10-product-spec.md`, section 2, and
each such screen to a link on its parent.

**Alternatives.** "Stop all trading" alone in the foot: in a hurry the tap could be taken for the stop itself. "This US session": in the evening New York
is closed, and the order then lives in the next one.
