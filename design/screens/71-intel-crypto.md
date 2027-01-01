# 71 Crypto

Written by hand: this screen has no mockup (ADR-037). It is made of the parts the 20 drawn screens are made of.

| | |
| --- | --- |
| Mockup | none |
| Code | `apps/web/src/screens/intel-markets.tsx` |
| Route | `/intelligence/crypto` |
| Bottom bar tab lit | Today |
| Data | `GET /api/intelligence/crypto` |
| Requirements | INT-012, APP-297 |

## Purpose

The mood of the crypto market, and what is known of each coin.

## Blocks, top to bottom

| Block | Shows and does | Taken from |
| --- | --- | --- |
| Header | back to Intelligence, the title, the mode, "Sample data" on sample data | 14 Daily run |
| Mood of the whole market | one figure from 0 to 100 with its word, a scale from fear to greed, the figure of the day before, and the last days as a line. The maker's name stands right under it | 09 Asset detail |
| All coins | the readings of the coins together | 68 |
| Coins | each coin with its own reading and its risk; opens 69 | 06 Watchlist |
| Newest | rows of the feed about coins | 68 |

The mood is one figure for all coins together. No row of a coin repeats it.

## States

- **Loading:** the blocks above as skeletons.
- **No mood today:** "No reading of the market's mood today."
- **No coins:** "No coin is on your list of names."
- **Error, offline, signed out:** as on every screen (`design/states.md`).

## Acceptance

- `apps/web/test/intelligence.test.tsx` holds that the mood is about the whole market and that its maker stands right under it.
- `apps/web/test/new-screens.browser.mjs` opens it at phone size like every later screen.
