# 38 Position protection

Written by hand: this screen has no mockup (ADR-026). It is made of the parts the 20 drawn screens are made of.

| | |
| --- | --- |
| Mockup | none; pictures of it are on the branch `claude/screens`, `38-position-protection/` |
| Code | `apps/web/src/screens/position-protection.tsx`; `services/worker/src/routes/protection.ts` |
| Route | `/protection` |
| Bottom bar tab lit | Agents |
| Data | `GET /api/protection` |
| Requirements | APP-238 |

## Purpose

For each holding, two answers side by side: is its stop-loss confirmed at Alpaca, and does Pentad watch its price.

## Blocks, top to bottom

| Block | Shows and does | Taken from |
| --- | --- | --- |
| Header | back to Risk dashboard, "Position protection", "Paper mode", "Sample data" on sample data | 03 Portfolio |
| First line | how many holdings have no full stop-loss at Alpaca, or that every one has | 13 Agents |
| Each holding | its name, which opens the position, how much is held, "At Alpaca" and "Watched by Pentad"; the least protected first | 13 Agents |
| Read at | "The sale can be at a lower price.", in sight, and when Alpaca was read; what a stop-loss is and how long it lasts stand behind the "i" (ADR-029) | 03 Portfolio |
| Link | Order history | 03 Portfolio |

## Rules

- "Confirmed" is said only of a stop-loss that Alpaca showed in this very read and that covers all of the holding. One that is written down or sent, and that Alpaca does not show, is "Sent, not confirmed".
- The rule for "all of it" is the minute's own (`coverOf` in `services/worker/src/broker/stops.ts`). It is not worked out a second time.
- The watch says "Yes" only while the minute's round is on time, the market of the name is open and there is a price that the round would use.
- Nothing on it acts. Prices of a stop-loss are not amounts of money, so they stay when the eye is shut (APP-015).

## States

- **Ready:** each holding with its two answers.
- **Nothing held:** "Nothing is held".
- **Not connected:** "Alpaca is not connected".
- **Unread:** "Holdings not read. Look in Alpaca's own app."; when only the list of orders is missing, "Not known" for each holding. Never "None".
- **Loading, error, offline, signed out:** as on every screen (`design/states.md`).

## Acceptance

- `services/worker/test/protection.test.ts` holds each state on the fake broker, and that nothing is sent.
- `apps/web/test/position-protection.test.tsx` holds the words; `apps/web/test/new-screens.browser.mjs` opens it at phone size.
