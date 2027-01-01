# 70 Sectors

Written by hand: this screen has no mockup (ADR-037). It is made of the parts the 20 drawn screens are made of.

| | |
| --- | --- |
| Mockup | none |
| Code | `apps/web/src/screens/intel-markets.tsx` |
| Route | `/intelligence/sectors` |
| Bottom bar tab lit | Today |
| Data | `GET /api/intelligence/sectors` |
| Requirements | INT-031, APP-301 |

## Purpose

Where the news of a whole sector points, and how its prices moved.

## Blocks, top to bottom

| Block | Shows and does | Taken from |
| --- | --- | --- |
| Header | back to Intelligence, the title, the mode, "Sample data" on sample data | 14 Daily run |
| A sector | name, reading and direction, the move of its prices, open risks, how many of its names have a reading; opens to its strongest and weakest names and its newest rows | 05 Discover |
| Credits | who the figures are from, where a source asks for it (INT-012) | 29 Market movers |

## States

- **Loading:** the blocks above as skeletons.
- **Empty:** "No sector has a reading yet."
- **Too few stocks:** "No reading" and "Too few stocks have a reading." Three are needed.
- **Error, offline, signed out:** as on every screen (`design/states.md`).

## Acceptance

- `apps/web/test/intelligence.test.tsx` holds its links and states with every other screen.
- `apps/web/test/new-screens.browser.mjs` opens it at phone size like every later screen.
