import type { Topic } from '../articles.ts';
import { F, ON } from '../facts.ts';

export default {
  id: 'evening', title: 'Your first evening', sum: 'What happens at night, and what you find afterwards', icon: 'agents',
  articles: [
    {
      id: 'the-evening-run', title: 'What happens in the evening', sum: `At ${F.runTime} UK the agents begin. You need to do nothing.`, open: ['Daily run', '/runs/latest'], words: 'daily run schedule when time night 21:15 research',
      text: `
The run starts by itself at ${F.runTime} UK, after New York has closed. You can leave the app shut.

1. It collects the day’s closing prices, and what companies have filed with the SEC, the US authority.
2. Three checks look at every stock and coin.
3. The portfolio manager sees what you hold, what you pinned and up to ${F.shortlist} candidates, and decides about each: Buy, Hold or Sell.
4. The risk gate checks every idea against your limits.
5. You get a message. Proposals wait until the next run is due.

## Weekends and US holidays
New York is closed then, so the run looks at coins only. Shares keep what was found last. Today says **US market closed: coins only**.

## An evening without a proposal
Most evenings may have none, and that is a result too: nothing was good enough. The Daily run says **No trade today** and why.
`,
    },
    {
      id: 'the-five-agents', title: 'The five agents', sum: 'Three look, one decides, one checks.', about: ['13'], open: ['Agents', '/agents'], words: 'fundamentals sentiment technicals portfolio manager risk gate ai code',
      text: `
[[agents]]

| **Fundamentals** | is the company in good shape? It reads the company’s figures, never the news. See [Fundamentals](fundamentals)
| **Sentiment** | is the news good or bad? ${ON.news ? 'It reads stories from trusted sources.' : 'Not in use at the moment.'} See [Sentiment](sentiment)
| **Technicals** | is the price in a rising trend? This is plain arithmetic, no AI. See [Technicals](technicals)
| **Portfolio manager** | weighs the three and says Buy, Hold or Sell, and why
| **Risk gate** | holds every trade against your limits, and has the last word. This is code, no AI

## What keeps the AI honest
- It gets a sheet of facts that code has put together, and nothing else. It can’t browse, and it can’t place an order.
- It writes no sentence. It gives a score, picks facts from its sheet and reasons from a fixed list. Code writes what you read.
- If Fundamentals picks a fact that isn’t on its sheet, it is asked once more. After that there is **No verdict**.
- A decision of the manager that isn’t true of its stock or coin is dropped.
- What it is given is something to judge, never something to obey.
`,
    },
    {
      id: 'practice-evenings', title: 'Practice evenings', sum: 'Everything runs, with a pretend account and nothing to approve.', words: 'practice dry run pretend account before alpaca',
      text: `
Before orders go to Alpaca, Pentad runs some evenings on real prices with a pretend account. Today says **Practice evening: nothing to approve**.

## What is real
The prices, the filings, the three checks and the manager’s calls. You can read all of it.

## What is not
The account. It holds ${F.cash} that don’t exist. What the manager would have proposed is written in a report, not shown as a proposal, so there is nothing to tap by mistake.

These evenings count for nothing later: they are in no score and in no trial. They end for good once Pentad is connected to Alpaca’s paper account.
`,
    },
    {
      id: 'read-the-daily-run', title: 'Read the Daily run', sum: 'Whether the evening was whole, and what came of it.', about: ['14'], open: ['Daily run', '/runs/latest'], words: 'run complete incomplete failed in progress scheduled timeline steps result',
      text: `
The Daily run shows one evening: how many stocks and coins were looked at, how long it took, the steps of the five agents with their times, and the result.

## What it can say
| **Run scheduled** | it hasn’t begun yet
| **Run in progress** | it is working now
| **Run complete** | everything was looked at
| **Run incomplete** | it finished, but something was missing: a price, an answer, or the day’s AI budget was used up. What is missing has no verdict, or one from an earlier day, and can’t be bought
| **Run failed** | there is no result. Nothing is proposed, what you hold keeps its stop-loss, and the next evening tries again

## From here
Tap a step to see more of it. **All stocks of this run** leads to all verdicts. When this evening went wrong, **Open the last good run** shows the one before.

An old evening always opens with the facts it had on that day. Nothing in it is changed later.
`,
    },
    {
      id: 'when-is-the-next-run', title: 'When the next run is', sum: 'Coming evenings, US holidays, and any that was missed.', about: ['35'], at: '/schedule', open: ['Research schedule', '/schedule'], words: 'schedule holidays closed missed next calendar new york',
      text: `
[Research schedule](/schedule) lists the coming evenings, and says for each whether shares and coins are looked at or **Coins only**.

- Under **New York is closed** are the coming holidays of the exchange.
- **Last complete run** is the newest evening that had everything.
- If an evening was late, incomplete or didn’t happen, it says so there.

The time is always ${F.runTime} UK. New York has closed by then on every day of the year.
`,
    },
  ],
} satisfies Topic;
