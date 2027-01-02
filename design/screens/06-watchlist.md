# 06 Watchlist

Written by `scripts/gen_design_docs.mjs`; edit `design/screens.meta.json` or the reference, then regenerate.

| | |
| --- | --- |
| Mockup (source of truth) | `design/mockups/06-watchlist.png` (390 x 703 px) |
| Working copy | `design/reference/screens/06-watchlist.html` |
| Route | `/watchlist` |
| Bottom bar tab lit | Today |
| Data | `GET /api/watchlist, PUT /api/watchlist, DELETE /api/watchlist/<symbol>` |
| Requirements | APP-107 |

## Purpose

Choose the five that the evening always puts before the manager, and follow up to 45 more.

## Blocks, top to bottom

| Block | Shows and does |
| --- | --- |
| Daily research card | slots in use as segments; the run time |
| Your five | each of the five with a drag handle and Swap; Reorder shows arrows and the star that takes it off. What is followed beyond the five has a list of its own under it, each with its star. Who is swapped out stands there, in the place of the one that came up |
| Add stocks and coins | link row to Discover |
| Note | swaps apply at the next run; open positions are untouched |
| Save watchlist | saves order and members; returns to Today |

## Copy, word for word (sample data from the mockup)

The app shows less of it (ADR-029): `TAKEN_OUT` in `scripts/design_check.mjs` names what stands behind an "i" there.

In reading order. Fixed wording must match exactly; figures, names and dates are sample data from
`packages/shared/fixtures/demo.json` and change with real data. "Sample data" shows only in demo mode.

- Today
- Paper mode
- Watchlist
- Sample data
- Daily research
- 5 of 5
- Agents review these assets each day at 21:15 UK.
- Your five
- Reorder
- NOVA
- Novaline Systems
- Swap
- MERI
- Meridian Cloud
- ORBT
- Orbit · Crypto
- HELX
- Helix Biologics
- KITE
- Kite Energy
- Discover assets
- Swaps apply at the next run. Your open positions stay in your portfolio.
- Save watchlist

## Taps in the mockup

| Tap | Goes to |
| --- | --- |
| "NOVA / Novaline Systems" | 09 Asset detail |
| area at 284, 220 (98 x 238) | 05 Discover |
| "MERI / Meridian Cloud" | 04 Position |
| "Discover assets" | 05 Discover |
| area at 9, 574 (373 x 53) | 01 Today |

## States

- **Loading:** the blocks above as skeletons in their final sizes; no layout shift when data arrives.
- **Empty:** An empty slot shows a dashed row "Add a stock or coin" that opens Discover.
- **Error:** the block that failed says what is missing, such as "The chart could not load", with a retry and what still holds behind the "i"; the rest of the screen stays.
- **Offline:** the last saved data with "Saved 28 Dec, 21:42"; actions that change anything are disabled and say why.

## With real data

What stands behind the "i" of "Daily research" is true for pins and for every other universe name: all are reviewed daily. That a swap applies at the next run is said once something was swapped. When the list is full at 50, the page says before it is saved who goes off it. With more than five slots the heading reads "Your watchlist".

## Acceptance

- In demo mode, `node scripts/design_check.mjs 06` puts the text within 6 px of the mockup (18 anchors).
- Every tap in the table above works; header and bottom bar behave as on every screen (`design/navigation.md`).
- The four states above are covered by tests (TST-006), and colours, radii and type come only from `design/tokens.json`.
