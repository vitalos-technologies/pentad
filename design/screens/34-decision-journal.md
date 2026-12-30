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
| A decision | logo, call, name, weight and time, "Practice" on a practice evening; opens the Agent report of that evening | 19 Order history |
| What became of it | the reason; the limits; the Owner's answer; the order, which opens it; the grade of the trade or of the call | 18 Order status |
| Show older | the next 40 | 21 Activity |

Scorecard leads here with "Every decision", below what its mockup shows.

## Words

- "Passed the limits." or "Blocked by the limits: Position limit."
- "Waiting for your answer.", "You confirmed it: today, 21:58 UK.", "You skipped it: …", "Expired: a newer run replaced it.", "Then a check failed: Position limit."
- "The trade: right, the price rose 3.2% so far." While a grade is not final it says "so far". A call that led to no filled order is graded as "The call".
- "The call: wrong, because its prices never came." "Its reason is not stored."

## States

- **Loading:** three cards as skeletons; header and chips stand already.
- **Empty:** All "No decision has been made yet." Buy or sell "No decision to buy or sell yet."
- **Error, offline, signed out:** as on every list (`design/states.md`).

## Acceptance

- `apps/web/test/journal.test.tsx` holds every way a decision can go, the links, the filter and the pages.
- `apps/web/test/new-screens.browser.mjs` opens it at phone size like every later screen.
