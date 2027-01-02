# ADR-010: The Owner's mockup is the design

Status: accepted, 29 Dec 2026 (Owner: "make as identical as possible", "Do like copy and paste").

**Context.** An earlier design in the Vitalos house style was replaced by the Owner's own 20-screen walkthrough: dark,
lime accent, Montserrat and Figtree, four tabs.

**Decision.** `design/mockups/` is the source of truth for look, layout, copy and navigation. `design/tokens.json`
holds the measured colours, type and sizes. `design/reference/` is a working HTML copy built from those tokens and the
sample data, checked against the mockup's text positions. The app is checked the same way in demo mode
(`make design-check`, 6 px).

**Consequences.** Where the mockup's sample numbers imply a rule (sizing, rounding, the mix), the rule is written to
reproduce them. Where the mockup is inconsistent between pages (header and bar heights differ by a few pixels), one
value is used and noted in `design/README.md`. Real data changes values, never layout. ADR-025 (30 Dec 2026) names what
differs from the mockup since then, ADR-029 (30 Dec 2026) has the app show less text than the mockup, ADR-030 (30 Dec 2026, changed 1 Jan 2027) has three lists
on Today, ADR-039 (1 Jan 2027) gives the bottom bar a fifth place for News and draws every letter lighter, and ADR-038 (1 Jan 2027) changes four places; everything else here stands.
