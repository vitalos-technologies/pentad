import { F } from '../../help/facts.ts';
import type { Lesson } from '../paths.ts';
import { Day, Week } from '../pictures-two.tsx';

export default {
  id: 'opening-hours', title: 'When markets are open', more: 'evening/when-is-the-next-run', keep: 'New York is usually open from 14:30 to 21:00 UK. Coins never close.',
  cards: [
    { kind: 'say', title: 'New York keeps hours', text: 'US shares trade mainly on weekdays, usually from 14:30 to 21:00 UK time. On US holidays New York stays shut.', picture: { Own: Day } },
    { kind: 'say', title: 'Coins never close', text: 'They trade all day, every day, also at night and at the weekend.', picture: { Own: Week } },
    {
      kind: 'say', title: 'A few odd weeks', text: 'The US and the UK change their clocks on different days. In between, New York opens an hour earlier for you.',
      picture: { rows: [['Most of the year', '14:30 to 21:00'], ['Some weeks in March', '13:30 to 20:00'], ['A week in autumn', '13:30 to 20:00']] },
    },
    {
      kind: 'say', title: 'In Pentad', text: 'The evening run begins when New York has closed. Say yes tonight, and an order for shares waits for the next opening.',
      picture: { rows: [['New York closes', '21:00 UK'], ['The evening run', `${F.runTime} UK`], ['Your order can fill', 'From the next 14:30']] },
    },
    { kind: 'ask', title: 'It is Saturday noon in the UK. What can you trade?', answers: ['Shares and coins', 'Only coins', 'Neither of them'], right: 1, why: 'New York is shut at the weekend. Coins have no closing time.' },
    { kind: 'ask', title: 'In Pentad you say yes to a share at 22:00 UK. When can it be bought?', answers: ['At once', 'At midnight', 'When New York opens next'], right: 2, why: 'The order waits for the next session. By then the price may have moved, up or down.' },
  ],
} satisfies Lesson;
