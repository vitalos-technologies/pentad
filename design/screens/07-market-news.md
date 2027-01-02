# 07 Market news

Written by `scripts/gen_design_docs.mjs`; edit `design/screens.meta.json` or the reference, then regenerate.

| | |
| --- | --- |
| Mockup (source of truth) | `design/mockups/07-market-news.png` (390 x 703 px) |
| Working copy | `design/reference/screens/07-market-news.html` |
| Route | `/news` |
| Bottom bar tab lit | News |
| Data | `GET /api/news` |
| Requirements | APP-108 |

## Purpose

The stories behind the verdicts, from the three sources the Owner chose.

## Blocks, top to bottom

| Block | Shows and does |
| --- | --- |
| Chips | Watchlist (pinned names and holdings), Markets (the whole universe), Saved |
| Feature story | the newest item with a picture for the chosen tab: picture, ticker, kind, age, headline, a bookmark; "Used by Fundamentals" appears when a fact sheet cited it and opens that verdict |
| Latest | ticker in its colour, age, headline, thumbnail; opens the source in a new tab |
| Market calendar | link row to Calendar |

## Copy, word for word (sample data from the mockup)

The app shows less of it (ADR-029): `TAKEN_OUT` in `scripts/design_check.mjs` names what stands behind an "i" there.

In reading order. Fixed wording must match exactly; figures, names and dates are sample data from
`packages/shared/fixtures/demo.json` and change with real data. "Sample data" shows only in demo mode.

- Today
- Paper mode
- Market news
- Sample data
- Watchlist
- Markets
- Saved
- NOVA
- · Company update · 2h
- Novaline raises guidance as revenue climbs 31%
- Used by Fundamentals
- Latest
- MERI
- · 3h
- Meridian adds two cloud regions
- HELX
- · 5h
- Helix sets a date for trial results
- KITE
- · 7h
- Oil prices weigh on energy stocks
- Market calendar

## Taps in the mockup

| Tap | Goes to |
| --- | --- |
| "Novaline raises guidance / as revenue climbs 31%" | 09 Asset detail |
| "Used by Fundamentals" | 14 Daily run |
| "Meridian adds two cloud regions" | 04 Position |
| area at 11, 578 (368 x 55) | 08 Calendar |

## States

- **Loading:** the blocks above as skeletons in their final sizes; no layout shift when data arrives.
- **Empty:** "No news in the last three days."
- **Error:** the block that failed says what is missing, such as "The chart could not load", with a retry and what still holds behind the "i"; the rest of the screen stays.
- **Offline:** the last saved data with "Saved 28 Dec, 21:42"; actions that change anything are disabled and say why.

## With real data

Kinds: Company update, Earnings, Analyst, Filing (SEC), Economy. Sources are credited on each item. Only a headline, a short summary and a link are shown (DAT-025).

## Acceptance

- In demo mode, `node scripts/design_check.mjs 07` puts the text within 6 px of the mockup (12 anchors).
- Every tap in the table above works; header and bottom bar behave as on every screen (`design/navigation.md`).
- The four states above are covered by tests (TST-006), and colours, radii and type come only from `design/tokens.json`.
