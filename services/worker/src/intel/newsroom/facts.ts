// The newsroom's fact sheet (INT-070, docs/37-newsroom.md): numbered lines that code wrote from stored rows, and beside each line what it says in a form the
// checker can hold an article against. The writer gets the lines and nothing else. Whether a source may be used at all is the register's and the
// config's to say (INT-010, INT-071). Pure.
import { aiOf, type Register } from '../analyst/sheet.ts';
import type { Measure } from '../official/figures.ts';
import type { Told } from './told.ts';

export const KINDS = ['economy', 'ahead', 'briefing', 'week', 'notice', 'press'] as const;
export type Kind = (typeof KINDS)[number];

/** What a figure or a day is of. */
export type Of = Measure | 'y3m' | 'y2' | 'y10' | 'y30' | 'gap' | 'fed' | 'spending' | 'trade' | 'count';
export type Ago = 'day' | 'week' | 'month' | 'quarter' | 'year';
export type Way = 'up' | 'down' | 'same';
/** `now`: the newest. `before`: an earlier one, `ago` says how long. `by`: what lies between the two. `due`: a day ahead. `from` and `to`: the ends of a range. */
export type Role = 'now' | 'before' | 'by' | 'high' | 'low' | 'count' | 'due' | 'from' | 'to';
/** One figure or day of a line. `value` has no sign: `below` says that it is under zero. `when`: "2026-12", "2026-Q3" or "2026-12-29". */
export interface Entry { of: Of; role: Role; value: string | null; unit: string; below?: true; when: string | null; ago?: Ago; /** What is counted. */ noun?: string; clock?: string }
export interface Move { of: Of; way: Way; ago: Ago }
export interface Fact {
  id: string; says: string; source: string; url: string;
  entries: Entry[]; moves: Move[];
  /** It is still to come, or only expected: it has to be told so. */
  open?: true;
  /** An article without it would mislead: the other side, or what it is all about. */
  must?: true;
  /** "3 months in a row". */
  run?: number;
  /** The highest or lowest since a month, and not only of those on the line. */
  peak?: { way: 'high' | 'low'; since: string };
  /** The line explains something: the measure it is about, if it is about one, and the line without its first words. */
  means?: { of: Of | null; rest: string };
  /** The line holds somebody's own words (told.ts), and no figure of ours. */
  told?: Told;
  /** The stored rows behind it: when one of them is corrected, so is the article (INT-076). */
  rests: string[];
}
/** `lead`: the rows the article is about. When one of them is corrected the article is withdrawn. */
export interface NewsSheet { id: string; kind: Kind; subject: string; about: string; as_of: string; facts: Fact[]; lead: string[] }
export type Draft = Omit<Fact, 'id'>;

/** Numbers the lines and holds each against the two lists. A line of a source that may not be used is an error in our own code, so nothing is written at all. */
export function newsSheet(of: Omit<NewsSheet, 'facts'>, drafts: readonly Draft[], register: Register, allowed: readonly string[]): NewsSheet {
  for (const d of drafts) if (!mayUse(d.source, register, allowed)) throw new Error(`the newsroom may not use ${d.source}`);
  return { ...of, facts: drafts.map((d, k) => ({ id: `F${k + 1}`, ...d })) };
}
/** Only what the register lets a model read in its own words, and only what the newsroom was given (config/intelligence.json). */
export const mayUse = (source: string, register: Register, allowed: readonly string[]): boolean => allowed.includes(source) && aiOf(register, source) === 'yes';

/** What the model sees. */
export const shown = (s: NewsSheet): { kind: Kind; about: string; facts: { id: string; says: string; must?: true }[] } => ({ kind: s.kind, about: s.about, facts: s.facts.map(f => ({ id: f.id, says: f.says, ...(f.must && { must: true as const }) })) });
