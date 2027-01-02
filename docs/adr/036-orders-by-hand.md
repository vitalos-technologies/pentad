# ADR-036: The Owner can buy and sell by hand

Status: accepted by the Owner, 31 Dec 2026. Asked "Should you be able to buy and sell by hand in Pentad, with the same limits and your passkey, and with your
own trades scored separately from the agents'?", the Owner answered "Yes". It was to be built from 12 to 19 January. On 2 January 2027 the Owner asked for it at once,
so it is built now, after the security review has read it, and stays switched off until the paper account is connected. That is a question of its own, after the tenth practice evening. **Nothing of it is live:** on real data the page says that it is not in use, and the Worker refuses every such order by a switch of its own (`broker/own.ts`).

**Context.** Until now every order begins with a proposal of the agents, which the Owner approves or skips.

**Decision.** The Owner can name a trade too. No limit and no check changes for it.

**The page**

1. An order by hand has a page of its own. Its address holds at most the name, never the side, an amount or a step.
2. No notice, story or text of an agent leads to a form that is filled in, or suggests an amount. The form has no field for free text.
3. The steps are always these: the order is proposed, the gate checks it, Review order shows the figures as they are stored, the Owner's passkey signs exactly those
   (ADR-018), and the gate checks again before anything is sent.
4. It never stands in the list of the agents' proposals. "Your own order" is always visible on it, on Review order too.
5. No session and no assistant ever fills in this form or taps in it. Automatic tests use the sample alone, where nothing can be sent.

**What can be ordered**

6. The Owner gives the name, the side and, for a buy, the amount. The Worker works out the quantity, the limit price and the stop.
7. **A buy** is a limit order with a stop-loss, for a name on the list in force that isn't held yet. It passes every check of `docs/33-risk-gate.md`, the one for grave
   filings (ADR-024) among them, and counts in the same three new trades a day, maximum position, cash and daily loss limit as the agents' buys.
8. **A sale** is always the whole holding. Anything held can be sold, also a name that has left the list. It is built once, together with "Sell this holding" on Position.
9. While only buys are stopped (ADR-016), selling goes on. While trading is stopped there is no order by hand (see open point 3).

**How long and how many**

10. One own order waits for the passkey at a time. After that a buy counts as open until it has ended, also one that waits at Alpaca overnight, and no second buy by hand begins. A sale
    counts only until it is confirmed, so that several holdings can be sold on one evening. At most 20 tries a day.
11. Without the passkey it ends after ten minutes, and in any case with the evening run. Until the passkey it holds no cash and no place among the day's buys, unlike an
    approved proposal of the agents.
12. After each one a notice goes to every device. No setting turns it off.

**In the code and the database**

13. Only the Owner can propose one, with a sign-in no older than Confirm takes (SEC-010). The health check's token (ADR-014) is refused, and a test shows it.
14. The code stands apart. No code of the agents, the pipeline or the run may import it, and a test proves that.
15. The database marks the origin when the row is inserted and never changes it: `origin` is "owner" or empty (migration 0024), and code and screens go by it alone. `run_id` and
    `call_id` may not be empty and hold "owner:" with the action's id; a trigger refuses a row where the two don't agree. No call of the manager's is made up for it.
16. The database takes "owner" in paper mode only.
17. The rules of `docs/46-database.md` hold for both origins: the passkey's proof, one order for each proposal, none for a blocked one, never more than was proposed. Tests
    check each of them in the database itself.

**How it is scored**

18. The Scorecard counts own trades apart, under a heading of their own. They are no calls, so they are in no grade, hit rate or sample of the agents, and the paper
    trial's figures say so.
19. The manager doesn't judge a holding that the Owner bought, and the holding says so. Its stop-loss works like every other.
20. A sale by hand of something the agents bought is marked "by you". Their call stays graded as it is, and the result until the sale counts as theirs.
    The agents may propose the name again; for 30 days that proposal says when the Owner sold it.

**Open points, each with what holds until it is decided**

1. **The same paper account or a second one?** Decided by 5 January. In one account own trades use the same cash and places as the agents', which counting apart doesn't
   undo, and the paper trial asks what Pentad does "run exactly as specified". Default: the same account until the trial's first day; that account is set back to its
   start before the trial, and what is held by hand ends with it. During the trial, no purchase by hand until a second paper account of the Owner's own exists; the
   trial doesn't wait for it. "Sell this holding" stays, and the weekly report lists such sales. This is written into `docs/55-evaluation-protocol.md` before that day
   (ADR-009).
2. **Does "no buy after a steep rise" (ENG-042) hold here too?** Recommended, and the default: yes.
3. **May an own sale leave while the Owner's own Stop is on?** Decided on 3 January. Until then: no.

**Consequences.** The specs of the gate, the database, the API, the notices and the scorecard change in the same commits as the code.
