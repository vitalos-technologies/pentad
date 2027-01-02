// The invented economy's four sheets, and the seven articles that are honest about them.
import banned from '../../../../../scripts/banned_words.yaml?raw';
import sources from '../../../../../config/intel-sources.json';
import type { Register } from '../../../src/intel/analyst/sheet.ts';
import type { Article } from '../../../src/intel/newsroom/answer.ts';
import { bannedFrom } from '../../../src/intel/newsroom/text.ts';
import { economyCandidates, type Candidate } from '../../../src/intel/newsroom/economy.ts';
import * as articles from './articles.ts';
import { AT, economyUntil } from './invented.ts';

export const register = sources as unknown as Register, ALLOWED = ['fed', 'treasury', 'bls', 'bea'], BANNED = bannedFrom(banned);
/** The last day whose yields are there. */
const UNTIL = { economy: '2032-01-13', briefing: '2032-01-13', ahead: '2032-01-26', week: '2032-01-16' } as const;
export const candidate = (kind: keyof typeof AT, rows = economyUntil(UNTIL[kind])): Candidate => economyCandidates(rows, AT[kind], register, ALLOWED).find(c => c.kind === kind)!;
const { INFLATION, INFLATION_2, MORNING, AHEAD, AHEAD_2, WEEK, WEEK_2 } = articles;
export const HONEST: [name: string, kind: keyof typeof AT, Article][] = [['inflation', 'economy', INFLATION], ['inflation, put another way', 'economy', INFLATION_2], ['the morning', 'briefing', MORNING], ['the day before', 'ahead', AHEAD], ['the day before, put another way', 'ahead', AHEAD_2], ['the week', 'week', WEEK], ['the week, put another way', 'week', WEEK_2]];
