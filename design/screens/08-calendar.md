# 08 Calendar

Written by `scripts/gen_design_docs.mjs`; edit `design/screens.meta.json` or the reference, then regenerate.

| | |
| --- | --- |
| Mockup (source of truth) | `design/mockups/08-calendar.png` (390 x 703 px) |
| Working copy | `design/reference/screens/08-calendar.html` |
| Route | `/calendar` |
| Bottom bar tab lit | News |
| Data | `GET /api/calendar` |
| Requirements | APP-109 |

## Purpose

What is coming that could move the names Pentad follows.

## Blocks, top to bottom

| Block | Shows and does |
| --- | --- |
| Month and arrows | choose a week; the strip shows Monday to Sunday with a dot on days that have events |
| Chips | All events, Earnings, Economy |
| Day lists | each event in UK time: time, logo or globe, title, kind, and a bell that sets or clears a reminder (lime when set) |
| Reminders card | how many are set; opens Notifications |

## Copy, word for word (sample data from the mockup)

The app shows less of it (ADR-029): `TAKEN_OUT` in `scripts/design_check.mjs` names what stands behind an "i" there.

In reading order. Fixed wording must match exactly; figures, names and dates are sample data from
`packages/shared/fixtures/demo.json` and change with real data. "Sample data" shows only in demo mode.

- Market news
- Paper mode
- Calendar
- Sample data
- January 2027
- Mon
- 11
- Tue
- 12
- Wed
- 13
- Thu
- 14
- Fri
- 15
- Sat
- 16
- Sun
- 17
- All events
- Earnings
- Economy
- Tuesday, 12 Jan
- UK time
- 13:30
- US inflation
- Economic release
- 15:00
- Helix Biologics
- Clinical update
- 21:15
- Meridian Cloud
- Q4 earnings
- Wednesday, 13 Jan
- 14:00
- Kite Energy
- Operations report
- 21:30
- Novaline Systems
- Investor call
- 1 reminder set

## Taps in the mockup

| Tap | Goes to |
| --- | --- |
| "21:15 / Q4 earnings / Wednesday, 13 Jan" | 04 Position |
| "21:30 / Novaline Systems / Investor call" | 09 Asset detail |
| "1 reminder set" | 12 Notifications |

## States

- **Loading:** the blocks above as skeletons in their final sizes; no layout shift when data arrives.
- **Empty:** "Nothing scheduled this week."
- **Error:** the block that failed says what is missing, such as "The chart could not load", with a retry and what still holds behind the "i"; the rest of the screen stays.
- **Offline:** the last saved data with "Saved 28 Dec, 21:42"; actions that change anything are disabled and say why.

## With real data

Earnings from Finnhub for universe names (pinned and held first); economic releases from FRED and the config, with the notice FRED's terms ask for at the foot when a day of FRED's shows. Company events other than earnings appear only when a provider supplies them.

## Acceptance

- In demo mode, `node scripts/design_check.mjs 08` puts the text within 6 px of the mockup (26 anchors).
- Every tap in the table above works; header and bottom bar behave as on every screen (`design/navigation.md`).
- The four states above are covered by tests (TST-006), and colours, radii and type come only from `design/tokens.json`.
