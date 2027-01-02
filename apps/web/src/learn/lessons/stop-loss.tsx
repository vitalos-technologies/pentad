import { F } from '../../help/facts.ts';
import type { Lesson } from '../paths.ts';
import { TryStop } from '../try-stop.tsx';

export default {
  id: 'stop-loss', title: 'The stop-loss', more: 'orders/the-stop-loss', keep: 'A stop-loss makes a fall smaller. It doesn’t choose the price.',
  cards: [
    {
      kind: 'say', title: 'An order that waits', text: 'You bought at $100. Your holding is sold by itself if the price falls to $92.',
      picture: { lines: [[100, 101, 99.5, 102, 104, 103, 105, 102, 99, 97, 94.5, 92]], levels: [{ at: 100, label: 'You paid $100' }, { at: 92, label: 'Stop-loss $92', tone: 'stop' }], dot: 'Sold', says: 'A price that rises from $100, then falls to the stop-loss at $92, where it is sold.' },
    },
    { kind: 'try', Play: TryStop, title: 'Where would you put it?', text: 'You have $1,000 in it. Move the line.' },
    {
      kind: 'say', title: 'A price can jump over it', text: 'News comes at night. The next morning opens at $85, so that is where it sells. Not at $92.',
      picture: { lines: [[100, 99, 101, 100, 98.5, 99.5, 98, 97], [85, 86, 84.5, 87, 86]], levels: [{ at: 92, label: 'Stop-loss $92', tone: 'stop' }], dot: 'Sold at $85', at: 'next', says: 'A price that ends a day at $97 and opens the next at $85, below the stop-loss at $92.' },
    },
    {
      kind: 'say', title: 'In Pentad', text: `Everything Pentad buys gets one, ${F.stop} below what you paid. It also works while your phone is off.`,
      picture: { rows: [['You paid', '$100.00'], ['Stop-loss', '$92.00'], ['State', 'Working']] },
    },
    { kind: 'ask', title: 'Your stop-loss is at $92. Overnight the price goes from $100 to $85. Where does it sell?', answers: ['At $92', 'Near $85', 'Not at all'], right: 1, why: 'It sells at the first price there is. In a jump, that can be far below your line.' },
    { kind: 'ask', title: 'What is wrong with a very tight stop-loss, such as 2%?', answers: ['It costs a fee', 'Nothing: tighter is better', 'An ordinary dip can sell it'], right: 2, why: 'Most prices move 2% now and then. You would be out before the rise.' },
  ],
} satisfies Lesson;
