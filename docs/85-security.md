# Security

Pentad holds keys that can place orders. The design goal: a mistake or an attack ends in "nothing was sent", not in a
trade.

## 1. Who can do what

| Actor | Can | Cannot |
| --- | --- | --- |
| The Owner (signed in through Cloudflare Access) | read everything; approve, confirm, skip, cancel; pin; set alerts; use the kill switch | change a limit or go live from the app |
| The Worker | fetch data, call the model, place orders that passed the gate and the Owner's confirm | place an order without a confirmed proposal |
| An AI agent | return JSON for a fact sheet | fetch, write, call the broker, see a key, see another name's sheet |
| The build agent (Claude Code) | everything in `CLAUDE.md` section 3 | anything in section 4 |
| Anyone else | nothing | reach any route |

## 2. Requirements

- **SEC-001** · P0 · Cloudflare Access protects every hostname and path of preview and production; the policy allows one email; the Worker verifies the Access JWT's signature, audience and email on every request, static files included, and refuses everything while a setting it needs is missing. One service token may read `/api/health` and report there that the live version was looked at, and nothing else (ADR-014).
- **SEC-002** · P0 · Secrets exist only in the Worker's secret store, GitHub Actions secrets and gitignored local files; CI runs a secrets scan on every push and fails on a hit.
- **SEC-003** · P0 · The app receives no provider key, no Access secret and no broker identifier beyond what a screen shows; the API contract test scans responses for key-shaped strings.
- **SEC-004** · P5 · Alpaca keys used in preview and production until Phase 10 are paper keys; the adapter verifies the account kind and refuses a mismatch.
- **SEC-005** · P5 · The only code path that can place an entry order is `confirm`, after two gate passes and an idempotency check; a test enumerates every call site of the broker's place-order function and fails if a new one appears. Exactly one file outside `broker/` may ask for the paper account, with one GET that stores nothing (ADR-041), and a test holds that only the list of routes takes it.
- **SEC-006** · P3 · News, filings and posts are untrusted: stored as data, capped, stripped of markup, wrapped for the model, rendered as plain text, and never able to reach the manager's sheet raw (`docs/31-agents.md` section 7).
- **SEC-007** · P0 · The app sets a strict Content Security Policy (self only; images from the Worker's image proxy), no inline script, no third-party script, no analytics.
- **SEC-008** · P7 · The image proxy fetches only from an allowlist of provider image hosts, enforces type and size, and strips everything but the image bytes.
- **SEC-009** · P0 · Dependencies are pinned by a lockfile; CI runs an audit and fails on a high-severity finding; a new dependency is named in the pull request with its reason.
- **SEC-010** · P5 · Changing routes are idempotent and rate limited. Cloudflare's session and the app's token last 24 hours each, so up to 48 hours can pass between two emailed codes; `confirm` refuses a token older than 24 hours as an extra limit, and nothing takes a young one as proof of a recent sign-in (ADR-018).
- **SEC-011** · P8 · The Cloudflare token for deploys has the narrowest rights Cloudflare offers: this project's two Workers and its two health tokens by name, and reading the sign-in setup and the Workers' addresses. D1 is the exception: Cloudflare has no right for one database alone, so the token can change any D1 database in the account. The wide token that sets things up lasts one day (`KICKOFF.md`).
- **SEC-012** · P8 · A key-rotation walk-through for every secret is in the runbook and was performed once in preview.
- **SEC-013** · P0 · Logs, reports, Pulse files and GitHub issues never contain secret values; a secret posted in an issue counts as leaked: the comment is deleted and the key replaced at the provider (ADR-013).
- **SEC-014** · P5 · No order from a proposal, to buy or to sell, is sent without a passkey proof made for that one order (the stops that Pentad places itself need none): our challenge, used once, 5 minutes at most, tied to the proposal and the figures shown, with "user verified" set. "Resume trading" needs a proof made for it, tied to the stop it ends; stopping never needs one (ADR-018).
- **SEC-015** · P5 · A passkey is added only with a proof from an existing one, except the very first, and after a reset that takes the sign-in, the recovery code from paper and 24 hours in plain sight. Wrong codes never shut the reset; passkeys that exist work on while it runs; a passkey or code counts only in the generation that an object in R2 names, and every restore of the database raises it; every step is told to every device. Stop, skip, removing a passkey and cancelling an order never need one; a protective stop cannot be cancelled by hand at all (ADR-018).

Sign-in: Cloudflare Access sends a one-time code to the Owner's email (no password to keep, no identity provider to
set up). The app's token and Cloudflare's own session last 24 hours each (SEC-010); the Owner can change the method or the length in Access.

The provider keys and the Cloudflare token are secrets of the GitHub environment `pentad`, which only the default branch
may use. A pull request, from a fork or from a branch here, gets none of them, whatever its workflow files say. No
key is a repository secret: any branch here could read one. The keys that can trade or spend (Alpaca, Anthropic) go
to the production Worker alone; preview runs on the fake broker, and refuses to start if it is given one. There are two
Cloudflare tokens: a wide one that sets things up and lasts a day, and a narrow one for deploys (`KICKOFF.md`).

## 3. Threats considered

| Threat | Answer |
| --- | --- |
| A planted headline tries to steer an agent | no tools, validators, band tests, two walls before the manager, the risk gate, the Owner's approval |
| A stolen phone | Access session expiry; an order needs a passkey proof, for which the phone asks a finger, a face or its own code (ADR-018), so the code must be a good one; the kill switch and Alpaca's own controls remain; the runbook says what to do first |
| A leaked paper key | paper money only; new keys at Alpaca first, because the kill switch does not stop someone using the key there; runbook |
| A leaked live key (after Phase 10) | new keys at Alpaca at once; Pentad's caps bind only Pentad, so the Owner disables trading at Alpaca if in doubt; runbook |
| A leaked Cloudflare token | the deploy token cannot change who signs in, and the wide one lasts a day; delete it, read the audit log, put rules and code back; runbook |
| A bug sends an order twice | deterministic `client_order_id`; lookup before retry; duplicate test |
| A bad deploy | preview first; migrations before code; one-command rollback; kill switch |
| The build agent goes beyond its remit | `CLAUDE.md` section 4; live unlock and limits are outside its reach; another session reviews each change; the Owner's stops |
