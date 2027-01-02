# 34 Decision journal

Written by hand: this screen has no mockup (ADR-026). It is made of the parts the 20 drawn screens are made of.

| | |
| --- | --- |
| Mockup | none |
| Code | `apps/web/src/screens/decision-journal.tsx`; the list is `components/day-list.tsx` |
| Route | `/decisions` |
| Bottom bar tab lit | Agents |
| Data | `GET /api/decisions?only=&before=` |
| Requirements | APP-234, APP-253 |

## Purpose

Every call of the manager, a Hold too, and what became of it.

## Blocks, top to bottom

| Block | Shows and does | Taken from |
| --- | --- | --- |
| Header | back to Menu, "Decision journal", the mode, "Sample data" on sample data | 19 Order history |
| Chips | All, Buy or sell; the Worker does the filter, over every page | 12 Notifications |
| A card for each day | the day in UK time, then its decisions | 19 Order history |
| A decision | logo, call, name, weight and time, "Practice" on a practice evening; opens the Agent report of that evening, or the evening itself (Daily run) where it has no report on the name | 19 Order history |
| What became of it | one short line with an "i"; the order, which opens it; the grade of the trade or of the call. Behind the "i" (ADR-029): the reason, that it passed the limits, and when the Owner answered | 18 Order status |
| Show older | the next 40 | 21 Activity |

Scorecard leads here with "Every decision", below what its mockup shows.

## Words

- In sight: "Waiting for your answer", "You confirmed it", "You skipped it", "Blocked: Position limit", "A check failed: Position limit", "Expired: a newer run replaced it". A decision without a proposal has "Why".
- "Filled: 9.895 of 9.895 at $413.20". "Trade right: rose 3.2% so far": while a grade is not final it says "so far". A call that led to no filled order is graded as "Call". "Counted as wrong: no prices came".
- Behind the "i": the manager's reason, or "Its reason is not stored."; "It passed all your limits.", or "It passed all your limits at first." when the second look failed; "You confirmed it: today, 21:58 UK."
- The sample's reasons are sentences that code writes, added so that the screen can be judged.

## States

- **Loading:** three cards as skeletons; header and chips stand already.
- **Empty:** All "No decision has been made yet." Buy or sell "No decision to buy or sell yet."
- **Error, offline, signed out:** as on every list (`design/states.md`).

## Acceptance

- `apps/web/test/journal.test.tsx` holds every way a decision can go, the links, the filter and the pages.
- `apps/web/test/new-screens.browser.mjs` opens it at phone size like every later screen.
