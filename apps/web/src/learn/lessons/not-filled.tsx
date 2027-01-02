import type { Lesson } from '../paths.ts';
import { Part, TwoSides } from '../pictures-two.tsx';

export default {
  id: 'not-filled', title: 'Why an order may not fill', more: 'orders/after-you-confirm', keep: 'An order that doesn’t fill costs you the chance, not your money.',
  cards: [
    { kind: 'say', title: 'A trade needs two', text: 'You can only buy when somebody sells at your price. Until then the order waits: it isn’t “filled”.', picture: { Own: TwoSides } },
    {
      kind: 'say', title: 'The price ran away', text: 'Your limit is $100. The price rises and doesn’t come back, so nothing is bought.',
      picture: { lines: [[101.6, 102.1, 101.4, 102, 101.7, 103.4, 104.9, 105.5, 105.2, 105.4]], levels: [{ at: 100, label: 'Your limit $100' }], dot: 'Without you', says: 'A price that starts a little above your limit of $100 and rises to $105.40 without touching it.' },
    },
    { kind: 'say', title: 'Or only a part', text: 'Sometimes too few people sell at your price. Then you get a part of what you wanted, and that part is yours.', picture: { Own: Part } },
    {
      kind: 'say', title: 'In Pentad', text: 'An order for shares lasts until New York’s next close. Then it ends, and nothing more is bought.',
      picture: { rows: [['It filled', 'Yours, with a stop-loss'], ['It didn’t', 'It ends at the close'], ['Either way', 'You get a message']] },
    },
    { kind: 'ask', title: 'Your limit is $100. The price goes to $104 and stays there. What do you have?', answers: ['Shares at $100 each', 'Shares at $104 each', 'No shares, and your money'], right: 2, why: 'Nobody sold at $100. You missed a rise, and you lost nothing.' },
    { kind: 'ask', title: 'An order ended without a fill. What went wrong?', answers: ['Perhaps nothing at all', 'The broker lost it', 'You offered too much'], right: 0, why: 'The limit did its work: it kept you from paying more than you meant to.' },
  ],
} satisfies Lesson;
