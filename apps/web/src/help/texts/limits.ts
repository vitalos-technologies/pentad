import type { Topic } from '../articles.ts';
import { F } from '../facts.ts';

export default {
  id: 'limits', title: 'What Pentad can’t do', sum: 'Its limits, said plainly', icon: 'info',
  articles: [
    {
      id: 'how-far-to-trust-it', title: 'How far to trust it', sum: 'It is a careful tool. It does not know the future.', words: 'trust advice risk warning lose money financial advice honest limits',
      text: `
! Pentad is not financial advice. Prices can fall, and you can lose money, also when every check was positive.

- __An AI can be wrong.__ It can score a weak company highly. That is why code supplies every number, why there are limits, and why you decide.
- __A trend can break overnight.__ The checks look at what was, not at what comes.
- __Practice is kinder than real life.__ Practice orders fill more easily, and cost nothing.
- __A few weeks prove little.__ Luck looks like skill for a long time.
- __Not everything is seen.__ If New York halts a share after hours, or a company from another country reports in its own way, Pentad may learn of it late.

Put in only what you could do without, and speak to an adviser if you are not at ease with that.
`,
    },
    {
      id: 'what-it-does-not-do', title: 'What it doesn’t do', sum: 'Left out on purpose, or not there yet.', words: 'not supported options short margin deposit withdraw tax pounds automatic language',
      text: `
## Left out on purpose
- It never buys by itself. There is no automatic approval.
- It never borrows, never bets on a fall, and trades no options.
- It doesn’t trade before or after New York’s hours, except coins.
- It gives no agent a way to trade or to change a limit.

## Not there
- Paying in and taking out: you do that at Alpaca.
- Tax reports. The [export](find-an-old-order) gives you the list of orders.
- Pounds. Everything is in US dollars.
- A second user, or another language.
- Stocks that don’t trade in New York.
`,
    },
    {
      id: 'what-pentad-keeps', title: 'What Pentad keeps, and where', sum: 'Your records, your phone, and what the AI gets to see.', about: ['46'], words: 'privacy data stored phone delete records ai anthropic cloudflare email',
      text: `
## In its records
Every run, verdict, proposal, answer, order and grade. They can’t be changed or deleted, not by you either. That is what makes the Scorecard worth anything.

## On your phone
The figures you saw last, for up to ${F.offlineHours} hours, so that the app opens without a connection. Also your choices, such as hidden amounts, and what you have read in this help. **Sign out** clears all but the hidden amounts.

## What the AI gets
Facts about companies, and figures worked out from prices. For its decision the portfolio manager also sees the value of your account, your cash and what you hold. It never gets your name, your email or your keys.

## What anybody can see
Nothing of yours. The app opens only after your sign-in, and a message on the lock screen never shows your balance.
{/preferences}
{/preferences}On [Display and privacy](/preferences) you choose what this phone shows and remembers.
`,
    },
  ],
} satisfies Topic;
