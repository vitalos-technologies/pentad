# ADR-012: Every order needs the Owner's approval during the trial

Status: accepted, 29 Dec 2026.

**Context.** The mockup's flow is Proposals, "Approve paper trade", Review order, "Confirm paper order". Automatic
trading would be simpler to build and would remove the Owner from the loop he asked to be in.

**Decision.** `APPROVAL_MODE=manual`. Nothing is sent to the broker without the Owner's approve and confirm taps, with
the risk gate re-run at each. The stop-loss is part of the approved buy: placing it, re-placing it each session and the
software stop need no second approval. A sell proposed by the manager needs approval like a buy. Skips and expiries
are recorded and graded.

**Consequences.** The paper result includes the Owner's own choices; the report separates "what Pentad proposed" from
"what was approved" so both can be judged. Automatic approval is a later Owner decision and a new trial segment.
