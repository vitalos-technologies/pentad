# 37 Risk dashboard

Written by hand: this screen has no mockup (ADR-026). It is made of the parts the 20 drawn screens are made of.

| | |
| --- | --- |
| Mockup | none; pictures of it are on the branch `claude/screens`, `37-risk-dashboard/` |
| Code | `apps/web/src/screens/risk-dashboard.tsx`; `services/worker/src/routes/risk.ts` |
| Route | `/risk` |
| Bottom bar tab lit | Agents |
| Data | `GET /api/risk` |
| Requirements | APP-237 |

## Purpose

What is used of each limit, and what stops buying at the moment.

## Blocks, top to bottom

| Block | Shows and does | Taken from |
| --- | --- | --- |
| Header | back to Menu, "Risk dashboard", "Paper mode", "Sample data" on sample data | 03 Portfolio |
| Buying | "Buying is open", or "No buy passes now" and a row for each reason, all in sight (ADR-029); a row leads to the screen where the Owner sees to it | 13 Agents |
| Not over yet | safety incidents that are not over; a row opens its Incident (40). Not there when there is none | 13 Agents |
| Limits | the largest holding, today's loss and today's new trades, each against its limit, and the stop-loss | 13 Agents |
| Cash | what is in the account, and what open orders and live approvals may still take | 13 Agents |
| Read at | when Alpaca was read for this, or "Not read from Alpaca" | 03 Portfolio |
| Links | the largest holding, Position protection (38), Reconciliation (39), and "Go to “Stop all trading”" on Agents | 03 Portfolio |

## Rules

- Nothing on it acts. It leads to the button and never stops or resumes anything.
- The figures are the risk gate's own: its reading of the account and its check of the day's loss. Nothing is worked out a second time.
- "Buying is open" is said only when every reason was looked at and none holds. Something that could not be read is a reason by itself.
- Amounts follow the eye on Today (APP-015). Percentages stay.

## States

- **Ready:** open, or with its reasons.
- **Nothing held:** "Nothing held, limit 10%".
- **Not connected:** "Alpaca is not connected."; what our own records say stands, the rest is "Not known".
- **Unread:** "Not everything could be read."; "Not known" for each figure that is missing, never zero.
- **Loading, error, offline, signed out:** as on every screen (`design/states.md`).

## Acceptance

- `services/worker/test/risk.test.ts` holds each reason, each figure and everything that can't be read, on the fake broker.
- `apps/web/test/risk-dashboard.test.tsx` holds the words and the hidden amounts; `apps/web/test/new-screens.browser.mjs` opens it at phone size.
