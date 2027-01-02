# ADR-031: "Sell this holding", the Owner's own sale

Status: part of ADR-036 (accepted by the Owner on 31 Dec 2026), which holds where the two differ. This one says how a sale goes. A button for whole holdings only,
with the same checks and the passkey. One point below is still open and marked so. In force before the paper trial begins (ADR-009).

**Context.** A holding leaves in three ways today: the manager proposes a sale, the stop-loss sells, or the Owner sells in Alpaca's own app. The last one is a
poor way out. The stop-loss there probably holds the shares (BRK-050 finds out), a cancelled one is placed again within about a minute, and Pentad then asks "Was this you?".

**Decision.** Position gets one more button, "Sell this holding".

1. **What it sells.** The whole holding of a name, worked out by the Worker and not by the app, at the market price. Never a part, never a buy, never a name that isn't held. That is ENG-054, unchanged.
2. **The same way as every order.** The tap runs the five checks and the pre-checks as for a proposed sale and opens Review order. Confirm takes the
   Owner's passkey for exactly that order (ADR-018) and runs all checks again. No check is skipped, loosened or added. The tap alone sends nothing.
3. **While trading is stopped it is off,** because the kill switch is one of the checks. After a day's loss limit it works, as every sale does (ADR-016).
4. **The stop-loss stays until the sale can go.** With New York closed, a sale of shares waits in Pentad for the next session, for that one only, and is checked
   once more before it leaves. If it can't leave, the stop-loss is still there or is placed again.
   When the sale meets a stop-loss that is just being renewed, whichever is written first counts: a new stop-loss is cancelled for the sale, and the sale leaves only once
   Alpaca says that it is gone; otherwise nothing is sent, the stop-loss stays and the Owner is told. While a sale is open, no new stop-loss is placed.
5. **One sale for a name.** While the manager's own proposal to sell it waits, the button opens that one. While an order for the name is open, the
   check "An order for this name is already open" holds it back. Two taps, or two devices, never make two orders. Only one order of the
   Owner's own waits for the passkey at a time, whatever the name: a new one is refused and the page leads to the one that waits, which the Owner can drop. A confirmed sale that waits for
   New York holds up no other sale. After the passkey every device gets a notice of the sale, which can't be turned off.
6. **What isn't confirmed ends.** The approval lasts ten minutes. After that the sale is over, holds nothing up, and doesn't stand among the proposals. The Owner taps again.
   An evening run that begins in those ten minutes ends it as well (ADR-036, point 11), and waits for nothing. This is only about a sale that still waits for the
   passkey: one that the Owner has confirmed is never ended by an evening run, and the run neither proposes nor sells the same holding a second time.
7. **Booked as the Owner's own decision.** It is stored as a proposal that no run made: it points at the Owner's action (JRN-002), and there is no call behind it.
   It never stands among the agents' proposals, and Review order says "Your own order" at the
   top, so that one which somebody else started can't pass for theirs. No notification leads to it. Before the passkey it holds no cash and no place. Order history and Activity say "Sold by you". The database's own locks stay as they are: no order without a confirmed proposal on the same terms.
8. **The agents' grades don't change through it.** A call is graded by the market's price and not by the sale. What the sale means for Pentad's line and for the comparison
   with buy and hold stands in `docs/34-journal-and-scorecard.md`, before the trial begins.
9. **The name may be proposed again the next evening,** as after a stop-loss sale and a skipped proposal (Q-009): no wait and no new number. When the Owner sold the
   name by hand in the last 30 days, the proposal says so in one line ("You sold this on 2 Jan."). That is a fact from the journal for the Owner. It never
   stands in the manager's sheet, so the manager's call stays its own.

**Open: a question for the Owner, not built.** While trading is stopped, two ways out of a holding are left:

- Resume trading, sell, stop again: three steps and two touches of the passkey. When Pentad stopped by itself and the cause is still there, it can stop again before the sale is through.
- Alpaca's own app, against a stop-loss that Pentad places again within about a minute.

The question: "May a sale by your own hand leave while trading is stopped, with your passkey and all the other checks?" For it: somebody who presses Stop in alarm may want to
get out next. Against it: "stopped" would no longer mean that nothing goes out, and when the cause is a wrong account or wrong figures, a sale could go out on them. If the answer is
yes, the narrow form is safest: only while the Owner's own Stop is the cause, not one that Pentad pulled. Until he answers it is off.

**Consequences.** One migration comes before the code: a nullable column `origin` on `proposals` (0024, for buys by hand as well, ADR-036), 'owner' or empty for one from a run. Its run and call hold the Owner's action,
and a trigger refuses a row in which the two don't agree. A second one refuses the Owner's yes to a proposal from a run whose call isn't there or says something else, so a
forgotten mark can't make an own order the agents'. Everything that reads proposals has to
cope with one that no run made, among it the lists of an evening, the price's session date at the check, the scores and the reports. Each of them gets a test.
Four things have to hold in the code: the row of its second check is written as for any order, or the weekly report would count the sale as outside the gate; what stands in
place of the run and the call can never be the id of a real one, or its price would become a call's; a sale that the evening proposes for the same name is refused while this one
is open; and the session's day comes from the market's calendar, because there is no run to read it from.
Three more get a test each: when the evening has proposed a sale of the same name as well, the one that is confirmed first wins and the other can't become an order any
more; when the quantity held changes between the tap and the passkey, Confirm refuses, says so and sends nothing; and "Stop all trading" ends the Owner's own sale too.
A sale by hand changes what the trial measures: Pentad's line is then partly the Owner's. The weekly report counts such sales and the trial's
result says how many there were, so that nobody reads Pentad's line as the agents' alone.
