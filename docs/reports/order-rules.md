# The rules for orders, in one place

For the Phase 4 report. These are the rules the build chose for approving, sending and watching orders, each with its
figure. They come on top of the limits the Owner already set (10% a position, an 8% stop-loss, 3 new trades a day, a 2%
daily loss), and none of them changes those limits. "Planner" and "Security" are the build sessions that asked for a rule;
where nothing is named, the Broker session chose it. Nothing here has been tried at Alpaca yet.

## Approving and sending

| Rule | Figure | Why |
| --- | --- | --- |
| An approval runs out, and then has to be reviewed again | 10 minutes (Planner) | prices and the account move on |
| A proposal can no longer be used once the next evening run is due, even if that run fails | 21:15 London (Security) | yesterday's reasons are not today's |
| A sign-in must be recent | 24 hours (already in the security spec) | a lost phone |
| A price must be recent | 15 minutes while the name trades | an old price makes every check wrong |
| The same while the US market is closed: for the share being bought, a trade from the proposal's session or later; for the value of what is held, a trade at most this old | 4 days | the longest weekend without a trade |
| Our own figure for the account's value must agree with Alpaca's | within 0.5% | a quarter of the daily loss limit: a wrong price can delay the loss day by at most that much |
| The smallest order | $1 for shares, $10 for coins | Alpaca's documentation; the coin figure is unproven |
| The account may neither sell short nor borrow | none at all | a mistake then cannot cost more than the cash that is there |
| "Alpaca has no such order" is believed only some time after a silence | 1 minute (Security) | the order may still be on its way |
| A buy counts as a new trade on the day it is confirmed, and on each day it is sent again | 3 a day, as set | a lost order must not make a fourth trade |
| Whatever the Owner saw on the screen must be exactly what is sent | no difference allowed (Security) | nothing is re-priced after the evening run |

## While an order is open, and afterwards

| Rule | Figure | Why |
| --- | --- | --- |
| Open orders are looked at | every minute | already in the broker spec |
| A buy that fills only in part: the rest is cancelled at once, then the part gets its stop-loss | at the first look | Alpaca is believed to take no stop while the buy is open |
| A coin that falls below its stop's lowest price is sold at whatever the market pays | 1% under the stop | "out at 8%" has to mean out |
| A sale of shares confirmed at night waits in Pentad, with its stop-loss in place, and is checked again before it goes | until the market opens | the shares are never without a stop overnight |
| Such a sale waits for one session only: if a check fails until that day's close it ends, and the Owner is told | the first close after his confirm (Security) | it must not leave days later |
| If the stop-loss cannot be moved out of the way for a sale, nothing is sent and the Owner has to send it again; only a sale that waited for the market goes on trying by itself | (Security) | no order leaves later without his touch |
| While a holding that is trading has no working stop-loss, nothing new can be bought | at once (Planner) | mend first, then buy |
| After that long without one, all trading stops. Short gaps add up; a stop-loss that has worked for ten minutes on end sets the sum back to zero | 10 minutes (already in the risk gate); adding up (Planner) | Alpaca may drop each stop-loss a moment after taking it |
| A stop-loss counts as working only while Alpaca shows it as open, on the terms it was sent with and for all that is held | read every minute (Checker, Security) | an order can be changed at Alpaca |
| A stop-loss of Pentad's own that was changed at Alpaca is cancelled and placed right at once; after that the Owner is told to cancel it himself | twice (Planner) | it does not protect as it should |
| A share with a listed split is not bought | when it is within nine days, which always hold five sessions (Planner) | see below |
| The same stop-loss that Alpaca turns down is sent again | after 1, 2 and 4 minutes, then every 5 | a readable journal, and still soon |
| A confirmed order that turns out never to have reached Alpaca: the Owner is told, and only his tap sends it again | about a minute after | he believes it is on its way |
| No stop-loss is placed for a share, and none is acted on, while a split may be under way (see below) | the number of shares changed without a reason on either list, a split is listed and the shares have not followed, or the price is more than a quarter below the last close (Security) | a stop at the price from before a split would sell everything |
| A stop-loss that rests at Alpaca is checked against the list of splits again | the last 15 minutes before each opening (Security) | a split may be listed after the stop was placed |
| The round that watches orders runs, one at a time; when none has gone well for a while, the Owner is told | every minute; 10 minutes (Planner) | a silent failure is the worst one |
| Pentad's own check of the price against the stop-loss, for when no stop is resting at Alpaca, does nothing without a fresh price | 15 minutes | it could only guess |
| The account is compared with Pentad's records | every 15 minutes in US market hours; every hour outside them while a coin is held | already decided |
| A difference that nothing explains is looked at again, and the second time all trading stops | 1 minute later | the first may be a fill that is still being written down |
| An order, trade or transfer made outside Pentad asks "Was this you?", and buying waits for the answer. "No" stops all trading | at once (Planner) | someone else may have the keys |

## What the rule about splits costs

In a 2-for-1 split a $400 share becomes two of $200, and nothing is lost. A stop-loss still at $368 would sell both. A real
crash of more than a quarter overnight looks the same until the list of splits has been read. For shares, minute by minute:

- **A stop-loss was resting at Alpaca when the market opened**, which is the normal case: Alpaca sells at the opening, at
  whatever the market pays. This rule plays no part.
- **None was resting**, for example because Alpaca did not take it the evening before. In the first minute Pentad sees the
  fall and asks for the list of splits. If it answers and shows none, the shares are sold in that same minute.
- **The list cannot be read.** Pentad sells nothing, tells the Owner at once that the holding has no stop-loss, and asks
  again every minute. Nothing can be bought meanwhile. After 10 minutes all trading stops. From then on the holding is
  unprotected until the list can be read or the Owner sells in Alpaca's own app. That is the price of the rule.
- **The list knows a split and the shares have not followed yet.** The same: a message at once, a stop to all trading after
  10 minutes, and the right stop-loss as soon as the number of shares fits.

- **The number of shares has changed and no list says why.** Nothing is ever sold on a guess, also when the list is empty: a
  message at once, and a stop to all trading after 10 minutes.

**What Alpaca's documentation says** (read on 29 December 2026). In a forward split, sell stops that are good until
cancelled are adjusted; in a reverse split such orders are cancelled; "other orders will not be adjusted". Pentad's stop-losses
for shares are day orders, which the page does not name, so they are taken to be "other". It does not say when the number of
shares changes or when the split is listed. The page on paper trading does not mention splits at all. Posts by Alpaca's
staff on its forum, known here only from a search result because the pages could not be opened, say that **paper accounts do
not process splits**, and that in real accounts it often takes a business day. If so, a split in the paper account ends in
a stop to all trading that only the Owner can clear, by selling the holding in Alpaca's own app, and the paper result shows
a loss that never happened.

Three things the rule cannot do. A small split, such as 5-for-4 or 4-for-3, cannot be told from a bad day by its price; only the lists
and the number of shares show it. If a split is on no list the evening before, the stop-loss resting at Alpaca still has the old
price at the opening; what Alpaca then does with it is for the probe to find out. And if a split reaches the list only
after the opening, a list read before that shows none, and the shares are sold. A coin has no splits, so its stop-loss
always works.

## For the Owner to decide

**Small rests of coins.** Alpaca takes its fee in the coin, so a sale can leave a crumb too small to sell or to protect.
As built, the strict rule holds: a crumb is a holding without a stop-loss, so it stops all trading after 10 minutes, and
again each time trading is resumed while the crumb is there. Leaving crumbs under $10 out of that rule would loosen a
check, so it needs his own word.

**Selling while the account's value is unknown.** When one holding has no fresh price, or our figure is more than 0.5% from
Alpaca's, the value of the account is unknown and the risk gate blocks every order, sales too. One quiet coin can so stand
in the way of every sale. A sale closes its whole position, so letting it through would be safe in that respect, but it
turns a block into a pass, so it needs his own word. Stop-losses are not affected.

## For the probe to prove

Alpaca's smallest order for coins; that a stop holds its shares back from a sale; that no stop is taken while the buy is
open; that a stop works on part of a share (two pages of Alpaca's documentation disagree); that the same order sent twice is
refused; whether closing a whole coin
position leaves a rest; what happens to a resting stop on the morning of a split (Alpaca's page
on orders says that `replaced` can also come from a corporate action); and that a stop changed in Alpaca's app comes back as a
new order whose `replaces` names ours, also after a second change.
