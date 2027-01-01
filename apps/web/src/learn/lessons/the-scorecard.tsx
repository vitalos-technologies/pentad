import { F } from '../../help/facts.ts';
import type { Lesson } from '../paths.ts';
import { Hits, Rival } from '../pictures-two.tsx';

const HIT = 100 + parseFloat(F.bandShares);
export default {
  id: 'the-scorecard', title: 'Is it any good?', more: 'results/the-scorecard', keep: 'Don’t ask only whether it gained. Ask whether it beat doing nothing.',
  cards: [
    {
      kind: 'say', title: 'Right or wrong, by rule', text: `${F.horizon} trading days after a call on a share, code compares the prices. A Buy is a hit if the price rose ${F.bandShares} or more.`,
      picture: { lines: [[100, 99.6, 99.3, 99.7, 99.2, 100.5, 102.3, 102.9, 102.7, 102.8].map(v => (v > 100 ? 100 + (v - 100) * (HIT - 100) / 2 : v))], levels: [{ at: 100, label: 'Price at the call: $100' }, { at: HIT, label: `A hit from $${HIT}` }], dot: `After ${F.horizon} days`, says: `A price that starts at $100, dips, and ends above $${HIT}: a hit.` },
    },
    { kind: 'say', title: 'Often right, and still behind', text: 'Seven calls gained $10 each, three lost $40 each. That is seven hits in ten, and $50 less than before.', picture: { Own: Hits } },
    { kind: 'say', title: 'A rival that does nothing', text: 'Buy every stock and coin once, then leave it alone. If all the work can’t beat that, it wasn’t worth its trouble.', picture: { Own: Rival } },
    {
      kind: 'say', title: 'In Pentad', text: 'The Scorecard counts wins and losses alike. Calls you skipped are in it too: leaving them out would flatter it.',
      picture: { rows: [['Ahead of buy & hold', 'Or behind it'], ['Calls correct', 'How often right'], ['Max drawdown', 'The deepest fall']] },
    },
    { kind: 'ask', title: '7 of the first 10 calls were right. Is that skill?', answers: ['Yes, 70% is strong', 'Too few to tell', 'No, it was luck'], right: 1, why: 'Ten coin tosses can come out seven to three. Only many calls can tell the two apart.' },
    { kind: 'ask', title: 'Your account rose 5%. Buy and hold rose 9%. How did Pentad do?', answers: ['Worse than doing nothing', 'Well: it made money', 'Nobody can say'], right: 0, why: 'You gained, and would have gained more by leaving everything alone. The gap is what counts.' },
  ],
} satisfies Lesson;
