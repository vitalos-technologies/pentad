import type { Topic } from '../articles.ts';
import { F } from '../facts.ts';

export default {
  id: 'trades', title: 'Say yes or no to a trade', sum: 'Read a proposal, approve it, or skip it', icon: 'square-check',
  articles: [
    {
      id: 'read-a-proposal', title: 'Read a proposal', sum: 'What Pentad would do, why, and what it checked.', about: ['15'], open: ['Proposals', '/proposals'], words: 'proposal review idea trade position limit price stop why this trade',
      text: `
A proposal is an idea, not an order. It waits on [Proposals](/proposals) until you answer or it runs out.

## The four figures
| **Position** | the share of your account it would take, and the amount
| **Limit price** | the most Pentad would pay for one share or coin. A sale says **Market** instead: it sells at the going price
| **Stop-loss** | the price at which it would be sold again to limit a loss. Beside it stands what you would lose then, in dollars and as a part of your account. It can be more when the price jumps over it
| **Broker** | the account the order would go to

## Below them
- **Why this trade** has one line from each check. Tap one to see where it comes from.
- **Risk checks** shows the [five checks](the-five-checks) with their figures.

## How long it waits
Until the next evening run is due, at ${F.runTime} UK. Then it ends, because the facts behind it are old. If the idea is still good, the new run proposes it again. **Good until** under the card says the time, and with **Proposal alerts** on, one message reminds you two hours before.
`,
    },
    {
      id: 'how-big', title: 'How big a trade is', sum: `Usually ${F.size} of your account, never more than ${F.sizeMax}.`, words: 'size amount quantity weight percent how much limit price maximum cost',
      text: `
The manager may ask for a size between ${F.sizeMin} and ${F.sizeMax} of your account; ${F.size} is the usual one. Code works out the number of shares or coins from it and rounds down.

## The limit price
It lies a little above the last price, ${F.bufferShares} for shares and ${F.bufferCoins} for coins, so that a small move doesn’t leave the order behind. Pentad never pays more than that price.

## The maximum cost
On **Review order** you see **Maximum cost**: the number times the limit price. An order can cost less, not more. If one ever did cost more, [all trading would stop](when-pentad-stops-itself).

## Growing later
A stock or coin may grow past its share by itself. Nothing is sold for that. Only a new purchase is refused when it would take one over ${F.maxPosition}.
`,
    },
    {
      id: 'the-five-checks', title: 'The five checks', sum: 'Your limits. Code holds every order against them, three times.', open: ['Agents', '/agents'], words: 'risk gate limits position limit stop-loss new trades daily loss kill switch',
      text: `
[[checks]]

| **Position limit** | no purchase may take one stock or coin over ${F.maxPosition} of your account
| **Stop-loss attached** | every purchase has one, ${F.stop} under the price
| **New trades today** | at most ${F.tradesADay} new trades a day
| **Daily loss** | after a loss of ${F.dayLoss} in a day nothing more is bought
| **Kill switch** | nothing goes out while you have stopped all trading

They run when the idea is made, again when you approve, and again when you confirm, each time on fresh prices. If one fails, nothing is sent and the screen says which.

Of these five a sale only has to pass the position check and the kill switch, because it makes your risk smaller.

Every order has to pass a few more, such as a fresh price and no other open order for the same stock or coin. A purchase also needs enough cash, a stop-loss on everything you hold, and an answer to every [Was this you?](was-this-you).

No agent can change a limit, skip a check or argue with one. The limits are not set in the app either: changing one is a written decision, not a tap.
`,
    },
    {
      id: 'approve-and-confirm', title: 'Approve and confirm', sum: 'Two steps, and your passkey at the end.', about: ['17'], open: ['Proposals', '/proposals'], words: 'approve confirm send order passkey review order buy place',
      text: `
1. On the proposal tap **Approve paper trade**. The five checks run again. Nothing is sent yet.
2. **Review order** opens. Read the maximum cost, and what cash is left after it.
3. Tap **Confirm paper order** and use your passkey. Now the order goes to Alpaca.
4. **Order status** opens and shows how it goes on.

With real money the two buttons leave out the word “paper”, and the screen says **This uses real money.**

## You have ${F.approvalMinutes} minutes
An approval holds for ${F.approvalMinutes} minutes. **Confirm by** says until when. After that tap **Approve again**, so that you confirm fresh figures and not old ones.

## If New York is closed
The order waits for the next session. The screen says **Queues for the next US session. A fill is not guaranteed.** Coins trade day and night.

## If no answer comes
Tap again. The same order is never sent twice.
`,
    },
    {
      id: 'skip', title: 'Skip a trade', sum: 'No is a good answer. It is counted too.', words: 'skip no reject decline undo',
      text: `
Tap **Skip** on the proposal. For ${F.undoSeconds} seconds you can take it back with **Undo**.

That proposal is not sent and doesn’t come back. The next evening may propose the same stock or coin again. Pentad still checks later whether it would have been right. In this way you can see what your own no’s were worth. See [How a call is graded](how-a-call-is-graded).

You never have to answer. If you do nothing, the proposal ends when the next evening run is due, and nothing is bought.
`,
    },
    {
      id: 'blocked-and-ended', title: 'Blocked, expired, closed', sum: 'What it means when a proposal can no longer be approved.', about: ['16'], open: ['Proposals', '/proposals'], words: 'blocked expired closed failed risk review why not',
      text: `
| Blocked | a check failed when it was made. It was never open to a yes. Tap it for the **Risk review**: the limit, and by how much it was missed
| Skipped by you | you said no
| Expired | its time ran out. The screen says why, see below
| A check failed at approval | something had changed since. Nothing was sent
| Sent | you confirmed it. It is now an order
| Closed | it ended for another reason, and there is nothing to do

## Why one expires
| “a newer run replaced it” | the next evening looked again
| “the next evening run was due” | its facts were a day old
| “trading was stopped” | [Stop all trading](stop-all-trading) ends everything that waits
| “the daily loss limit was reached” | nothing more is bought that day. See [The daily loss limit](the-daily-loss-limit)

A blocked idea can’t be let through. If you want another limit, that is a decision to make calmly and in writing, not on the evening itself.
`,
    },
  ],
} satisfies Topic;
