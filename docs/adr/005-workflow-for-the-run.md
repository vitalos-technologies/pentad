# ADR-005: The daily run is a Workflow

Status: accepted, 29 Dec 2026.

**Context.** The run makes hundreds of calls to outside services, any of which can fail or be slow. A single Worker
invocation has CPU and request limits, and a failure near the end should not repeat the beginning.

**Decision.** The run is a Cloudflare Workflow started by a Cron Trigger. Each stage is a step with its own retries and
a deterministic key; research is split into batch steps. Short periodic jobs (order polling, alerts, the stop keeper)
are plain crons.

**Consequences.** A failed step retries alone; a run can be resumed by date. Steps must be idempotent, which the
journal's insert-only design already requires. Exact Workflow limits are re-checked in Phase 0.
