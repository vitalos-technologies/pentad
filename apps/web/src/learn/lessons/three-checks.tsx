import { F, ON } from '../../help/facts.ts';
import type { Lesson } from '../paths.ts';
import { Scale, Signs, Three } from '../pictures-two.tsx';

export default {
  id: 'three-checks', title: 'Three checks', more: 'verdicts/signals', keep: 'A Buy needs pluses and no minus, and even then nothing is promised.',
  cards: [
    { kind: 'say', title: 'Three questions about a stock', text: 'Is the company in good shape, is the news about it good, and is its price in a rising trend?', picture: { Own: Three } },
    { kind: 'say', title: 'Each answer is a sign', text: 'A plus speaks for buying it, a minus against. An equal sign means neither, or too little to say.', picture: { Own: Signs } },
    { kind: 'say', title: 'A score becomes a sign', text: 'An AI scores the company’s own figures from 0 to 10, and code makes the sign. The trend is arithmetic, without AI.', picture: { Own: Scale } },
    {
      kind: 'say', title: 'In Pentad', text: ON.news ? `A Buy needs at least ${F.pluses} pluses and no minus. Tap a stock or coin to see the reason for each sign.` : 'The news check is not in use at the moment. So a Buy needs a plus from both of the others.',
      picture: { rows: [['F, Fundamentals', 'The company'], ['S, Sentiment', ON.news ? 'The news' : 'Not in use'], ['T, Technicals', 'The trend']] },
    },
    { kind: 'ask', title: 'The company is strong, but its price has been falling for months. Can that be a Buy?', answers: ['Yes: it is cheap now', 'Yes: strong companies come back', 'No: one check says minus'], right: 2, why: 'One minus is enough to say no. What is cheap can get cheaper.' },
    { kind: 'ask', title: 'Every check in use has a plus. What does that tell you?', answers: ['It looks good so far', 'The price goes up next', 'You have to hurry'], right: 0, why: 'The checks look at what was, not at what comes. That is why there are limits as well.' },
  ],
} satisfies Lesson;
