# ADR-001: Cloudflare only: no servers, no Docker

Status: accepted, 29 Dec 2026.

**Context.** The Owner wants no machine to keep alive: no self-hosted CI, no Docker database stack, no shared server.
Pentad's workload is small: about 600 web calls and some arithmetic once
a day, plus a few API reads. The Owner already pays for Cloudflare Workers ($5 a month).

**Decision.** Everything runs on Cloudflare: one Worker (API, crons, the Workflow), D1, R2, Access. The app is static
files from the same Worker. Tests and deploys run on GitHub-hosted runners. No VM, no container, no self-hosted runner.

**Consequences.** Nothing for the Owner to keep alive. The design must respect Workers' limits (CPU time, memory,
requests per invocation), which `docs/20-architecture.md` section 3 plans for. Anything that truly needs a long-running
process (none today) would need a new ADR.
