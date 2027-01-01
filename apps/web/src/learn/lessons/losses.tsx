import { F } from '../../help/facts.ts';
import type { Lesson } from '../paths.ts';
import { Doubling, WayBack } from '../pictures-two.tsx';

export default {
  id: 'losses', title: 'Living with losses', more: 'safety/the-daily-loss-limit', keep: 'The deeper the fall, the steeper the way back. Don’t chase it.',
  cards: [
    { kind: 'say', title: 'The way back is steeper', text: 'After a fall of 50%, $100 is $50. To be $100 again it has to rise by 100%.', picture: { Own: WayBack } },
    {
      kind: 'say', title: 'Small falls are easier', text: 'After a small loss the way back is nearly as short as the fall. After a deep one it is very long.',
      picture: { rows: [['Down 10%', 'Needs +11%'], ['Down 20%', 'Needs +25%'], ['Down 50%', 'Needs +100%'], ['Down 90%', 'Needs +900%']] },
    },
    { kind: 'say', title: 'Don’t chase it', text: 'Many people double the next trade to win a loss back. After a few bad ones a small loss is a large one.', picture: { Own: Doubling } },
    {
      kind: 'say', title: 'In Pentad', text: 'Losses come, also when every check was positive. The limits help to keep one of them, and one bad day, small.',
      picture: { rows: [['One stock', `Stop-loss ${F.stop} below`], ['One day', `No buying after −${F.dayLoss}`], ['The Scorecard', 'Shows losses like wins']] },
    },
    { kind: 'ask', title: 'A share falls by 20%. What rise brings it back?', answers: ['20%', '25%', '40%'], right: 1, why: '$100 is now $80. The missing $20 is a quarter of $80.' },
    { kind: 'ask', title: 'Your last three trades lost. What does that say about the next one?', answers: ['By itself, nothing', 'A win is due', 'It should be bigger'], right: 0, why: 'The market owes you nothing. The next trade has to stand on reasons of its own.' },
  ],
} satisfies Lesson;
