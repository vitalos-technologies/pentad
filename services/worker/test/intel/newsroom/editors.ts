// The newsroom's models, played: a writer that hands in the article it is given, and editors that answer for everything they are asked. Who is asked shows in the prompt.
import type { Article } from '../../../src/intel/newsroom/answer.ts';
import { STANDARDS } from '../../../src/intel/newsroom/answer.ts';
import { numbered } from '../../../src/intel/newsroom/check.ts';
import { readSheet } from '../../../src/agents/fake-model.ts';
import type { ModelRequest } from '../../../src/agents/model.ts';
import { AHEAD, INFLATION, INFLATION_LATER, MORNING, WEEK } from './articles.ts';

export type Who = 'writer' | 'fact editor' | 'standards editor' | 'chief editor';
export interface Seen { kind?: string; about?: string; facts?: { id: string; says: string }[]; draft?: Article; problems?: { where: string; why: string; word?: string }[]; sentences?: { n: number; text: string }[]; ready?: { id: string; title: string }[]; out?: string[] }
export const whoIs = (r: ModelRequest): Who => (r.system.includes('fact editor of') ? 'fact editor' : r.system.includes('standards editor of') ? 'standards editor' : r.system.includes('chief editor of') ? 'chief editor' : 'writer');
const ALL = [INFLATION, INFLATION_LATER, MORNING, AHEAD, WEEK];
/** Finds for each sentence of a known article the lines its writer named. */
export const allHold = (s: Seen, of: readonly Article[] = ALL): object => ({ sentences: s.sentences!.map(({ n, text }) => ({ n, verdict: 'holds', facts: of.flatMap(numbered).find(x => x.text === text)?.facts.slice(0, 1) ?? ['F1'] })) });
export const allWell = (): object => ({ questions: STANDARDS.map(question => ({ question, verdict: 'holds', n: 0 })) });
export const inOrder = (s: Seen): object => ({ publish: s.ready!.map(r => r.id), drop: [] });
const BY_KIND: Record<string, Article> = { economy: INFLATION, briefing: MORNING, ahead: AHEAD, week: WEEK };
/** What good people say. `over`: somebody who says something else; undefined is no other answer. */
export const answerOf = (r: ModelRequest, over: (who: Who, s: Seen, k: number) => unknown = () => undefined, k = 0): unknown => {
  const who = whoIs(r), s = readSheet(r.user) as Seen, other = over(who, s, k);
  if (other instanceof Error) throw other;
  return other !== undefined ? other : who === 'writer' ? (s.kind === 'economy' && s.facts!.some(f => f.says.includes('Tuesday 13 January')) ? INFLATION_LATER : BY_KIND[s.kind!]) : who === 'fact editor' ? allHold(s) : who === 'standards editor' ? allWell() : inOrder(s);
};
