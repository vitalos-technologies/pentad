# ADR-046: Prices come by themselves while a screen is open

Status: accepted, 2 Jan 2027, by the Owner: "Not used: options, short selling, live price streaming. Let's build for this." This is the last of the three, and the first to be built: it only shows. It changes nothing about what Pentad may trade, spend or decide.

**Context.** A screen that stays open read its prices again once a minute, coins every five minutes (APP-018). Alpaca's free plan also sends trades as they are made, through a connection that stays open: 30 shares at a time, from one exchange (IEX), and coins without a limit that we come near.
One such connection is allowed for an account at a time.

**Decision.**

1. **The phone never talks to Alpaca.** An open page connects to our own Worker at `GET /api/live`, behind the same sign-in as every route, and says which names it shows. The Worker opens one connection for shares and one for coins, each only when such a name is asked for, and sends the page what is new once a second.
   Alpaca's keys stay in the Worker.
2. **A plain Worker, no Durable Object.** One Owner looks at one phone. Where a second page is open at the same time, Alpaca refuses the second connection: that page goes on with the prices of the minute and tries again after a minute. A part of Cloudflare that keeps state would be needed for many people, and is another decision then.
3. **Nothing is stored and nothing else reads it.** No table, no file, no log of a price. No agent, evening run, practice run, check, price alert, stop-loss or order sees these prices. A page that asks for an order or an alert at a price doesn't use them either: there the price is the Worker's own, read when the page is opened (APP-311).
4. **The prices of the minute go on.** What comes by itself stands over them only while it is newer and of the same day; the move is counted from the same close. So when the connection ends, nothing stands still and nothing jumps.
5. **The evening has Alpaca to itself.** From 20:45 UK until the evening's analysis has ended no connection is opened, and one that is open ends within a minute. A run that has gone on for more than six hours holds nothing back any more, as for the Intelligence Engine.
6. **It ends by itself:** when the page is hidden, closed or offline, 50 seconds after the page was last heard of, when the sign-in ends, and after 15 minutes in any case; the page then opens a new one. It waits a second for that where the last one stood for a minute, and otherwise twice as long each time, up to a minute: where Alpaca doesn't answer, a page asks about once a minute and not once a second.
7. **Which trades count.** Of a share only trades made at the price of the moment: no average, none told late, none agreed earlier or on other terms, by the signs that the exchanges give them. When Alpaca takes the last trade back or puts it right, so does the screen. A coin's price is its last trade or, in a minute without one, the middle of what is offered and asked, so it can light up without a trade.
8. **A way out of its own, past the budgeter.** The client of `providers/` counts questions and keeps answers; a line that stays open is neither. `services/worker/src/live/dial.ts` knows two addresses, both of prices alone, and a test names it as the one file beside that client, the broker's and the push sender that may call out. What keeps it small instead: one line for shares and one for coins for a page, 30 names each, and none in the evening.

**How it is held.** `services/worker/test/live.test.ts` plays a page and an Alpaca against the relay, `apps/web/test/live.test.tsx` the page. `scripts/check_stream.mjs` asks Alpaca's own count of calls whether an open stream takes anything from the 200 a minute; it is run by hand before this is merged, and its answer is written here. It doesn't say more than it measures: the count for questions on shares alone, and a stream that is open and asked for nothing, not one that sends.

**Known and left.** A sign-in that is taken back ends the connection after 15 minutes at the latest and not at once: what goes through it until then is prices. After a deploy an open page can be served by the version before it for as long. Cloudflare's pages don't say whether the computing time of one connection adds up to a limit; if it does, the line ends and the page opens another, which is worth a look on the first afternoon that New York trades.

**Alternatives.** Ask once a second: refused, because 200 calls a minute are shared with the evening and the engine. Alpaca's feed of all exchanges: refused, because it costs money each month; its free form is 15 minutes late. A Durable Object: see 2.

**Consequences.** The newest price of a share is the last trade on one exchange, as it was before, and for a share that is rarely traded there it can be minutes old: its time stands beside it, to the second. In a list of more than 30 shares the first 30 come by themselves and the others once a minute.
