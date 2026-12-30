# 21 Activity

Written by hand: this screen has no mockup (ADR-025). It is made of the parts the 20 drawn screens are made of.

| | |
| --- | --- |
| Mockup | none; pictures of it are on the branch `claude/screens`, `21-activity/` |
| Code | `apps/web/src/screens/activity.tsx`; the list is `components/day-list.tsx` ("Rows by day" in `design/components.md`) |
| Route | `/activity` |
| Bottom bar tab lit | Today |
| Data | `GET /api/activity?filter=&before=` |
| Requirements | APP-125, APP-126, APP-253 |

## Purpose

What happened, newest first and by day, and the way to each thing it is about.

## Blocks, top to bottom

| Block | Shows and does | Taken from |
| --- | --- | --- |
| Header | back to Today, "Activity", "Paper mode", "Sample data" on sample data | 19 Order history |
| Chips | All, Orders, Research, Alerts, System; the choice is still there on the way back; opened anew it begins at All | 12 Notifications |
| A card for each day | the day in UK time, then its rows | 19 Order history |
| A row | the asset's logo or a tile for its kind, one line of text, the time with "UK", the amount if there is one, an arrow if it leads somewhere | 19 Order history |
| Show older | the next page, under what is there already; absent when there is none | |

On Today, "Since your last visit" stands between the proposal and the watchlist: three rows at most, the same rows as here, and "All activity". It is absent when nothing is new, on the first visit, and when Activity does not answer.

## Rules

- Looking marks nothing as read. The unread count belongs to Notifications.
- The text of a row is the Worker's own sentence, shown as plain text. A link leads only to one of the app's own screens; anything else is no link.
- Amounts follow the eye on Today (APP-015).
- A row never moves under the reader. New rows wait behind "This has changed." with "Load it" while somebody is further down, and come by themselves at the top.

## States

- **Loading:** three cards as skeletons; header and chips stand already.
- **Empty:** All "Nothing has happened yet." Orders "No orders yet." Research "No run has finished yet." Alerts "No price alert has gone off yet." System "Nothing about the system itself yet."
- **Error:** "Could not load. Try again." with a retry. When only an older page fails, the same words stand at "Show older" and the rows stay.
- **Offline:** the last saved data with "Saved 28 Dec, 21:42"; "Show older" is off and says why.
- **Signed out:** "You are signed out." with "Sign in".

## Acceptance

- `apps/web/test/activity.test.tsx` holds the filters, the pages, the links, the hidden amounts and the rows that wait.
- `apps/web/test/new-screens.browser.mjs` opens it at phone size like every later screen (ADR-026).
