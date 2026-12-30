# ADR-022: A burst of news counts for less

Status: accepted, 30 Dec 2026, decided by the Planner. Reversible until the paper trial starts; after that a change begins a new
segment (ADR-009).

**Context.** Sentiment's share counted every story alike. Stories within a few hours are mostly one event told many times by several
outlets, and not separate evidence. So one event could decide the signal by how often it was told.

**Decision.**

- A `+` needs two counts. The first is over all stories, as before. In the second at most 2 stories of one direction within 3 hours
  count, from the oldest on, and at least 4 that take a side must be left. The more cautious one decides.
- A `-` comes from all stories alone. A burst of bad news is not weakened, and no `-` is made by leaving stories out.
- No name is bought whose news is negative once the bullish stories of their busiest 3 hours are left out, with the same minimum of 4.
  This stops buys only; no signal changes and no sale comes of it.
- A sheet still holds the newest 20 stories. Thinning out the busiest hours there would hide a true fall.
- The figures are settings (`config/trading.json`), and every evening's record counts what the rule did.

**Consequences.** The rule can only take a `+` or a buy away. It costs true ones: good news that all came within a few
hours reads `=`, and names with few or mostly neutral stories read "Not enough news" more often. The first practice evenings show how
often, before the trial begins.

What it does and no more: it dampens a burst, it does not stop one. Up to 2 stories of a burst still count, a few stories spread over
the hours count in full, and a name with bad news can still become buyable in some cases as far as Sentiment goes. The other checks,
the limits and the Owner's approval stand behind that.

Not chosen: leaving the busiest hours out of the share altogether. It would stop every burst, and take away many more true `+`.
