import { F } from '../../help/facts.ts';
import type { Lesson } from '../paths.ts';
import { Pieces, TwoEnds } from '../pictures-one.tsx';

export default {
  id: 'a-share', title: 'What a share is', more: 'start/what-pentad-does', keep: 'A share is a piece of a company, and its price moves both ways.',
  cards: [
    { kind: 'say', title: 'A piece of a company', text: 'Think of a company cut into 100 equal pieces. Each piece is a share, and you can buy just one.', picture: { Own: Pieces } },
    {
      kind: 'say', title: 'A little of it is yours', text: 'With one share, a hundredth of NOVA belongs to you. Big companies are cut finer, often into billions of shares.',
      picture: { rows: [['All of NOVA', '100 shares'], ['You have', '1 share'], ['Your part', '1%'], ['The rest', 'Other owners']] },
    },
    { kind: 'say', title: 'You can sell it again', text: 'You pay $100 for your share. Later somebody may give you $120 for it, or only $80.', picture: { Own: TwoEnds } },
    {
      kind: 'say', title: 'In Pentad', text: `Pentad follows the shares of ${F.us + F.global} companies for you. It may propose one, but nothing is bought until you say yes.`,
      picture: { rows: [['US companies', String(F.us)], ['From other countries', String(F.global)], ['Who decides', 'You']] },
    },
    { kind: 'ask', title: 'What do you own when you hold a share?', answers: ['A loan to the company', 'A small piece of the company', 'A right to your money back'], right: 1, why: 'You are one of the owners. It isn’t a loan, so nobody has to pay your money back.' },
    { kind: 'ask', title: 'You paid $100 for a share. What is the most you can lose?', answers: ['All of the $100', 'About half of it', 'Nothing, if you wait long enough'], right: 0, why: 'If a company goes bankrupt, its shares can end up worth nothing. Waiting doesn’t bring every price back.' },
  ],
} satisfies Lesson;
