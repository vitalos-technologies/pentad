# 12 Notifications

Written by `scripts/gen_design_docs.mjs`; edit `design/screens.meta.json` or the reference, then regenerate.

| | |
| --- | --- |
| Mockup (source of truth) | `design/mockups/12-notifications.png` (390 x 703 px) |
| Working copy | `design/reference/screens/12-notifications.html` |
| Route | `/notifications` |
| Bottom bar tab lit | Today |
| Data | `GET /api/notifications` |
| Requirements | APP-113 |

## Purpose

Everything Pentad told the Owner, newest first.

## Blocks, top to bottom

| Block | Shows and does |
| --- | --- |
| Chips | All, Trades, Research, Alerts |
| Today | rows with a tile, an unread dot, title, body, time; a waiting proposal carries a Review button; Mark all read |
| Earlier | older rows with their date |
| Alert settings | link row to the alerts list and push settings |

## Copy, word for word (sample data from the mockup)

The app shows less of it (ADR-029): `TAKEN_OUT` in `scripts/design_check.mjs` names what stands behind an "i" there.

In reading order. Fixed wording must match exactly; figures, names and dates are sample data from
`packages/shared/fixtures/demo.json` and change with real data. "Sample data" shows only in demo mode.

- Today
- Paper mode
- Notifications
- Sample data
- All
- Trades
- Research
- Alerts
- Mark all read
- Proposal ready
- Buy NOVA · 4% of portfolio
- 21:42
- Review
- Research complete
- All 5 assets reviewed
- NOVA crossed $410
- Price alert triggered
- 19:16
- Earlier
- KITE order filled
- 100 shares sold at $25.10
- 23 Dec
- ORBT proposal blocked
- Position limit exceeded
- 21 Dec
- Alert settings

## Taps in the mockup

| Tap | Goes to |
| --- | --- |
| "Proposal ready / 21:42 / Buy NOVA · 4% of portfolio" | 15 Proposals |
| "Research complete / All 5 assets reviewed" | 14 Daily run |
| "NOVA crossed $410 / 19:16 / Price alert triggered" | 09 Asset detail |
| "KITE order filled / 23 Dec / 100 shares sold at $25.10" | 19 Order history |
| "ORBT proposal blocked / 21 Dec / Position limit exceeded" | 16 Risk review |
| "Alert settings" | 13 Agents |

## States

- **Loading:** the blocks above as skeletons in their final sizes; no layout shift when data arrives.
- **Empty:** "Nothing yet."
- **Error:** the block that failed says what is missing, such as "The chart could not load", with a retry and what still holds behind the "i"; the rest of the screen stays.
- **Offline:** the last saved data with "Saved 28 Dec, 21:42"; actions that change anything are disabled and say why.

## With real data

Each row opens what it is about (docs/62-alerts-and-notifications.md). When a device gets notifications, a block "Devices" stands above "Alert settings": one row each, with its Remove, which asks once more. The mockup has no such block, and with no device there is none.

## Acceptance

- In demo mode, `node scripts/design_check.mjs 12` puts the text within 6 px of the mockup (23 anchors).
- Every tap in the table above works; header and bottom bar behave as on every screen (`design/navigation.md`).
- The four states above are covered by tests (TST-006), and colours, radii and type come only from `design/tokens.json`.
