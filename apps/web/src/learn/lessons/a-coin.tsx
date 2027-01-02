import { F, ON } from '../../help/facts.ts';
import type { Lesson } from '../paths.ts';
import { NeverCloses, SameList } from '../pictures-one.tsx';

export default {
  id: 'a-coin', title: 'What a coin is', more: 'verdicts/fundamentals', keep: 'A coin is an entry in a list, worth what others pay for it.',
  cards: [
    { kind: 'say', title: 'Nothing you can hold', text: 'A coin is an entry in a list. Many computers keep the same list, so no single bank has to.', picture: { Own: SameList } },
    {
      kind: 'say', title: 'No company behind it', text: 'A share is a piece of a company that may earn money. A coin isn’t: it’s worth what the next buyer pays.',
      picture: { rows: [['A share', 'A piece of a company'], ['A coin', 'An entry in a list'], ['A coin’s sales and profit', 'None']] },
    },
    { kind: 'say', title: 'It never closes', text: 'Coins trade day and night, weekends too. Their prices often swing more than those of shares, up and down.', picture: { Own: NeverCloses } },
    {
      kind: 'say', title: 'In Pentad', text: `Pentad looks at ${F.coins} coins every evening, weekends too. ${ON.coinFigures ? 'It may propose one, and you decide.' : 'It proposes none at the moment, because one of its checks has no figures for them.'}`,
      picture: { rows: [['Coins looked at', String(F.coins)], ['At weekends', 'Yes'], ['Can be proposed', ON.coinFigures ? 'Yes' : 'Not now']] },
    },
    { kind: 'ask', title: 'What decides what most coins are worth?', answers: ['What people will pay for them', 'The profit of their company', 'The promise of a bank'], right: 0, why: 'Most coins have no profit and no bank behind them. If the buyers go away, little may be left of the price.' },
    { kind: 'ask', title: 'It is Sunday night. Can the price of a coin move?', answers: ['No, the market is closed', 'Yes, but only a little', 'Yes, as on any other day'], right: 2, why: 'Coins never close. A price can move a long way while you sleep, in either direction.' },
  ],
} satisfies Lesson;
