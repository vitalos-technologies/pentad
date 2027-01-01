# 39 Reconciliation

Written by hand: this screen has no mockup (ADR-026). It is made of the parts the 20 drawn screens are made of.

| | |
| --- | --- |
| Mockup | none; pictures of it are on the branch `claude/screens`, `39-reconciliation/` |
| Code | `apps/web/src/screens/reconciliation.tsx`; `services/worker/src/routes/reconciliation.ts` |
| Route | `/reconciliation` |
| Bottom bar tab lit | Agents |
| Data | `GET /api/reconciliation` |
| Requirements | APP-239 |

## Purpose

Whether Alpaca and Pentad's records agree, as of when, and everything that does not.

## Blocks, top to bottom

| Block | Shows and does | Taken from |
| --- | --- | --- |
| Header | back to Risk dashboard, "Reconciliation", "Paper mode", "Sample data" on sample data | 03 Portfolio |
| First line | what the last comparison found, and "Trading is stopped" when it is; how often in a row stands behind the "i" (ADR-029) | 13 Agents |
| What does not match | a line for each difference and each order, in the words of the card on Agents | 13 Agents |
| Waits for your answer | what was done outside Pentad; a row leads to Order history, where it is answered | 19 Order history |
| Comparison | when the last one finished, and a try that failed since | 13 Agents |
| Link | Agents, where figures are accepted and trading is resumed | 03 Portfolio |

## Rules

- Looking at it clears nothing and resumes nothing. There is no button on it.
- "Everything matches" is said only when the last try finished and found nothing. After a failed one the match before it is told as such, with its time.
- It reads the journal alone. The comparison itself is the broker round's (BRK-030, BRK-031).
- Amounts follow the eye on Today (APP-015).

## States

- **Ready:** everything matches.
- **Apart:** found once, or so many times in a row, with trading stopped or not.
- **Accepted:** "You accepted Alpaca's figures", until the next comparison.
- **Failed:** "The last comparison did not finish".
- **Never, not connected:** "Nothing was compared yet", "Alpaca is not connected".
- **Loading, error, offline, signed out:** as on every screen (`design/states.md`).

## Acceptance

- `services/worker/test/reconciliation.test.ts` holds each state on the fake broker, and that looking writes nothing.
- `apps/web/test/reconciliation.test.tsx` holds the words; `apps/web/test/new-screens.browser.mjs` opens it at phone size.
