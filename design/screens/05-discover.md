# 05 Discover

Written by `scripts/gen_design_docs.mjs`; edit `design/screens.meta.json` or the reference, then regenerate.

| | |
| --- | --- |
| Mockup (source of truth) | `design/mockups/05-discover.png` (390 x 845 px) |
| Working copy | `design/reference/screens/05-discover.html` |
| Route | `/discover` |
| Bottom bar tab lit | Today |
| Data | `GET /api/discover` |
| Requirements | APP-106 |

## Purpose

The whole universe: find any major name, see what is moving, pin it.

## Blocks, top to bottom

| Block | Shows and does |
| --- | --- |
| Search | "Search stocks and coins", where the mockup has "names or tickers": by name or ticker across the universe; the sliders icon opens sort and filter (sector, signal, held) |
| Chips | All, US, Global, Crypto. Global: companies of other countries, listed in the US. A group shows all its names, with the count as the list's heading (APP-304) |
| Sector tiles | a horizontally scrolling row; each shows its whole name, on two lines where it is long, and the sector's equal-weight trend over the chosen period, mint when up, coral when down. For Today it is the line within the day (APP-303) |
| Market movers | the largest moves in the universe for Today, Week or Month: logo, ticker, name, sparkline, price, change, and the star that puts it on the watchlist or takes it off. For Today the sparkline is the line within the day up to the price beside it, with the close before dashed; "Lines to 18:20 UK" under the heading where they end earlier (APP-303). All stocks at its foot opens the whole list, with the count as its heading and Market movers only as the way back (APP-304) |
| Research watchlist | how many of the 50 places are in use; opens Watchlist |

## Copy, word for word (sample data from the mockup)

The app shows less of it (ADR-029): `TAKEN_OUT` in `scripts/design_check.mjs` names what stands behind an "i" there.

In reading order. Fixed wording must match exactly; figures, names and dates are sample data from
`packages/shared/fixtures/demo.json` and change with real data. "Sample data" shows only in demo mode.

- Today
- Paper mode
- Discover
- Sample data
- Search names or tickers
- All
- US stocks
- Crypto
- Cloud
- Energy
- Market movers
- LUMA
- Luma Networks
- $84.20
- +4.2%
- KITE
- Kite Energy
- $23.75
- −2.9%
- NOVA
- Novaline Systems
- $412.60
- +1.8%
- VOLT
- Volt Labs
- $51.30
- −1.2%
- ORBT
- Orbit · Crypto
- $57.30
- +0.4%
- Research watchlist
- 5 of 5 slots in use

## Taps in the mockup

| Tap | Goes to |
| --- | --- |
| area at 323, 108 (59 x 56) | 06 Watchlist |
| "NOVA / $412.60 / Novaline Systems" | 09 Asset detail |
| "Research watchlist / 5 of 5 slots in use" | 06 Watchlist |

## States

- **Loading:** the blocks above as skeletons in their final sizes; no layout shift when data arrives.
- **Empty:** Search with no match: "No stock or coin matches." and behind its "i" "Pentad only covers 150 stocks and coins, the largest it can trade. Yours may not be one of them." While the names are ranked by dollars traded (ADR-019): "Pentad only covers 150 large stocks and coins, the ones that are traded most. Yours may not be one of them."
- **Error:** the block that failed says what is missing, such as "The chart could not load", with a retry and what still holds behind the "i"; the rest of the screen stays.
- **Offline:** the last saved data with "Saved 28 Dec, 21:42"; actions that change anything are disabled and say why.

## With real data

A filled star means that it is on the watchlist. Opened from Watchlist it shows the whole list, and says what a tap on a star does.

## Acceptance

- In demo mode, `node scripts/design_check.mjs 05` puts the text within 6 px of the mockup (29 anchors).
- Every tap in the table above works; header and bottom bar behave as on every screen (`design/navigation.md`).
- The four states above are covered by tests (TST-006), and colours, radii and type come only from `design/tokens.json`.
