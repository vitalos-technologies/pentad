# 75 Intelligence report

Written by hand: this screen has no mockup (ADR-037). It is made of the parts the 20 drawn screens are made of.

| | |
| --- | --- |
| Mockup | none |
| Code | `apps/web/src/screens/intel-name.tsx` |
| Route | `/intelligence/reports/:id` |
| Bottom bar tab lit | Today |
| Data | `GET /api/intelligence/reports/:id` |
| Requirements | INT-040, APP-302 |

## Purpose

One report as it was written, of a name or of the market.

## Blocks, top to bottom

| Block | Shows and does | Taken from |
| --- | --- | --- |
| Header | back to Intelligence, "Report" with the day and time it was written, the mode, "Sample data" on sample data | 14 Daily run |
| Name | logo and name; opens 69. The market's has none | 09 Asset detail |
| Report | the summary and every part, all open; each statement as on 69 | 69 |
| Left out | how many of Claude's choices were left out | 16 Risk review |

## States

- **Loading:** the blocks above as skeletons.
- **Not there:** "There is no such report."
- **Error, offline, signed out:** as on every screen (`design/states.md`).

## Acceptance

- `apps/web/test/intelligence.test.tsx` holds that every part is open and that a report that isn't there says so.
- `apps/web/test/new-screens.browser.mjs` opens it at phone size like every later screen.
