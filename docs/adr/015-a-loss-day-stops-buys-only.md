# ADR-015: A 2% loss day stops buys only

Status: **proposed**, 29 Dec 2026. Not in force until the Owner confirms it himself (Q-011). It loosens the risk gate, so
`CLAUDE.md` section 4 reserves it for him.

**Context.** `docs/00-plan.md` says "no new buys after a 2% daily loss". `docs/33-risk-gate.md` went further: reaching the
limit blocked sells too, and turned the kill switch on. On a bad day the Owner could then not sell through Pentad.

**Decision.** When the daily loss reaches the limit:

- Buys stop until the next day's evening run, also when the value recovers in between. Open buy orders are cancelled and
  waiting buy proposals expire.
- Sells, resting stops and the software stop carry on.
- The kill switch is not turned on. Its other three triggers stay, and while it is on it still blocks sells.

The limit itself stays at 2%.

**Consequences.** The Owner can get out of a position on the day he is most likely to want to. The gate takes one more
input, whether buys are stopped, and blocks a buy when that is unknown. The evening run compares the day just ended with
the close before it.
