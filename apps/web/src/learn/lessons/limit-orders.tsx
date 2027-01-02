import { F } from '../../help/facts.ts';
import type { Lesson } from '../paths.ts';

export default {
  id: 'limit-orders', title: 'Market and limit orders', more: 'trades/read-a-proposal', keep: 'A market order takes the price there is. A limit order names its own.',
  cards: [
    {
      kind: 'say', title: 'A market order', text: 'It buys at once, at the price there is. If the price is jumping, that can be more than you saw.',
      picture: { lines: [[99.9, 99.6, 99.8, 99.5, 99.9, 102.5, 102.9, 102.7, 102.6]], levels: [{ at: 100, label: 'You saw $100' }], dot: 'Bought at $102.60', says: 'You saw $100. The price jumps, and the order buys at $102.60.' },
    },
    {
      kind: 'say', title: 'A limit order', text: 'You name the most you would pay. It buys at that price or lower, and never above it.',
      picture: { lines: [[103, 103.6, 102.9, 103.2, 102.1, 101.2, 100]], levels: [{ at: 100, label: 'Your limit $100' }], dot: 'Bought', says: 'A price that falls from $103 to your limit of $100, where the order buys.' },
    },
    {
      kind: 'say', title: 'Speed or price', text: 'A market order nearly always buys, at a price you didn’t choose. A limit order keeps your price, and may never buy.',
      picture: { rows: [['Market order', 'Fast, at any price'], ['Limit order', 'Price kept, may wait']] },
    },
    {
      kind: 'say', title: 'In Pentad', text: 'A purchase is always a limit order, set a little above the last price. A sale you approve takes the market price.',
      picture: { rows: [['The last price', '$80.00'], ['Limit for a share', `${F.bufferShares} above it`], ['A sale', 'The market price']] },
    },
    { kind: 'ask', title: 'Your limit is $100. Somebody sells at $99.50. What happens?', answers: ['Nothing: it isn’t $100', 'You buy near $99.50', 'You buy at $100'], right: 1, why: 'A limit is the most you would pay, not the price you have to pay. Cheaper is welcome.' },
    { kind: 'ask', title: 'The price is jumping about. Which order can cost more than you expected?', answers: ['A market order', 'A limit order', 'Neither of them'], right: 0, why: 'It takes the price it finds. A limit order would wait, or not buy at all.' },
  ],
} satisfies Lesson;
