import { F } from '../../help/facts.ts';
import type { Lesson } from '../paths.ts';
import { Fewer } from '../pictures-two.tsx';

export default {
  id: 'the-manager', title: 'From checks to a proposal', more: 'verdicts/from-signs-to-a-call', keep: 'Pentad proposes. Without your yes nothing is bought.',
  cards: [
    { kind: 'say', title: 'From many to a few', text: `Pentad checks ${F.names} stocks and coins. A Buy needs enough pluses and no minus, so on some evenings there is none.`, picture: { Own: Fewer } },
    {
      kind: 'say', title: 'The manager weighs', text: 'The portfolio manager, an AI, looks at the best of them and at what you hold. It picks one of three words, and a reason.',
      picture: { rows: [['Buy', 'Open a position'], ['Hold', 'Do nothing'], ['Sell', 'Close all of it']] },
    },
    {
      kind: 'say', title: 'An idea, not an order', text: 'What comes out is a proposal: a stock or coin, a size, a price and the reasons. It waits for you.',
      picture: { rows: [['Buy', 'NOVA'], ['Position', `${F.size} of your account`], ['Limit price', '$100.00'], ['Stop-loss', `${F.stop} below`]] },
    },
    {
      kind: 'say', title: 'In Pentad', text: `A proposal stays open until the next evening run is due, at ${F.runTime} UK. After that its facts are too old.`,
      picture: { rows: [['You approve and confirm', 'An order'], ['You skip', 'It ends'], ['You do nothing', 'It ends']] },
    },
    { kind: 'ask', title: 'You see a proposal and don’t answer. What happens?', answers: ['It is bought for you', 'It ends, and nothing is bought', 'It waits until you answer'], right: 1, why: 'Doing nothing is a no. If the idea is still good, the next evening can propose it again.' },
    { kind: 'ask', title: 'The evening run was complete, and there is no proposal. What does that usually mean?', answers: ['Nothing was good enough', 'Something is broken', 'You missed it'], right: 0, why: 'No trade is a result too. The Daily run says so, and why.' },
  ],
} satisfies Lesson;
