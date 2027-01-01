import { F } from '../../help/facts.ts';
import type { Lesson } from '../paths.ts';
import { Gate } from '../pictures-two.tsx';

const LOSS = parseFloat(F.dayLoss);
export default {
  id: 'the-limits', title: 'The limits', more: 'trades/the-five-checks', keep: 'The limits are code, and they have the last word.',
  cards: [
    { kind: 'say', title: 'Code has the last word', text: 'Every idea has to pass fixed limits. They are code, not AI: no agent can change one, skip one or argue with it.', picture: { Own: Gate } },
    {
      kind: 'say', title: 'How much, how often', text: 'The limits keep a single mistake small, and allow only a few new trades in one day.',
      picture: { rows: [['One stock, after a purchase', `${F.maxPosition} at most`], ['New trades in a day', `${F.tradesADay} at most`], ['Stop-loss', 'On every purchase']] },
    },
    {
      kind: 'say', title: 'A bad day ends early', text: `Once your account has lost ${F.dayLoss} in a day, nothing more is bought. You can still sell what you hold.`,
      picture: { lines: [[0, -0.12, -0.06, -0.3, -0.24, -0.5, -0.62, -0.55, -0.8, -1].map(v => 100 + v * LOSS)], levels: [{ at: 100, label: 'The close before' }, { at: 100 - LOSS, label: `Daily limit −${F.dayLoss}`, tone: 'stop' }], dot: 'No more buying', says: `The value of an account falls during a day until it has lost ${F.dayLoss}. From there nothing more is bought.` },
    },
    {
      kind: 'say', title: 'In Pentad', text: 'The same limits are checked three times, each time on fresh prices. If one fails, nothing is sent.',
      picture: { rows: [['The idea is made', 'Checked'], ['You approve', 'Checked again'], ['You confirm', 'Checked again']] },
    },
    { kind: 'ask', title: 'A purchase would take one stock over its limit. The AI has good reasons. What happens?', answers: ['It gets an exception', 'It is blocked', 'You decide this once'], right: 1, why: 'A limit that bends is none. You can’t let it through either, and that protects you too.' },
    { kind: 'ask', title: 'What can limits do for you?', answers: ['Rule out every loss', 'Find better stocks', 'Keep a mistake small'], right: 2, why: 'They don’t know what a price does next. They only cap what one bad idea can cost.' },
  ],
} satisfies Lesson;
