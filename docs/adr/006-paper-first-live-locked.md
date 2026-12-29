# ADR-006: Paper first; live trading locked

Status: accepted, 29 Dec 2026.

**Context.** Agents that propose trades can be wrong in ways that only show over weeks. The mockup shows "Paper mode",
"Live locked" and "Live trading needs your approval after the paper trial."

**Decision.** Pentad trades only Alpaca's paper account until the Phase 10 gate. Live needs all of: the eight go-live
conditions, the Owner's written go, live keys he creates, `LIVE_UNLOCK` set by him, and two live caps. The build agent
can prepare the switch and cannot trigger it.

**Consequences.** No real money can move by accident or by an agent's decision. The paper trial's result is evidence
that nothing is obviously broken, not proof of an edge; the reports say so.
