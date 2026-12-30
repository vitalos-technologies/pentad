import type { Topic } from '../articles.ts';
import { F } from '../facts.ts';

export default {
  id: 'money', title: 'Read your money', sum: 'Your value, what you hold, and where a gain came from', icon: 'wallet',
  articles: [
    {
      id: 'read-today', title: 'Read Today', sum: 'Your value, compared with doing nothing.', about: ['01'], open: ['Today', '/'], words: 'today value portfolio since start buy and hold chart line eye hide amounts',
      text: `
At the top is your **Portfolio value**: cash and everything you hold, at the newest prices.

## The two lines
The bright line is your account since the start. The dashed one is **Buy & hold**: what the same money would have done if you had bought every name once on the first day and left it alone. If the dashed line is higher, Pentad’s work was worth less than doing nothing. See [Buy and hold](buy-and-hold).

## Below it
- the last evening: how many names were researched, and when
- a card, when proposals wait for you
- your watchlist, with signs, prices and calls

## Hide the amounts
Tap the eye beside **Portfolio value**. Every amount of yours then reads “••••” on this phone, on all screens. Prices and percentages stay, and so does what an order costs.
`,
    },
    {
      id: 'portfolio-and-position', title: 'What you hold', sum: 'Portfolio shows all of it, Position one name.', about: ['03', '04'], open: ['Portfolio', '/portfolio'], words: 'portfolio position holdings average cost invested cash weight return',
      text: `
## Portfolio
| **Invested** | what your holdings are worth now
| **Cash** | what is not invested
| **Investment mix** | how the two, and the kinds of holding, are split
| **Holdings** | every name, with its value and what it gained or lost

## Position
Tap a holding.
| **Average cost** | what you paid for one, on average
| **Last price** | the newest price, and from when it is
| **Portfolio weight** | its share of your account
| **Stop-loss** | the price at which it is sold. **Not working** means that none is resting now: see [The stop-loss](the-stop-loss)

**Manager view** is what the manager last said about it. From here you can also set an alert or open its orders.

Everything is in US dollars.
`,
    },
    {
      id: 'where-your-money-is', title: 'Where your money is', sum: 'The shares by name, by kind and by sector.', about: ['25'], at: '/allocation', open: ['Allocation', '/allocation'], words: 'allocation weights split sector diversification spread limit',
      text: `
[Allocation](/allocation) splits your account three ways: **By name**, **By kind** and **By sector**.

Look at the largest name first. A purchase may bring one name to ${F.maxPosition} at most. If it grew past that by itself it is marked, and nothing is sold for it.

A holding without a price is named and left out. The other shares then look larger than they are, and the screen says so.
`,
    },
    {
      id: 'where-a-gain-came-from', title: 'Where a gain came from', sum: 'Sold or still open, dividends, fees, and money you paid in.', about: ['26'], at: '/profit-loss', open: ['Profit and loss', '/profit-loss'], words: 'profit loss gains realised unrealised dividends fees income paid in',
      text: `
[Profit and loss](/profit-loss) takes the change in value over a time you choose, and splits it into parts that add up to it exactly.

| **Gains made by selling** | done, and safe from the next price move
| **Change in what is held** | on paper only. It can still go away
| **Dividends** | paid by companies
| **Fees** | taken by Alpaca or the exchange
| **Money paid in** | is no gain. **Money taken out** is no loss
| **Not explained** | no record says where it came from. It is never counted as a gain

It begins with the second close in New York, because it needs two days to compare.
`,
    },
    {
      id: 'an-earlier-day', title: 'Your account on an earlier day', sum: 'Value, cash and holdings as they were at that close.', about: ['27'], at: '/portfolio-history', open: ['Portfolio history', '/portfolio-history'], words: 'portfolio history day past close value then',
      text: `
On [Portfolio history](/portfolio-history) choose a day. You see what you held at that close, and what happened on the day: bought, sold, a dividend, a fee, money in or out.

**Not stored** means that nothing was recorded for a day. It stays a gap. Pentad doesn’t fill it with a guess.
`,
    },
    {
      id: 'every-movement-of-cash', title: 'Every movement of cash', sum: 'What came in, what went out, and what is held back.', about: ['24'], at: '/cash', open: ['Cash ledger', '/cash'], words: 'cash ledger money in out deposits fees dividends reserved buying power',
      text: `
[Cash ledger](/cash) begins with the cash on the first day and lists everything that changed it, each thing once.

**Held back for open orders** is cash that an order may still need. If the order is cancelled, it is free again.

The screen shows the cash at Alpaca and the cash in Pentad’s own records. Right after an order fills the two can differ for a moment. If they stay different, Pentad [stops and asks you](when-the-account-does-not-match).
`,
    },
    {
      id: 'why-a-price-can-be-old', title: 'Why a price can be old', sum: 'Every price says from when it is. There are five reasons.', words: 'price old stale close delay offline no price time not updating',
      text: `
Beside a price stands its time, or the day of the close. An older one is usually right:

1. **New York is closed.** Shares then show the last close. New York is open on weekdays, usually from 14:30 to 21:00 UK. Coins trade all the time.
2. __You are offline.__ The screen says “Offline. Saved” with the time. It shows what the phone kept, for ${F.offlineHours} hours at most.
3. **No newer prices for now.** Pentad has asked as often as it may, and waits a moment.
4. **No price.** The provider has none, or the price jumped so much that it can’t be right without an explanation. Then Pentad shows none rather than a wrong one.
5. **Not updating since.** The app has stopped asking. Close it and open it again.

An order is never made from an old price. The checks ask for a fresh one each time, and without one nothing is sent.
`,
    },
  ],
} satisfies Topic;
