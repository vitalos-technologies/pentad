# 73 Sources

Written by hand: this screen has no mockup (ADR-037). It is made of the parts the 20 drawn screens are made of.

| | |
| --- | --- |
| Mockup | none |
| Code | `apps/web/src/screens/intel-measured.tsx` |
| Route | `/intelligence/sources` |
| Bottom bar tab lit | Today |
| Data | `GET /api/intelligence/sources` |
| Requirements | INT-010, INT-012, INT-021, APP-299 |

## Purpose

Where everything comes from, how it stands, what may be done with it, and what it costs.

## Blocks, top to bottom

| Block | Shows and does | Taken from |
| --- | --- | --- |
| Header | back to Intelligence, the title, the mode, "Sample data" on sample data | 14 Daily run |
| Three figures | sources that work, items in 24 hours, what the AI cost this month | 14 Daily run |
| Sources | each with its state (Working, Late, Down, Off, and Evening for what the evening run reads); opens to what it is for, its last good answer, its share of good answers, storing, AI, how long it is kept, and its credit | 13 Agents |
| On the News page | Alpaca and each outlet that is switched on: its last good answer, or Refused, Sent no news, No answer, Not asked yet. Below them each office whose records stand there, once however many feeds it has (INT-071). It reads what was kept and written down, and asks nobody (ADR-040, ADR-045) | 03 Portfolio |
| AI today | spent, of the engine's daily limit | 13 Agents |
| Finding the right stock | right and found on the sample two AI readers marked, its size and day, and what was set aside | 20 Scorecard |

## States

- **Loading:** the blocks above as skeletons.
- **Engine off:** every source of its own says "Off" and "None yet".
- **Not measured:** "Not measured yet."
- **Error, offline, signed out:** as on every screen (`design/states.md`).

## Acceptance

- `apps/web/test/intelligence.test.tsx` holds its states with every other screen.
- `apps/web/test/new-screens.browser.mjs` opens it at phone size like every later screen.
