import { F } from '../../help/facts.ts';
import type { Lesson } from '../paths.ts';
import { OneCrash, SameKind } from '../pictures-two.tsx';

export default {
  id: 'spread', title: 'Spreading it', more: 'money/where-your-money-is', keep: 'Spreading softens one bad name, not a bad market.',
  cards: [
    { kind: 'say', title: 'One accident, ten names', text: 'One company can crash for reasons of its own, such as a product that fails. With ten different ones you feel a tenth of it.', picture: { Own: OneCrash } },
    { kind: 'say', title: 'Ten of a kind', text: 'Ten makers of computer chips are not ten different things. What hurts one often hurts them all.', picture: { Own: SameKind } },
    {
      kind: 'say', title: 'What it can’t do', text: 'When the whole market falls, nearly everything falls with it. Then spreading helps little.',
      picture: { lines: [[100, 98.9, 99.3, 98.2, 98.8, 95, 91, 92.5, 87, 84, 85.5, 80]], levels: [{ at: 100, label: 'The market before' }], dot: '20% lower', says: 'A whole market falls by 20%.' },
    },
    {
      kind: 'say', title: 'In Pentad', text: 'There is a limit for one name, but none for a sector, such as banks. Look at Allocation now and then: it shows both.',
      picture: { rows: [['One name, after a purchase', `${F.maxPosition} at most`], ['One sector', 'No limit'], ['Where you see it', 'Allocation']] },
    },
    { kind: 'ask', title: 'Which of these is spread best?', answers: ['Ten banks', 'Four names from four sectors', 'One name, bought on ten days'], right: 1, why: 'Ten banks can fall on the same news. Names from different fields have less in common.' },
    { kind: 'ask', title: 'You hold 30 names from many sectors. The whole market falls 20%. And you?', answers: ['Nothing happens to you', 'You gain on half of them', 'Most likely you fall too'], right: 2, why: 'Spreading helps against one bad name. It helps little when nearly all of them fall.' },
  ],
} satisfies Lesson;
