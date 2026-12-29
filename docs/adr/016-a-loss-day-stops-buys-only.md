# ADR-016: A 2% loss day stops buys only

Status: accepted by the Owner, 29 Dec 2026. Asked whether to merge the 2% loss rule change, he answered: "Yes to all". It
loosens the risk gate, so `CLAUDE.md` section 4 reserved it for him.

**Context.** `docs/00-plan.md` says "no new buys after a 2% daily loss". `docs/33-risk-gate.md` went further: reaching the
limit blocked sells too, and turned the kill switch on. On a bad day the Owner could then not sell through Pentad.

**Decision.** When the daily loss reaches the limit:

- Buys stop until the next day's evening run has completed its own check, also when the value recovers in between. A late
  or failed run never lifts the stop, and neither does the clock.
- Every open buy at the broker is cancelled, coin buys included, and waiting buy proposals expire.
- The breach is one journal row per London day. The reconciliation job looks for it every 15 minutes in US market hours,
  and every hour outside them while a coin is held. The gate's own check at propose, approve and confirm stays as well.
- "The next day" is counted from the London day of the breach. A breach just after midnight, which only coins can cause,
  therefore stops buys for up to about 45 hours. That is intended: it is the safe side, and one rule covers every case.
- Sells, resting stops and the software stop carry on.
- The kill switch is not turned on. Its other three triggers stay, and while it is on it still blocks sells.

The limit itself stays at 2%.

**Consequences.** The Owner can get out of a position on the day he is most likely to want to. The gate takes one more
input, whether buys are stopped, and blocks a buy when that is unknown. The evening run compares the day just ended with
the close before it.
