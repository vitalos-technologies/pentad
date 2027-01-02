# 74 Intelligence scorecard

Written by hand: this screen has no mockup (ADR-037). It is made of the parts the 20 drawn screens are made of.

| | |
| --- | --- |
| Mockup | none |
| Code | `apps/web/src/screens/intel-measured.tsx` |
| Route | `/intelligence/scorecard` |
| Bottom bar tab lit | Today |
| Data | `GET /api/intelligence/scorecard` |
| Requirements | INT-051, APP-299 |

## Purpose

Whether Intelligence helps: the same portfolio, once without it (A) and once with it (B). Neither places an order.

## Blocks, top to bottom

| Block | Shows and does | Taken from |
| --- | --- | --- |
| Header | back to Intelligence, the title, the mode, "Sample data" on sample data | 14 Daily run |
| What it is | one sentence; behind the "i" what both have in common, that B goes by three checks where A has two while news is off, and that neither places an order | 20 Scorecard |
| Too few days | under 60 days: from how many, and that so few say nothing | 20 Scorecard |
| Lines | A, B and the market by day, on one axis | 20 Scorecard |
| Table | value, return after costs, deepest fall, usual daily move, trades, winners | 20 Scorecard |
| Where they differ | names and days on which one bought or sold and the other didn't | 16 Risk review |
| How often each was right | each reading; from 20 judged turns on, before that "Too few" | 20 Scorecard |

## States

- **Loading:** the blocks above as skeletons.
- **Not running:** "No comparison is running." Nothing tells of two portfolios; how often each reading was right stays.
- **Kept back:** "Shown after the Phase 4 report." Lines, table and differences are left out; how often each reading was right stays.
- **Not begun:** "Not begun yet."
- **Error, offline, signed out:** as on every screen (`design/states.md`).

## Acceptance

- `apps/web/test/intelligence.test.tsx` holds when the few days are named and when no longer.
- `apps/web/test/new-screens.browser.mjs` opens it at phone size like every later screen.
