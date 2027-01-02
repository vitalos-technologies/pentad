import type { Lesson } from '../paths.ts';
import { Agreed, Keener } from '../pictures-one.tsx';

export default {
  id: 'why-prices-move', title: 'Why prices move', more: 'limits/how-far-to-trust-it', keep: 'A price moves when people change their minds about what comes next.',
  cards: [
    { kind: 'say', title: 'A price is an agreement', text: 'Every trade needs a buyer and a seller. The price you see is usually the last one that two of them agreed on.', picture: { Own: Agreed } },
    { kind: 'say', title: 'The keener side moves it', text: 'When many want to buy, they have to offer more. When many want to sell, they have to take less.', picture: { Own: Keener } },
    {
      kind: 'say', title: 'Good news can disappoint', text: 'NOVA earns more than last year, and its price falls. People had hoped for even more, and had already paid for it.',
      picture: { lines: [[99, 100, 99.5, 101, 102, 101.5, 103, 104], [96, 97, 95.5, 96, 95]], levels: [{ at: 104, label: 'Before the news: $104' }], dot: 'After it: $96', at: 'next', says: 'A price that rises to $104 before the news and opens at $96 after it.' },
    },
    {
      kind: 'say', title: 'In Pentad', text: 'Pentad looks at the company’s figures and at the trend so far. What comes next it doesn’t know, and nobody does.',
      picture: { rows: [['The company’s figures', 'Checked'], ['The trend so far', 'Checked'], ['Tomorrow’s price', 'Nobody knows']] },
    },
    { kind: 'ask', title: 'A company reports a record profit, and its price falls. What is the likeliest reason?', answers: ['The figures are false', 'People had expected even more', 'It is a mistake that soon passes'], right: 1, why: 'What people hoped for was in the price already. The surprise moves it, good or bad.' },
    { kind: 'ask', title: 'A price has fallen five days in a row. What does it do next?', answers: ['It rises, because it is due', 'It goes on falling', 'Nobody can know'], right: 2, why: 'A price has no memory of what is due. Five bad days can be followed by a good one, or by a sixth.' },
  ],
} satisfies Lesson;
