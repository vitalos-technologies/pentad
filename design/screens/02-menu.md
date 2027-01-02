# 02 Menu

Written by `scripts/gen_design_docs.mjs`; edit `design/screens.meta.json` or the reference, then regenerate.

| | |
| --- | --- |
| Mockup (source of truth) | `design/mockups/02-menu.png` (390 x 703 px) |
| Working copy | `design/reference/screens/02-menu.html` |
| Route | `/menu` |
| Bottom bar tab lit | Today |
| Data | `GET /api/menu` |
| Requirements | APP-103 |

## Purpose

Everything that is not a tab. The menu button opens the same list over the screen (APP-016); this page is its last row, and the address stays.

## Blocks, top to bottom

| Block | Shows and does |
| --- | --- |
| Paper portfolio card | portfolio value with cents; opens Portfolio. In live mode the label reads "Portfolio" |
| Markets | four tiles: Discover, Watchlist, Market news, Calendar |
| Activity | Notifications with the unread count; Price alerts; Order history; Daily run with the last run's state |
| Risk controls | opens Agents; shows "Live locked" until Phase 10 |

## Copy, word for word (sample data from the mockup)

The app shows less of it (ADR-029): `TAKEN_OUT` in `scripts/design_check.mjs` names what stands behind an "i" there.

In reading order. Fixed wording must match exactly; figures, names and dates are sample data from
`packages/shared/fixtures/demo.json` and change with real data. "Sample data" shows only in demo mode.

- Today
- Paper mode
- Menu
- Sample data
- Paper portfolio
- $102,420.00
- Markets
- Discover
- Watchlist
- Market news
- Calendar
- Activity
- Notifications
- Price alerts
- Order history
- Daily run
- Complete
- Risk controls
- Live locked

## Taps in the mockup

| Tap | Goes to |
| --- | --- |
| "Paper portfolio / $102,420.00" | 03 Portfolio |
| "Discover" | 05 Discover |
| "Watchlist" | 06 Watchlist |
| "Market news" | 07 Market news |
| "Calendar" | 08 Calendar |
| "Notifications" | 12 Notifications |
| "Price alerts" | 41 Alert centre |
| "Order history" | 19 Order history |
| "Daily run / Complete" | 14 Daily run |
| "Risk controls / Live locked" | 13 Agents |

## States

- **Loading:** the blocks above as skeletons in their final sizes; no layout shift when data arrives.
- **Empty:** The unread badge is hidden at zero. The run state reads Scheduled, Running, Complete, Incomplete or Failed.
- **Error:** the block that failed says what is missing, such as "The chart could not load", with a retry and what still holds behind the "i"; the rest of the screen stays.
- **Offline:** the last saved data with "Saved 28 Dec, 21:42"; actions that change anything are disabled and say why.

## With real data

No differences in layout.

## Acceptance

- In demo mode, `node scripts/design_check.mjs 02` puts the text within 6 px of the mockup (18 anchors).
- Every tap in the table above works; header and bottom bar behave as on every screen (`design/navigation.md`).
- The four states above are covered by tests (TST-006), and colours, radii and type come only from `design/tokens.json`.
