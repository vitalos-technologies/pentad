# ADR-007: One user; the schema is ready for more

Status: accepted, 29 Dec 2026.

**Context.** The Owner asked what "just one user" means. Placing trades or giving trade calls for other people can be
regulated activity in the UK, and nobody on this project is a lawyer. A single user also removes sign-up, billing,
tenant separation and support.

**Decision.** Version one has exactly one user, the Owner, on his own Alpaca account. Cloudflare Access allows one
email. Every account-owned table carries `account_id`, and nothing else is built for other users.

**Consequences.** Opening Pentad to anyone else is a new product decision that starts with a UK solicitor
(`docs/90-compliance.md`), not a setting. The `account_id` column means the data would not need restructuring.
