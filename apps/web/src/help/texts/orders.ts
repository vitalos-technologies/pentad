import type { Topic } from '../articles.ts';
import { F } from '../facts.ts';

export default {
  id: 'orders', title: 'Follow your order', sum: 'From your yes until it is bought, and the stop-loss after it', icon: 'clock',
  articles: [
    {
      id: 'after-you-confirm', title: 'What happens after you confirm', sum: 'The order goes to Alpaca, waits for the market, and fills or doesn’t.', about: ['18'], open: ['Order history', '/orders'], words: 'order status timeline fill waiting market open queued',
      text: `
**Order status** has a timeline. It goes through these steps, each with its time in the UK.

1. **Risk checks passed**
2. **Approved by you**
3. **Waiting for market open**, if New York is closed
4. **Awaiting fill**: Alpaca is looking for somebody who sells at your price or lower
5. **Filled**: it is yours. Within a minute the stop-loss is placed

While you wait, **Cash reserved** shows what is set aside. An order for shares lasts until New York closes that day, or until the close of the next session if New York was closed when you confirmed. One for a coin lasts until the next evening run is due.

Pentad asks Alpaca every minute and sends you a message when the order fills or ends. There is none when you cancelled it yourself and nothing had filled.
`,
    },
    {
      id: 'what-an-order-says', title: 'What an order says', sum: 'Every state an order can have, in plain words.', words: 'queued checking partly filled filled cancelling cancelled expired rejected state status meaning',
      text: `
[[orders]]

| Checking | sent, and Alpaca hasn’t answered yet. Pentad keeps asking. Nothing is sent a second time meanwhile
| Queued | it waits for the market to open, or for the price. A sale of shares waits in Pentad until New York opens, is checked again then, and ends if it can’t go out that day
| Partly filled | a part was bought or sold. After a purchase Pentad cancels the rest, so that the stop-loss can be placed
| Filled | all of it was bought or sold
| Cancelling | you cancelled it, and Alpaca hasn’t confirmed that yet. Until then it can still fill
| Cancelled | it is over, and nothing more is bought
| Expired | its time ran out before the price was reached. A coin’s purchase that runs out shows Cancelled
| Rejected | Alpaca turned it down. The reason stands beside it. Two in a row [stop all trading](when-pentad-stops-itself)

“Rest cancelled”, “Rest expired” and “Rest rejected” mean that a part was filled before the order ended. That part is yours, and has its own stop-loss.

## “Alpaca did not get this order.”
It never arrived. Nothing was bought. **Send it again** sends the same order once more.
`,
    },
    {
      id: 'cancel-an-order', title: 'Cancel an order', sum: 'Possible until it has filled.', open: ['Order history', '/orders'], words: 'cancel undo stop order too late',
      text: `
1. Open the order, from the message or from [Order history](/orders).
2. Tap **Cancel paper order**, then **Cancel order**.
3. Wait until it says Cancelled. Only then has Alpaca confirmed it.

If it says that it is too late, the order had filled in the meantime. What you bought is yours, with its stop-loss.

A stop-loss can’t be cancelled here. It is there to protect you.
`,
    },
    {
      id: 'the-stop-loss', title: 'The stop-loss', sum: `It sells by itself when a price falls ${F.stop} below what you paid.`, words: 'stop loss protection sell automatically fall gap crash',
      text: `
Everything Pentad buys gets a stop-loss: an order that sells when the price has fallen far enough. What you buy in Alpaca’s own app gets none.

It rests at Alpaca, also while your phone is off. For shares Pentad places it again after each close. If Pentad is down when New York closes, your shares have no stop-loss until it runs again: look in Alpaca’s own app.

## Where it stands
${F.stop} under the price you really paid. It is never moved down, except after a share split. It isn’t moved up either when the price rises.

! A stop-loss limits a loss, it doesn’t rule one out. After bad news a price can open far below it. Then the sale happens at that lower price. A coin’s stop-loss sells at ${F.coinStopRoom} below its price at the lowest. If a coin falls faster, Pentad has to step in.

## When there is none
Pentad looks every minute. If a holding has no working stop-loss, it tells you and tries again. After ${F.noStopMinutes} minutes of trading without one, all trading stops and you get a message. A very small rest can be too small for Alpaca to take one; that is said too.

## When you press Stop
[Stop all trading](stop-all-trading) leaves every stop-loss in place. They can still sell, and that is meant to be so.
`,
    },
    {
      id: 'buy-by-hand', title: 'Buy something yourself', sum: 'Your own order, within the same limits as the agents’.', about: ['64'], words: 'buy purchase own order by hand manual amount invest',
      text: `
This opens when your paper account at Alpaca is connected.

1. Open a stock or coin on [Discover](/discover) and tap **Buy**.
2. Say for how much. Pentad works out the quantity, the highest price and the stop-loss.
3. **Review buy** shows the figures. Your passkey confirms them within ten minutes, and before that nothing is sent.

It is held to the [five checks](the-five-checks), like an order of the agents, and counts among the same new trades of the day. You can buy what is on Pentad’s list and what you don’t hold yet. One such order at a time: the next can begin when it has filled or ended.

The agents don’t judge what you bought yourself. Its [stop-loss](the-stop-loss) works like every other.
`,
    },
    {
      id: 'how-something-is-sold', title: 'How something is sold', sum: 'Four ways: a proposal, the stop-loss, you in Pentad, or you at Alpaca.', words: 'sell exit close position sale take profit',
      text: `
| A proposal | the manager says Sell. You approve and confirm, as with a purchase
| The stop-loss | sells by itself when the price has fallen far enough
| You, in Pentad | **Sell this holding** on [Portfolio](/portfolio), under the name. It opens when your paper account at Alpaca is connected
| You, at Alpaca | in Alpaca’s own app, with the steps below

A sale closes the whole position. It goes out at the market price while New York is open, so the price you get can differ a little from the one you saw. If a sale has to wait, the old stop-loss stays until it can go.

## To sell something in Pentad
This opens when your paper account at Alpaca is connected. Then open the name on Portfolio and tap **Sell this holding**. It is always the whole holding, at the market price. **Review sale** shows the figures, and your passkey confirms them within ten minutes. Before that nothing is sent. While trading is stopped you can’t sell from here.

## To sell something at Alpaca
In Alpaca’s own app, for each name:
1. A share can only be sold while New York is open. A coin can be sold at any hour.
2. Cancel its stop-loss there first. It holds the shares, so they can’t be sold while it rests.
3. Sell at once. While Pentad runs it places a new stop-loss within about a minute, also while trading is stopped.
4. Pentad notices the sale and asks [whether it was you](was-this-you).
`,
    },
    {
      id: 'find-an-old-order', title: 'Find an old order', sum: 'Search, filter, and take the list with you.', about: ['19'], open: ['Order history', '/orders'], words: 'order history search filter export csv file download tax',
      text: `
[Order history](/orders) has every order, newest first. Search by ticker, choose a state, or set the side and the dates under **Date and side**.

**Export activity** saves every order as a file for a spreadsheet, whatever the filter shows.

A line “Outside Pentad” is something that was done at Alpaca itself, not by Pentad.
`,
    },
    {
      id: 'every-single-fill', title: 'Every single fill', sum: 'One line for each time something was really bought or sold.', about: ['30'], at: '/trades', open: ['Trade ledger', '/trades'], words: 'trade ledger fills export price quantity',
      text: `
An order can fill in several parts, at slightly different prices. [Trade ledger](/trades) shows each of them by day, with its number, its price and its time. Two parts of one order stay two lines.

Use Order history to follow an order, and Trade ledger to check what it really cost. A coin’s fee isn’t in it: Alpaca lists that by itself.
`,
    },
    {
      id: 'closed-positions', title: 'Positions that are over', sum: 'From the first purchase to the last sale, and what came of it.', about: ['31'], at: '/closed-positions', open: ['Closed positions', '/closed-positions'], words: 'closed positions finished outcome gain loss length',
      text: `
[Closed positions](/closed-positions) lists everything you no longer hold: when it began, when it ended, how long that was, and what was gained or lost.

Selling a part closes nothing. If you buy the same name again later, that is a new position with a line of its own.
`,
    },
  ],
} satisfies Topic;
