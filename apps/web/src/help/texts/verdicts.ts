import type { Topic } from '../articles.ts';
import { F, ON } from '../facts.ts';

export default {
  id: 'verdicts', title: 'Read a verdict', sum: 'F, S and T, and how they become a call', icon: 'file-text',
  articles: [
    {
      id: 'signals', title: 'What F, S and T mean', sum: 'Three checks, each with a plus, an equal sign or a minus.', words: 'signals signs plus minus equal dot f+ s= t- letters',
      text: `
Beside every stock and coin stand three letters with a sign.

[[signals]]

| F | Fundamentals: the company itself
| S | Sentiment: the news about it
| T | Technicals: the trend of its price

| + | speaks for it
| = | neither for nor against, or too little to say
| − | speaks against it
| · | no verdict: that check had nothing to go on, or its answer couldn’t be used

In the picture the company looks good, the news is mixed and the trend of the price speaks against it. That is not enough for a Buy. [From three signs to a call](from-signs-to-a-call) says why.
${ON.news ? '' : '\n! S is not in use at the moment: Pentad gives its AI no news. Two checks count, F and T, and a Buy needs a plus from both.\n'}
## Where you see them
On Today, in Discover and on the page of each stock or coin. There each check also has its reason in one sentence.
`,
    },
    {
      id: 'fundamentals', title: 'Fundamentals: the company', sum: 'An AI scores the company’s own figures from 0 to 10.', words: 'company figures earnings filings score revenue profit positive neutral negative',
      text: `
This agent reads the figures the company itself has reported, such as sales, profit and debt. Of its filings with the SEC it sees only the form and the day, not the text.${ON.coinFigures ? ' For a coin it reads the coin’s own figures.' : ''} It never reads the news.

It gives a score from 0 to 10, and code turns that into the sign.

| ${F.fPlus} to 10 | Positive, a plus
| ${F.fMinus + 1} to ${F.fPlus - 1} | Neutral, an equal sign
| 0 to ${F.fMinus} | Negative, a minus

A grave filing takes a plus away, whatever the score. [Why a good stock gets no Buy](why-no-buy) names them.

When nothing new was reported since the day before, the last verdict stands, and its page says since when.
${ON.coinFigures ? '' : '\n! Coins have no Fundamentals verdict at the moment, so no coin can be proposed. They are still shown and followed.\n'}
`,
    },
    {
      id: 'sentiment', title: 'Sentiment: the news', sum: ON.news ? 'An AI reads each story as good or bad, and code counts.' : 'Not in use at the moment. This is how it works when it is.', words: 'news stories bullish bearish sentiment x twitter sources',
      text: `
${ON.news ? '' : '! This check is switched off: Pentad gives its AI no news. A Buy goes by the other two.\n\n'}The agent marks each story about a stock or coin as good, bad or neutral. Code then counts: of the stories that take a side, how many are good?

| ${F.sPlus} or more | a plus
| in between | an equal sign
| ${F.sMinus} or less | a minus
| fewer than ${F.stories} stories | an equal sign, and “Not enough news”

${ON.news ? `## Whose news counts\nOnly these may count: ${F.sources.join(', ')}. A story from anywhere else is not used. That a name is on this list doesn’t mean that Pentad gets its stories. ` : ''}Several stories at once in the same direction count for less, so that one event told many times doesn’t decide.

Good news alone never makes a Buy. Posts on X are not read.
`,
    },
    {
      id: 'technicals', title: 'Technicals: the trend', sum: `Is the price above its ${F.window}-day average, and is that average rising?`, words: 'trend 200 day average moving chart pass mixed fail rising',
      text: `
This check is arithmetic, no AI. It asks two questions about the closing prices.

1. Is the price above the average of its last ${F.window} days?
2. Has that average been rising for at least ${F.weeks} weeks?

| **Pass** | yes to both: a plus
| **Mixed** | not clear either way: an equal sign
| **Fail** | the price is below, and the average is lower than ${F.weeks} weeks ago: a minus
| **Not enough history** | it is too new to say, and can’t be bought

The sentence beside it is made by code from the same numbers, such as “12% above the ${F.window}-day average, which has risen for 9 weeks”. You can see it drawn on the [chart](one-name).
`,
    },
    {
      id: 'from-signs-to-a-call', title: 'From three signs to a call', sum: 'How a stock or coin becomes a Buy, a Hold or a Sell.', words: 'call buy hold sell decision manager shortlist agree',
      text: `
[[calls]]

## Code sorts first
A stock or coin can only become a Buy when at least ${F.pluses} of the checks have a plus and none has a minus. Code sees to that: for any other the manager may not say Buy.

## Then the manager weighs
It sees the best candidates, everything you hold and everything you pinned. For each it says one of three things, picks its main reason from a fixed list, and names the checks it rests on.

| **Buy** | open a position, with a size
| **Hold** | do nothing. For one you don’t hold it means: not now
| **Sell** | close the whole position. For one you don’t hold it means: would not hold it

Pentad never bets on a fall, never borrows, and never sells only a part.

## “2 of 3 agree”
This counts how many checks point the same way as the call, out of those that have a verdict.${ON.news ? '' : ' While Sentiment is off it says “of 2” for a share and “of 1” for a coin.'} It is not a chance of being right. How often the calls were right is on the [Scorecard](the-scorecard).
`,
    },
    {
      id: 'why-no-buy', title: 'Why a good stock gets no Buy', sum: 'The rules that hold it back, even with good signs.', words: 'rose too fast waiting not eligible no buy blocked filing bankruptcy delisting news headline fraud recall halt investigation',
      text: `
| **Rose too fast: waiting** | it went up more than ${F.chaseShares} in ${F.chaseDays} trading days, or ${F.chaseCoins} for a coin. Pentad doesn’t run after it
| **No verdict** | a check had nothing to go on, or its answer couldn’t be used. Not known means no
| A grave filing | the company told the SEC of a bankruptcy (no buy for ${F.bankrupt} days), of old accounts that can’t be relied on (${F.accounts} days), or of leaving the exchange (${F.delisting} days)
| A grave headline | news about it speaks of bankruptcy or of accounts in doubt (no buy for ${F.newsBankrupt} days), of fraud or leaving the exchange (${F.newsFraud}), or of a halt, a recall or an investigation (${F.newsHalt}). A fixed list of words finds them, no AI
| Old facts | a check is from an earlier day, or the company’s filings couldn’t be read for ${F.filingsDays} days
| News not read | tonight’s news couldn’t be read, or the older news of one that is new on the list. A silent source is no quiet day
| Already held | Pentad buys a stock or coin once, and doesn’t add to it
| A limit | today’s number of trades is used, or cash is short. See [The five checks](the-five-checks)

For the first four its page says which it was. A limit stands on the proposal.

The days without a buy are a judgement, not a measured best. Companies from other countries that file in another form are not covered by the rule about filings.

The rule about headlines reads them in English only. It misses what is told in other words, or of a company by a name Pentad doesn’t know, and can hold back a stock or coin without need. It never sells anything.
`,
    },
    {
      id: 'one-name', title: 'One stock on one page', sum: 'The price, the chart, the three reasons, and what you can do.', about: ['09', '10'], open: ['Discover', '/discover'], words: 'asset detail chart candles average volume indicators line full screen',
      text: `
Tap any stock or coin to open its page. From top to bottom:

- **the price**, how it moved, and from when it is
- a line of the price against its ${F.window}-day average
- the three checks, each with its sign and its reason
- the way to a proposal, if one waits for it

With the bookmark you pin it to your watchlist.

## The chart
Prices stand at its side. Put a finger on it to read one day.

**Advanced chart** shows more: candles or a line, the ${F.window}-day average and the volume. Turn the parts on and off under **Indicators**, and tap **Full screen** for a larger view. **Draw a line** puts a line at a price, for your eye only. It is not an order and not an alert.

**1D** and **1W** show prices within the day. Alpaca gives those of shares 15 minutes late, so the chart says up to when it goes. The point at its end is the newest price.

While New York trades, a stock’s price changes here by itself, and a coin’s does day and night. It is green for a moment when it rose and red when it fell. The time beside it is that of the last trade. For stocks that is a trade on one exchange, IEX, so another app can show a slightly different price.

**Set price alert** tells you when the price gets somewhere. See [Price alerts](price-alerts).
`,
    },
    {
      id: 'every-name-of-an-evening', title: 'All stocks of one evening', sum: 'All verdicts in one list, and what changed since the day before.', about: ['32'], at: '/research', open: ['Research centre', '/research'], words: 'research centre changed missing all names stocks coins verdicts list',
      text: `
[Research centre](/research) has every stock and coin that an evening was due to look at. At the top it says how many were due, how many were done, and how many of them you pinned.

- **Changed** shows only those whose signs are other than the evening before.
- **Missing** shows those where a check had no answer.
- Tap one for its [full report](the-full-report).

Another evening opens from its Daily run, with **All stocks of this run**.
`,
    },
    {
      id: 'the-full-report', title: 'The full report on a stock', sum: 'What each agent had in front of it, and what it made of that.', about: ['33'], at: '/research/run/NAME', open: ['Research centre', '/research'], words: 'agent report facts reason verdict rests on disagree evidence',
      text: `
This is the hardest page to read and the most honest one. It shows one stock or coin on one evening exactly as it was stored then.

For each check there are two lists.
| **The verdict rests on** | the facts the agent named as its reasons
| **Also in front of it** | what it had too, and didn’t use

What was missing is named as missing. A fact from an earlier day has that day’s date.

## When the checks differ
**They disagree** stands there when one check speaks for a stock or coin and another against it. The card **Portfolio manager** says how it was decided.

A line such as “Unchanged since 12 Jan” means that there was nothing new, so the old verdict still stands.
`,
    },
  ],
} satisfies Topic;
