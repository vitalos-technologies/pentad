import { F } from '../../help/facts.ts';
import type { Lesson } from '../paths.ts';
import { TryHowMuch } from '../try-how-much.tsx';

export default {
  id: 'how-much', title: 'How much in one stock', more: 'trades/how-big', keep: 'You can’t choose the fall. You can choose how much is in it.',
  cards: [
    {
      kind: 'say', title: 'Any stock can halve', text: 'Even large, well-known companies have lost half their value within a year. Nobody can say which is next.',
      picture: { lines: [[100, 98, 99, 96, 91, 93, 84, 78, 81, 70, 64, 66, 57, 50]], levels: [{ at: 100, label: 'You paid $100' }], dot: 'A year later: $50', says: 'A price that falls from $100 to $50 within a year.' },
    },
    { kind: 'try', Play: TryHowMuch, title: 'How much is in it?', text: 'You have $10,000. Choose how much of it is in NOVA, an invented share, then let NOVA fall.' },
    {
      kind: 'say', title: 'It works both ways', text: 'A small part keeps a gain small too. That is the price of a loss that you can bear.',
      picture: { rows: [['5% in NOVA, it doubles', '+5%'], ['5% in NOVA, it halves', '−2.5%'], ['50% in NOVA, it doubles', '+50%'], ['50% in NOVA, it halves', '−25%']] },
    },
    {
      kind: 'say', title: 'In Pentad', text: `A trade usually takes ${F.size} of your account. A stock may grow past its limit by itself, but no purchase may take it there.`,
      picture: { rows: [['Usual size of a trade', F.size], ['Largest size', F.sizeMax], ['Limit for one stock', F.maxPosition]] },
    },
    { kind: 'ask', title: '10% of your money is in NOVA, and NOVA falls by half. What does all your money lose?', answers: ['50%', '10%', '5%'], right: 2, why: 'Half of a tenth is 5%. The other 90% wasn’t in it.' },
    { kind: 'ask', title: 'You are quite convinced of one stock. What does that change about its risk?', answers: ['Nothing: it can still halve', 'A fall is less likely', 'More of it is fine'], right: 0, why: 'A price doesn’t know what you think of it. How much you put in is yours to choose.' },
  ],
} satisfies Lesson;
