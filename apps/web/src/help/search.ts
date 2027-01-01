// The search of the help. It runs on the phone: nothing that is typed is sent.
import { ORDER, type Article, type Topic } from './articles.ts';
import { WORDS, type Word } from './words.ts';

export interface Found { articles: readonly (readonly [topic: Topic, article: Article])[]; words: readonly Word[] }
const plain = (text: string): string => text.toLowerCase().replace(/[\u2019']/g, '').normalize('NFD').replace(/\p{M}/gu, '');
const split = (text: string): string[] => plain(text).split(/[^\p{L}\p{N}%]+/u).filter(Boolean);
/** Words of a question that say nothing about what is looked for. */
const EMPTY = new Set('a an and are be can cant could did didnt do does doesnt dont for from get have how i if in into is isnt it its me my no not of on or should that the this to want was what when where which who why will with you your'.split(' '));
/** "orders" finds "order", and the other way round. */
const stem = (word: string): string => (word.length > 4 ? word.replace(/(?:ies|es|s|ing|ed)$/, '') : word);

const LOOK = ORDER.map(([topic, a]) => ({ at: [topic, a] as const, parts: [[split(a.title), 8], [split(a.words ?? ''), 5], [split(a.sum), 3], [split(a.text), 1]] as const }));
const value = (parts: (typeof LOOK)[number]['parts'], asked: readonly string[], every: boolean): number => {
  const each = asked.map(q => Math.max(0, ...parts.map(([words, worth]) => (words.some(w => w.startsWith(q)) ? worth : 0))));
  return every && each.includes(0) ? 0 : each.reduce((a, b) => a + b, 0);
};

export function search(typed: string): Found {
  const all = split(typed), some = all.filter(w => !EMPTY.has(w)), asked = (some.length ? some : all).map(stem);
  if (!asked.length) return { articles: [], words: [] };
  const find = (every: boolean): Found['articles'] => LOOK.map(l => ({ at: l.at, v: value(l.parts, asked, every) })).filter(x => x.v > 0).sort((a, b) => b.v - a.v).slice(0, 8).map(x => x.at);
  const whole = find(true), called = (w: Word): string[] => split(`${w.word} ${w.also ?? ''}`);
  return { articles: whole.length ? whole : find(false), words: WORDS.filter(w => asked.every(q => called(w).some(x => x.startsWith(q)))).slice(0, 3) };
}
