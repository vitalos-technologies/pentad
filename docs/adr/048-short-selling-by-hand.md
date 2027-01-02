# ADR-048: A share can be sold short by hand, on paper

Status: proposed, 2 Jan 2027. Building is ordered by the Owner: "Not used: options, short selling, live price streaming. Let's build for this. It's at user's risk." This paper says what is built and what isn't. No code is
written before Broker has answered it and before options (ADR-047) are in, and nothing is switched on before the Owner's own yes to it. Security's answer of 2 January stands in the points below. "At user's risk" makes no
limit wider and takes no check away.

**Context.** Who sells short borrows shares, sells them, and buys them back later. That earns when the share falls. When it rises, the loss grows with it and has no upper end: a share can double overnight, and a stop-loss does
nothing while the market is closed. A bought share can lose what was paid and no more. That is why short selling comes last, and why every figure below counts with a price that doubles, and none with the stop-loss alone.
Whoever expects a fall and wants a loss that ends at what was paid can buy a put (ADR-047). The page says so.

What Alpaca's documentation says, read on 2 January 2027:

- The account needs $2,000 or more. Short sales are in whole shares. Coins can't be bought on credit; whether they can be sold short isn't said.
- Shares that are easy to borrow cost no fee. Those that are hard to borrow cost one each day, with a second one for finding them.
- Overnight the account must hold, for each share sold short, 30% of its price and at least $5; under a price of $5 it is all of the price and at least $2.50. In a margin call Alpaca may sell anything in the account without asking first.
- An order that opens a short position can carry its stop-loss with it. That order works only in the market's normal hours and ends after 90 days.
- The paper account counts neither borrowing fees nor dividends.

**Decision.** In this step the Owner can sell a share short by hand and buy it back. ADR-036 holds for these orders too: a page of its own, a form that nobody else fills in, the gate twice, the passkey on exactly the figures that
are stored, a notice after each. What is added:

*Where*

1. Paper money only, and only on an account that is there for nothing else. Every other account stays one that can neither sell short nor borrow, and is checked for it (BRK-014). Alpaca allows three paper accounts, as far as we know, and
   the agents, the Owner's own purchases and options come first (ADR-047). So short selling waits until one is free: after the paper trial, or when there can be a fourth.
2. That account holds no bought shares, no coins and no options. It is checked before every order; if anything else is in it, nothing opens.
3. It may sell short, and is set to buy nothing on credit (`max_margin_multiplier` 1). Where either setting has changed, nothing opens.
4. The code stands apart from that of every other order, the Owner's own among them. No agent, no evening run and no reading of the Intelligence Engine knows of it, proposes one or is graded on one, and a test proves it.

*What can be sold short*

5. Only shares of US companies on the list in force that Alpaca says are easy to borrow, asked again at the moment of the order. No coin, no share of a company abroad, none that is hard to borrow.
6. Only at a price of $20 or more.
7. Not one that has risen or fallen by more than 10% in the last five trading days: after such a move the next one is often as large, in either direction.
8. Not when a day for results, a dividend or a split of the company falls before the last day of point 20. Who is short pays the dividend, and paper doesn't count it, so the result would look better than it is. A split changes the
   number of shares and the price, and a resting stop-loss may then be far off or go off at once.
9. Not when the headlines or filings of the last ten days speak of a takeover of that company. Nor when they can't be read whole: what isn't known counts against the order.

*How much*

10. One short position is at most 1% of that account when it is opened, and all together at most 2%. Doubling isn't the worst that happens: at 1%, a price that rises to five times costs 4% of the account.
11. What is lost from the opening price to the stop-loss is shown beside what is lost if the price doubles. The second stands first, in dollars, and the passkey signs both.
12. In any 30 days at most 4% of the account is sold short, and once 2% has been lost that way, none new for 30 days.
13. It is one of that account's three new trades of the day, and the account has the same daily loss limit as the others. A short position counts there at the price of the moment, so a rise uses it up at once.
14. Each account stops new trades at a loss of 2% in a day, so three of them stop at 6% together and four at 8%; what is open can lose more than that. The sum stands in one place, and the Owner's Stop trading ends new trades in all of them.
15. No second sale of a share that is sold short already, and none for 30 days after a stop-loss has bought one back. Where the same share is held or ordered in another account, Review order says so.

*The sale*

16. A limit order with a lowest price, for the day. What isn't filled after ten minutes is cancelled.
17. The stop-loss goes out in the same order as the sale and rests at Alpaca: a stop order that buys back at the market's price, 8% above the opening price at most. It has no limit, because one that a fast rise jumps over
    protects nothing. If Alpaca doesn't take the two together, neither goes out.
18. Where the sale is filled only in part, what is open is cancelled at once and a stop-loss for exactly the filled part goes out, because one that hangs on the sale may only work once all of it is filled. If none rests within a minute,
    the part is bought back and that is an incident.

*The way out*

19. It can be bought back by hand at any time while the market is open, always whole and never for more than is open. First the resting stop-loss is cancelled and that is confirmed, then the purchase goes; if the purchase isn't taken,
    the stop-loss goes back at once. Pentad itself can stop between the two. So every round looks for an open position without a stop-loss and puts one there before it does anything else.
20. A short position lasts 20 trading days at most. The passkey signs its end together with the sale: "If it is still open on [day], or on the trading day before a day for results, a dividend or a split that becomes known later,
    Pentad buys it back." Without such a day the purchase begins three trading days before the last one, so that it can fail twice. If the
    purchase of a day that became known later fails, or the day becomes known too late for it, Pentad buys back at the next moment that the market is open, and it is an incident. All of it is signed like a stop-loss, and needs no
    exception to ADR-018.
21. Only a purchase that closes leaves (`position_intent`), and a second try uses the same order number, so that none of them can turn into a bought position.
22. While the market is closed there is no working stop-loss. If a price before the opening stands 15% or more above the position's opening price, every device is told at once, by day or by night.
23. Stop trading stops new ones. It holds up neither the stop-loss nor the purchase of point 20. That needs the Owner's word by name.
24. If the share is no longer easy to borrow, or is the subject of a takeover, every device is told at once and the page offers the way out. Pentad doesn't buy back by itself for that reason.
25. What counts as an incident: a short position without a working stop-loss while the market is open, one that is larger than what was signed, a bought share in that account, a margin call, a purchase that Pentad didn't send, because
    the lender wanted the shares back, and the case of point 20. Then nothing new opens until the Owner has read it.

*What the page says*

26. In these words, above the button: "You earn if the price falls. If it rises you lose, and there is no upper end. A stop-loss does nothing while the market is closed." Before the first one the Owner reads one short lesson in Learn.
    Beside it stands the other way: a put, whose loss ends at what was paid.
27. Beside every result: paper counts neither fees for borrowing nor dividends, so real money would have brought less.

**Questions for the Owner, each with what holds until the answer.** They are asked when short selling is next, after options,
and with them goes Security's advice: whoever expects a fall can buy a put, whose loss ends at what was paid. Short selling is built last, and only if that isn't enough.

1. **May Pentad buy back a short position on the day that the Owner signed at the sale, and may the stop-loss work, also while trading is stopped?** Recommended: yes. Until the answer nothing can be sold short at all.
2. **The figures of 6, 7, 10, 12, 16, 17, 20 and 22.** They are proposals, and Security has made them tighter once. Tighter is possible at any time; wider is the Owner's alone.
3. **An account for this alone.** Only the Owner can open it, and not before the others are in use; or it takes the place of the one for options, if the Owner would rather have that.

**Not known from Alpaca's pages.** First of all, whether an account that buys nothing on credit may sell short; probably it may not. If it needs credit for that, this is not built and the Owner is asked again. Then: whether a stop-loss
that hangs on the sale works before all of the sale is filled; what happens to an open position when a share is no longer easy to borrow; whether, and with how much notice, lent shares are called back; what paper does on a dividend day
and at a split; whether the sale is refused while the exchange limits short sales after a steep fall; what one order does that is larger than the position; and whether the number of three paper accounts holds. Broker tries on that
account what can be tried, in this order, before any code that sells is written. Until then the worse answer holds.

**Left out on purpose:** coins; shares that are hard to borrow; a pair of one bought and one sold; holding over a results day; adding to a position; a stop-loss that follows the price; any proposal by an agent; real money. Each
would be a decision of its own.

**What must be there first:** options by hand, merged and used; an account of its own (point 1); the answers to what isn't known; the days
of results, dividends and splits for every share of point 5, from a source that says when it doesn't know.

**How it will be held.** Tests in the pure code for each of 5 to 16, with a case one step outside each limit; tests on a played Alpaca for a sale that is filled in part, a sale whose stop-loss isn't taken, a stop-loss that is jumped
over, Pentad stopping between the cancelled stop-loss and the purchase, a purchase that is sent twice or for more than is open, one that fails on two days, a day for results that becomes known later, a halted share, a share that is
called back, a split, an account whose settings have changed and a day without prices; a test that no file of the agents, the run, the engine or the other orders imports it.

**Consequences.** "Short selling" leaves the list of what version one doesn't have (`docs/10-product-spec.md`, section 6), and BRK-014 names the one account where it is allowed, in the same commits as the code.
