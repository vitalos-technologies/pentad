# ADR-003: D1, not Supabase

Status: accepted, 29 Dec 2026.

**Context.** A free Supabase project has tight limits, and a paid Supabase project would add a
monthly bill and a second platform. Pentad needs a small relational store with insert-only tables and triggers, read by
one user.

**Decision.** Cloudflare D1 (SQLite), one database per environment, inside the Workers plan the Owner already pays for.
Sign-in is Cloudflare Access, so no auth service is needed. Raw payloads and fact sheets go to R2.

**Consequences.** No Docker database stack for local work or CI: tests use SQLite in process. SQLite's limits apply
(one writer, short statements), which suits a once-a-day pipeline. If Pentad ever became a product with many users, the
database choice would be revisited with that product's needs.
