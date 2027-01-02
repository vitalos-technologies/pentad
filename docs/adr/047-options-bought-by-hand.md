# ADR-047: Options can be bought by hand, on paper

Status: proposed, 2 Jan 2027. Building is ordered by the Owner: "Not used: options, short selling, live price streaming. Let's build for this. It's at user's risk." This paper says what is built and what isn't. No code is
written before Security and Broker have answered it, and nothing is switched on before the Owner's own yes to it. "At user's risk" makes no limit wider and takes no check away.

**Context.** An option is the right to buy (a call) or to sell (a put) 100 shares at a fixed price until a fixed day. Whoever buys one can lose everything they paid, and no more. Whoever sells one that nothing covers can lose
far more than they were paid. Options come before short selling for that reason: here the loss ends at what was paid.

What Alpaca's documentation says, read on 2 January 2027:

- The free plan gives no real option prices. Trades are 15 minutes old, and quotes "are not actual OPRA quotes, they're just indicative derivatives".
- Orders are in whole contracts, while the market is open. Whether an option can have a stop order is told differently on two of its pages.
- On the last day no order that opens a position is taken from 15:30 New York time. A contract that is in the money by one cent is exercised by itself if the account has the money for 100 shares; if not, Alpaca sells it in the
  last hour.
- What happened on the last day shows up in the paper account's activities only the next day.

**Decision.** In this step the Owner can buy calls and puts by hand and sell them again. ADR-036 holds for these orders too: a page of its own, a form that nobody else fills in, the gate twice, the passkey on exactly the figures
that are stored, a notice after each. What is added:

*Where*

1. Paper money only, and only on the account for the Owner's own orders. The agents' account stays one that can't trade options, and is checked for it (BRK-014).
2. That account may trade at most at level 2 (buying calls and puts). If it says more, no order leaves.
3. No agent, no evening run and no reading of the Intelligence Engine knows of options, proposes one or is graded on one.

*What can be bought*

4. Only options on a share of the list in force. No coins, no index.
5. Only standard contracts: 100 shares of one company. One that a split or a merger has changed is refused. If one that is held gets changed, the page says so and offers only the way out.
6. At least 21 and at most 120 days until the last day, a fixed price within 15% of the share's, at least 100 open contracts, and a gap between buying and selling price of at most 10% of their middle. Otherwise the page says why
   it isn't offered.
7. Every check on the company that stops a buy of the share stops a buy of its option: the grave headline and the grave filing among them (ADR-023, ADR-024).

*How much*

8. What is paid counts as lost from the start. One purchase costs at most 1% of that account, all options held together at most 3%. It is one of that account's three new trades of the day.
9. A limit order for the day, never a market order. The most that can be paid stands on Review order in dollars, for all contracts together, and that is what the passkey signs.
10. There is no stop-loss, and the page says so. The amount is small instead.

*What the page says*

11. The price is called "Estimated price", with its time, and the words that it isn't an exchange's own. It is never shown as what one will get.
12. In one sentence: what has to happen until when so that money is earned, and the share's price from which on it is. Beside it: "You can lose all of it."
13. Before the first purchase the Owner reads one short lesson in Learn.

*The way out*

14. A holding can be sold whole at any time while the market is open, with the passkey. Stop trading and the daily loss limit stop buying; whether an own sale may leave then is decided for all own orders together (ADR-036,
    open point 3).
15. Pentad reminds five and two trading days before the last day. No setting turns that off.
16. Nothing may run into its last day unnoticed: exercised, it would become a purchase of 100 shares that no check has seen.

**Questions for the Owner, each with what holds until the answer**

1. **May Pentad sell an option by itself two trading days before its last day, without the passkey?** Recommended: yes, as the one exception beside the stop-loss (ADR-018 lets nothing else leave without it). Until then it only
   reminds, and no option with a shorter time than that can be held without a red line on Today.
2. **The figures of 6 and 8.** They are proposals. Security may make them tighter; making them wider is the Owner's alone.

**Left out on purpose:** selling an option to open a position, covered or not; spreads; exercising one from Pentad; options as a protection that an agent proposes; real money. Each would be a decision of its own.

**What must be there first:** Sell and Buy by hand, merged and used; the second paper account, not before 12 January; real prices or the words of point 11; and for real money, one day, Alpaca's fees for options, which none of the
pages read says and which paper doesn't count.

**How it will be held.** Tests in the pure code for each of 4 to 9, with a contract one step outside each limit; tests on a played Alpaca for levels, changed contracts, the last day and a day without prices; a test that no file of
the agents, the run or the engine imports it.

**Consequences.** "Options" leaves the list of what version one doesn't have (`docs/10-product-spec.md`, section 6), and BRK-014 names the one account where they are allowed, in the same commits as the code. New addresses of
Alpaca go through the budgeter.
