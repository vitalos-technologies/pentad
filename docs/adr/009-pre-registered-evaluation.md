# ADR-009: Evaluation rules are pre-registered and frozen during the trial

Status: accepted, 29 Dec 2026.

**Context.** It is easy to change a grading rule or a threshold after seeing results and end up believing a system
that only fits its own past. AI agents add a second trap: a model may already know what happened on past dates.

**Decision.** `docs/55-evaluation-protocol.md` is written before the trial and frozen when Phase 9 starts. A change to
rules, prompts, models, limits, data sources or grading during the trial needs the Owner's word and starts a new segment; segments
are never blended. The AI agents are judged only on fresh days, never on replayed history.

**Consequences.** The trial may take longer when something is changed. The result means what it says.
