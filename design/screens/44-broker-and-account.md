# 44 Broker and account

Written by hand: this screen has no mockup (ADR-026). It is made of the parts the 20 drawn screens are made of.

| | |
| --- | --- |
| Mockup | none; pictures of it are on the branch `claude/screens`, `44-broker-and-account/` |
| Code | `apps/web/src/screens/broker-account.tsx`; `services/worker/src/routes/broker.ts` |
| Route | `/account` |
| Bottom bar tab lit | Agents |
| Data | `GET /api/broker` |
| Requirements | APP-244 |

## Purpose

How the connection to Alpaca stands, and what the account lets Pentad do.

## Blocks, top to bottom

| Block | Shows and does | Taken from |
| --- | --- | --- |
| Header | back to Menu, "Broker and account", "Paper mode", "Sample data" on sample data | 03 Portfolio |
| First line | the state in words; under it, in sight, what only the Owner can do; what explains it behind the "i" (ADR-029) | 13 Agents |
| Connection | paper or live, the last good answer, that live is locked | 13 Agents |
| What the account allows | trading, parts of a share, selling short, borrowing | 13 Agents |
| Buying power | the figure of the Cash ledger | 13 Agents |
| Last comparison | its result and time, and a try that failed since | 13 Agents |
| Links | Reconciliation, Cash ledger | 03 Portfolio |

## Rules

- No account number stands there, not in part either, and no key or part of one. The answer has no field for them.
- There is no button: nothing on it connects, resets or resumes anything.
- "Not allowed" is right for selling short and borrowing: Pentad buys only when Alpaca says so (BRK-004).
- What Alpaca did not say is "Not known".
- Amounts follow the eye on Today (APP-015).

## States

- **One for each word of the list:** `ok`, `not_set_up`, `late`, `no_answer`, `keys_refused`, `blocked`, `wrong_kind`, `not_safe`.
- **Loading, error, offline, signed out:** as on every screen (`design/states.md`).

## Acceptance

- `services/worker/test/broker-page.test.ts` holds each word on the fake broker, and that no number and no key gets out.
- `apps/web/test/broker-account.test.tsx` holds the words; `apps/web/test/new-screens.browser.mjs` opens it at phone size.
