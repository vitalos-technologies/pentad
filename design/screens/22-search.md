# 22 Search

Written by hand: this screen has no mockup (ADR-026). It is made of the parts the 20 drawn screens are made of.

| | |
| --- | --- |
| Mockup | none; pictures of it are on the branch `claude/screens`, `22-search/` |
| Code | `apps/web/src/screens/search.tsx`; the Worker's `routes/search.ts` |
| Route | `/search` |
| Bottom bar tab lit | Today |
| Data | `GET /api/search`, once: the list the phone searches |
| Requirements | APP-222 |
| Led to from | the menu; Discover, "Search everything", below what is drawn there |

## Purpose

One field for everything: a name, an order, a decision or a screen.

## Blocks, top to bottom

| Block | Shows and does |
| --- | --- |
| Header | back to Menu, "Search", "Paper mode" |
| The field | "Stocks, orders, decisions, screens", 40 characters at most; it stands in every state |
| Before anything is typed | "Searched last", up to five, with "Clear"; without any, "What you type stays on this phone." |
| Stocks and coins | ticker, name, "held" or "not covered now"; a held name opens Position, any other Asset detail |
| Orders | "Buy NOVA", its state and day; opens Order status. One made outside Pentad opens its name |
| Newest decisions | the newest on each name, with Buy, Hold or Sell; opens the evening it was made |
| Screens | the menu's own list and words |

## Rules

- Nothing that is typed is sent. Cloudflare keeps the addresses the app asks for, so a question in an address would be in a log.
- Every word that was typed has to begin a word of the row. The ticker itself comes first, then tickers that begin so.
- Eight rows of a group stand there, with "8 of 11" beside the heading.
- A search is remembered only when something found by it was opened, on this phone only, and goes at sign-out.
- With more than 500 orders: "Newest 500 orders only", whose "i" leads to Order history.

- Under the results, and when nothing is found: "Newest decisions only". Its "i" says that of the decisions on a stock or coin only the newest is searched, and once screen 34 is in the app that older ones are in Decision journal.
- What is typed is there again after the phone's back, from the app's memory: never in the browser's history, and gone when the app is loaded anew.

## States

- **Loading, error, signed out, offline:** as on every screen; offline it searches the list that was saved.
- **Nothing found:** "Nothing found for “zebra”."

## Acceptance

- `apps/web/test/search.test.tsx` holds what is found, the order, what is kept and that nothing is sent; `services/worker/test/search.test.ts` holds the list.
- `apps/web/test/new-screens.browser.mjs` opens it at phone size like every later screen, and with results.
