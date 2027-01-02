import { F } from '../../help/facts.ts';
import type { Lesson } from '../paths.ts';
import { Kinder, Pretend } from '../pictures-one.tsx';

export default {
  id: 'paper-money', title: 'Paper money first', more: 'start/modes', keep: 'Paper money teaches you the steps, and proves little about real money.',
  cards: [
    { kind: 'say', title: 'Real prices, pretend money', text: 'Paper money is money for practice. You buy and sell at real prices, but no real dollar moves.', picture: { Own: Pretend } },
    {
      kind: 'say', title: 'Mistakes cost nothing here', text: 'You put $1,000 of paper money into NOVA, and it falls to $700. You see how that goes, and it costs you nothing.',
      picture: { lines: [[100, 99.5, 98, 96, 97, 92, 88, 90, 84, 79, 81, 75, 70]], levels: [{ at: 100, label: 'You bought at $100' }], dot: '−$300, on paper', says: 'A price that falls from $100 to $70: $300 less, on paper.' },
    },
    { kind: 'say', title: 'What it can’t teach you', text: 'Paper orders fill more easily than real ones, and cost nothing. And it’s easy to stay calm when the loss isn’t yours.', picture: { Own: Kinder } },
    {
      kind: 'say', title: 'In Pentad', text: `You start on paper. Real money stays locked until a trial of at least ${F.weeksMin} weeks has met its conditions, and you say yes.`,
      picture: { rows: [['Practice money', F.cash], ['At the top of the screen', 'Paper mode'], ['Real money', 'Locked']] },
    },
    { kind: 'ask', title: 'Which of these is real when you trade on paper?', answers: ['The prices', 'The gains', 'The losses'], right: 0, why: 'The prices are the market’s own. Gains and losses are only written down: nobody pays you, and you pay nobody.' },
    { kind: 'ask', title: 'Your paper money grew by 10% in two months. What does that show?', answers: ['You are ready for real money', 'The next months go well too', 'Not much yet'], right: 2, why: 'Two months can be luck. Real orders also cost something, and don’t always fill.' },
  ],
} satisfies Lesson;
