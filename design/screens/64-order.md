# 64 Buy or sell

Written by hand: ordered by the Owner on 31 December 2026; there is no mockup.

| | |
| --- | --- |
| Mockup | none |
| Code | `apps/web/src/screens/order.tsx`, `packages/core/src/ticket.ts` |
| Route | `/asset/:symbol/order`, the name alone (ADR-036) |
| Bottom bar tab lit | Today |
| Data | `GET /api/assets/:symbol/ticket`; `POST /api/assets/:symbol/order` proposes, and sends nothing |
| Requirements | APP-290 |

## Purpose

An order by the Owner's own hand, within the same limits as the agents' orders. The Owner said yes to it on 31 December 2026 and its rules are in ADR-036.
It only proposes: Review order shows the figures as they are stored, and the passkey confirms them there.

## Blocks, top to bottom

| Block | Shows and does | Taken from |
| --- | --- | --- |
| Header | back to the name, "Your own order", the mode pill, "Sample data" | 11 Price alert |
| Name | logo, name, ticker, price and change | 09 Asset detail |
| For how much | an amount in dollars, what it buys, and 1%, 2%, 4% or the most the limits leave | 11 Price alert |
| Terms | order type, highest price, stop-loss, share of the portfolio and cash after | 17 Review order |
| Review | leads to the review with the passkey; over the most it says what the most is | 17 Review order |

A name that is held can only be sold, always whole; one that isn't can only be bought. So the page has no switch for the side.

## While no order can be made

The Worker says why (`why_not`), the first that holds. The page then has the name and that line alone: no form, and no button that could send.

| `why_not` | Line | Behind the "i" |
| --- | --- | --- |
| `practice` | Orders by hand are not open yet | They open when your paper account at Alpaca is connected, and that waits for your word. Until then nothing can be sent from here. |
| `not_connected` | Your Alpaca account is not connected yet | Until it is, nothing can be bought or sold from here. |
| `stopped` | Trading is stopped | No order is made while it is, yours neither. |
| `buys_stopped`, a buy only | Buying is stopped for now | What you hold can still be sold. |
| `own_waiting` | Your own order is waiting for you | One waits at a time. |
| `own_open`, a buy only | Your last buy is still open | One buy of your own at a time. The next can begin when it has filled or ended. |
| `not_on_list`, a buy only | Pentad does not buy this name | It is not on the list of names that is in use. |
| `no_price` | No price of now for this name | An order needs one. Try again in a minute. |
| `not_read` | Alpaca does not answer | So it is not known what you hold. Try again in a minute. |
| `ticker_unclear` | This share may have a new ticker | It is not sold by a guess. You can look at it in Alpaca. |
| `tries_used` | No more tries today | Twenty a day. The next can begin after midnight, UK time. |
| `evening_run` | The evening run is at work | Try again when it has ended. |

## On the other screens

Review order says "Your own order", goes back to the name and never to Proposals, and has "Don't send". After ten minutes: "Not confirmed in time. Nothing was sent." with "Start again"; when the evening run, a stop or the daily loss limit ended it, that stands there instead. Once it was sent: "This order was already sent." with "Open Order history", and never "Start again".
Order status says "Your order", and Order history "By you". The Audit trail has "You asked to sell NOVA yourself" and "You asked to buy NOVA yourself".
Position of something bought by hand: "You bought this yourself", in place of the manager's view (ADR-036, rule 19). Proposals, on a buy of a name that the Owner sold by hand in the last 30 days: "You sold NOVA on 20 Dec." (APP-268).
