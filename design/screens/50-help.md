# 50 Help and glossary

Written by hand: this screen has no mockup (ADR-026). It uses the cards, headings, search field and link rows of the 20.

| | |
| --- | --- |
| Route | `/help` |
| Bottom bar tab lit | Today |
| Opened from | the menu drawer, group "More", and the last row of Menu |
| Data | none: it asks for nothing |
| Requirements | APP-250 |

## Purpose

What the words on the other screens mean, readable at any time.

## Blocks, top to bottom

| Block | Shows and does |
| --- | --- |
| Header | back to Menu; the mode pill has the mode the app last heard, or "Mode unknown" |
| Search | finds the entries that hold every word typed; kept while the Owner goes elsewhere and comes back |
| Signals and calls | F, S and T; the signs; Buy, Hold and Sell; a proposal; the risk gate. Leads to Daily run |
| Paper and live | paper mode, live, a practice evening, sample data. Leads to Agents |
| The states of an order | each state by the word that Order history and Order status use. Leads to Order history |
| Why a price can be old | the market's hours, a day's close, the screens' share of calls, no price, no connection. Leads to Watchlist |
| Install Pentad | iPhone and Android. Leads to Agents, where this phone's state stands |

The words themselves are in `apps/web/src/screens/help.tsx`. A test holds that every state an order can have is explained.

## States

- **Loading, error, signed out:** none. There is no answer to wait for or to lose, and "Sample data" doesn't stand here because no figure does.
- **Empty:** a search without a hit says "Nothing here has that word."
- **Offline:** the same page. Its file is on the phone once the app is installed or has been open for some seconds.
