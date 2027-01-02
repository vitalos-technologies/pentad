import { F } from '../../help/facts.ts';
import type { Lesson } from '../paths.ts';
import { TallBar, UnderTheLine } from '../pictures-one.tsx';

export default {
  id: 'volume', title: 'Volume', more: 'set-up/the-list-of-names', keep: 'Volume says how much was traded, not where the price goes next.',
  cards: [
    { kind: 'say', title: 'How much was traded', text: 'Volume is the number of shares that changed hands in a day. It stands as bars under the price.', picture: { Own: UnderTheLine } },
    { kind: 'say', title: 'A bar that stands out', text: 'A bar far above the others marks an unusual day. Often there was news, and it can be good or bad.', picture: { Own: TallBar } },
    {
      kind: 'say', title: 'Where little is traded', text: 'You want to sell 500 shares, and few buyers wait near $100. The last of your shares then go for much less.',
      picture: { rows: [['Buyers at $100', 'for 20 shares'], ['Buyers at $98', 'for 80 shares'], ['Buyers at $95', 'for 400 shares']] },
    },
    {
      kind: 'say', title: 'In Pentad', text: 'Pentad’s list is made of stocks and coins that are traded a lot. The bars are for your eye: none of its checks reads them.',
      picture: { rows: [['On the list', String(F.names)], ['Chosen by', 'Dollars traded'], ['Where the bars are', 'Advanced chart']] },
    },
    { kind: 'ask', title: 'Today’s bar is twice as tall as yesterday’s. What do you know?', answers: ['More people bought than sold', 'The price went up a lot', 'Twice as many shares changed hands'], right: 2, why: 'Every share that is sold is also bought. The bar counts them, and says nothing about the direction.' },
    { kind: 'ask', title: 'Hardly anybody trades a share. What can happen when you sell it?', answers: ['You wait, or take less', 'The exchange buys it from you', 'You get the last price shown'], right: 0, why: 'You need a buyer. The next one may offer far less than the last price you saw.' },
  ],
} satisfies Lesson;
