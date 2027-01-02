import { F } from '../../help/facts.ts';
import type { Lesson } from '../paths.ts';
import { Gap } from '../pictures-two.tsx';

export default {
  id: 'costs', title: 'What trading costs', more: 'money/where-a-gain-came-from', keep: 'Every trade costs something, even when nobody sends you a bill.',
  cards: [
    { kind: 'say', title: 'Two prices at once', text: 'Somebody sells at $100.10, somebody else buys at $100. The gap is called the spread, and whoever is in a hurry pays it.', picture: { Own: Gap } },
    {
      kind: 'say', title: 'Small, but it adds up', text: 'A cost of 0.2% looks like nothing. Trade the same $1,000 fifty times, and about $95 is gone.',
      picture: { lines: [Array.from({ length: 11 }, (_, k) => 1000 * 0.998 ** (5 * k))], levels: [{ at: 1000, label: 'You start with $1,000' }], dot: '$905 after 50 trades', says: 'A line that falls steadily from $1,000 to $905 over fifty trades.' },
    },
    {
      kind: 'say', title: 'What else takes a part', text: 'A broker or an exchange may charge a fee. Changing pounds into dollars costs a little, and a gain can be taxed.',
      picture: { rows: [['Spread', 'In every price'], ['Fees', 'Often higher for coins'], ['Pounds to dollars', 'At every change'], ['Tax', 'On some gains']] },
    },
    {
      kind: 'say', title: 'In Pentad', text: 'Practice orders are kinder than real ones. So the final judgement before real money takes a cost off every trade.',
      picture: { rows: [['Each trade in shares', F.costShares], ['Each trade in coins', F.costCoins]] },
    },
    { kind: 'ask', title: 'You buy and sell again at once. The price hasn’t moved. What do you have?', answers: ['The same as before', 'A little less', 'A little more'], right: 1, why: 'You buy at the higher price and sell at the lower one. The spread is what is missing.' },
    { kind: 'ask', title: 'Two plans earn the same before costs. Which one leaves you more?', answers: ['The one that trades less', 'The one that trades more', 'Both the same'], right: 0, why: 'Every trade pays again, and has to earn that back first.' },
  ],
} satisfies Lesson;
