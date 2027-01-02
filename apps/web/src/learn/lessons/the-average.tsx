import { F } from '../../help/facts.ts';
import type { Lesson } from '../paths.ts';
import { Calm } from '../pictures-one.tsx';
import { TryAverage } from '../try-average.tsx';

export default {
  id: 'the-average', title: 'The 200-day average', more: 'verdicts/technicals', keep: 'The average shows the direction so far, and it sees a turn late.',
  cards: [
    { kind: 'say', title: 'It calms the line', text: `Take the last price of each of ${F.window} days, and work out their average. Do that again every day, and you get a calm line.`, picture: { Own: Calm } },
    { kind: 'try', Play: TryAverage, title: 'Calm, or quick?', text: 'Choose how many days go into it.' },
    {
      kind: 'say', title: 'Above it, or below', text: 'A price above a rising average has been climbing: people call that an uptrend. It’s a description, not a forecast.',
      picture: { rows: [['The price today', '$112'], [`Average of ${F.window} days`, '$100'], ['So the price is', '12% above it']] },
    },
    {
      kind: 'say', title: 'In Pentad', text: `The trend check asks two things. Is the price above its ${F.window}-day average, and has that average risen for at least ${F.weeks} weeks?`,
      picture: { rows: [['Yes to both', 'Pass'], ['Below, and the average fell', 'Fail'], ['Anything else', 'Mixed'], [`Fewer than ${F.window} days`, 'Not enough history']] },
    },
    { kind: 'ask', title: `A price falls by 30% in a week. What does its ${F.window}-day average do?`, answers: ['It falls by 30% too', 'It hardly moves at first', 'It turns down before the price'], right: 1, why: `A few new prices among ${F.window} change little. That is why the average is late to warn you.` },
    { kind: 'ask', title: 'The price is above a rising average. What do you know?', answers: ['It has been climbing so far', 'It keeps climbing from here', 'It is cheap at the moment'], right: 0, why: 'An average is made of past prices only. A trend can break overnight, and the average shows it later.' },
  ],
} satisfies Lesson;
