# ADR-034: A page to trade from

Status: the page and the watchlist are accepted, 31 Dec 2026, by the Owner: "clicking on the stock should show all the trading interface with our interface too"
and "Replace the fst with real-time indices like % performance". Orders by the Owner's own hand are decided in ADR-036.

**Decision.**

1. **Asset detail is the page to trade from.** From the top: price and change, a chart with its ranges in place as a line or candles, what is held, Sell and Buy,
   the three checks, the newest headlines, the last day in figures, the waiting proposal and the agents' report.
2. **The watchlist's row says how far the price has moved** instead of the three signs. For a share that is since its last close, for a coin since the
   end of the day before in UTC. It never says "24 hours" of a share. The three signs stay on the name's own page. This differs from the mockup of Today: the Owner asked for it
   and was sent the picture on 31 Dec 2026.
3. **Headlines are for the Owner to read.** They come from Alpaca's feed, as on Market news, each with who published it and a link. Alpaca doesn't allow its news to
   be sent to an AI, so no model reads them (ADR-023).

**Consequences.** Prices are kept by the day, so "1D" is one candle. Finer prices for the shortest ranges are a later step, asked for only when the page is open.
The design check holds both screens to the places they have since this decision, text by text and within the same 6 px (`scripts/design_check.mjs`: `SHIFTED`, `INSTEAD`, `TAKEN_OUT`).
