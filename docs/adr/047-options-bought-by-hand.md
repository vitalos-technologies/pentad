# ADR-047: Options can be bought by hand, on paper

Status: proposed, 2 Jan 2027. Building is ordered by the Owner: "Not used: options, short selling, live price streaming. Let's build for this. It's at user's risk." This paper says what is built and what isn't. No code is
written before Security and Broker have answered it and before Sell and Buy by hand are in, and nothing is switched on before the Owner's own yes to it. Security's answer of 2 January stands in the points below. "At user's risk"
makes no limit wider and takes no check away.

**Context.** An option is the right to buy (a call) or to sell (a put) 100 shares at a fixed price until a fixed day. Whoever buys one can lose everything they paid, and no more. Whoever sells one that nothing covers can lose
far more than they were paid. Options come before short selling for that reason: here the loss ends at what was paid, as long as every sale only closes what is held and none runs out into shares. Points 2, 3 and 14 to 20 are there
for that.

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
2. That account may trade at most at level 2, the lowest that allows buying calls and puts. If it says more, no order leaves. Level 2 includes level 1, selling options that shares or cash cover, so the level alone is not enough:
   every purchase is marked as one that opens a holding and every sale as one that closes one (`position_intent`), and nothing else leaves.
3. Before every purchase the account is checked, as in BRK-014: it may not sell short and may not borrow. Where either has changed, nothing is bought.
4. No agent, no evening run and no reading of the Intelligence Engine knows of options, proposes one or is graded on one.

*What can be bought*

5. Only options on a share of the list in force. No coins, no index.
6. Only standard contracts: 100 shares of one company. One that a split or a merger has changed is refused. If one that is held gets changed, the page says so and offers only the way out.
7. At least 21 and at most 120 days until the last day, a fixed price within 15% of the share's, at least 500 open contracts, and a gap between buying and selling price of at most 10% of their middle, which is measured on estimated
   quotes and said to be. Otherwise the page says why it isn't offered.
8. Every check on the company that stops a buy of the share stops a buy of its option: the grave headline and the grave filing among them (ADR-023, ADR-024).

*How much*

9. What is paid counts as lost from the start. One purchase costs at most 1% of that account, and all options held together at most 2%. In any 30 days at most 5% of the account is paid for options, whatever came back from sales.
   It is one of that account's three new trades of the day.
10. A limit order for the day, never a market order, and never above a fixed step over the estimated price. Without an estimated price, or with an old one, there is no purchase. The most that can be paid stands on Review order in
    dollars, for all contracts together, and that is what the passkey signs.
11. Review order also shows what the 100 shares of each contract would cost. Where that is more than the account's cash, there is no purchase.
12. There is no stop-loss, and the page says so. The amount is small instead. For the daily loss limit an option counts at what was paid or at less, never at more, and an estimated price alone neither sets the limit off nor hides a
    loss from it.

*What the page says*

13. The price is called "Estimated price", with its time, and the words that it isn't an exchange's own. It is never shown as what one will get. In one sentence the page says what has to happen until when so that money is earned,
    and the share's price from which on it is; beside it: "You can lose all of it." Before the first purchase the Owner reads one short lesson in Learn.

*The way out by hand*

14. A holding can be sold whole at any time while the market is open, with the passkey: never more than is held less what is already on sale, one open sale for each contract, and a second try uses the same order number. Stop trading
    and the daily loss limit stop buying; whether an own sale may leave then is decided for all own orders together (ADR-036, open point 3).
15. Pentad reminds five and two trading days before the last day. No setting turns that off.

*The way out before the last day*

16. No option runs into its last day. Exercised, a call would become a purchase of 100 shares and a put a sale of 100 shares, and no check has seen either. So the passkey signs the sale together with the purchase: "If I still hold it
    on [day], Pentad sells it." It is signed like a stop-loss, and needs no exception to ADR-018.
17. That sale only closes, is for the whole holding and never for more, and only for options bought in this way. It begins three trading days before the last day, by New York's calendar with its short days, so that it can fail twice:
    because the share is halted, or because Pentad is down for a day.
18. It is a limit order that steps down within the day, to a floor written down beforehand; on the day before the last one it takes what the market gives. No sale is planned for the last hour of a short trading day, and none waits for
    the last two trading days to begin.
19. Stop trading doesn't hold it up, as it doesn't hold up a stop-loss. That needs the Owner's word by name.
20. Each try that fails is told to every device. What counts as an incident: an option still held at noon New York time on the day before its last; a sold option, a short position, or an exercise or assignment in that account. The last is
    told by the kind of event that Alpaca reports and not by whether there are shares, because the Owner can have bought the same share by hand. Then buying options stops and every device is told. Who sells 100 shares that came
    from an exercise, which have no stop-loss and may be far above the maximum position, and how, is written down before the first purchase.

**Questions for the Owner, each with what holds until the answer.** They are asked when options are next, after Sell and Buy by hand.

1. **May Pentad sell an option that is still held three trading days before its last day, as the Owner signed it at the purchase, and also while trading is stopped?** Recommended: yes. Until the answer no option can be bought at all.
2. **The figures of 7, 9 and 10.** They are proposals, and Security has made them tighter once. Tighter is possible at any time; wider is the Owner's alone.

**Not known from Alpaca's pages.** Whether an option can have a stop order (two pages disagree); whether an exercise is paid from cash or from credit; whether a put that runs out can leave a short position. Broker tries these on the
second paper account before any code that buys is written. Until then the worse answer holds.

**Left out on purpose:** selling an option to open a position, covered or not; spreads; exercising one from Pentad; options as a protection that an agent proposes; real money. Each would be a decision of its own.

**What must be there first:** Sell and Buy by hand, merged and used; the second paper account, not before 12 January; real prices or the words of point 13; the answers to what isn't known above; the written way for shares that
come from an exercise; and for real money, one day, Alpaca's
fees for options, which none of the pages read says and which paper doesn't count.

**How it will be held.** Tests in the pure code for each of 5 to 12, with a contract one step outside each limit; tests on a played Alpaca for levels, an account that may borrow or sell short, a sale that is sent twice or for more
than is held, changed contracts, a halted share, a short trading day, the last days and a day without prices; a test that no file of
the agents, the run or the engine imports it.

**Consequences.** "Options" leaves the list of what version one doesn't have (`docs/10-product-spec.md`, section 6), and BRK-014 names the one account where they are allowed, in the same commits as the code. New addresses of
Alpaca go through the budgeter.
