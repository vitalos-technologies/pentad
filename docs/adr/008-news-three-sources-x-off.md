# ADR-008: News from three sources; X off

Status: accepted, 29 Dec 2026 (Owner: "Use these 3").

**Context.** Offered four sources for news and sentiment (Alpaca's feed, Finnhub, SEC filings, X posts), the Owner
chose the first three. X charges $0.005 for every post read: about $2 a day for the pinned names and open positions,
about $15 a day for the whole universe. The mockup mentions X in three places.

**Decision.** News and sentiment use Alpaca News (supplied by Benzinga), Finnhub company news as backup, and SEC
filings. The X module is specified and switched off (`X_ENABLED=false`). While it is off, no screen mentions X: the
Sentiment line reads "News, bull and bear cases", a reason reads "62% bullish in the news", and the third risk-limit
row shows the AI budget.

**Consequences.** No data spend. Three lines of live copy differ from the mockup, on purpose, because copy must match
what the code does. Turning X on later is one switch, the Owner's approval of the spend, and the mockup's wording
returns.
