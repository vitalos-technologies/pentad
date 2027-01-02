// What news outlets report (INT-082, ADR-042, docs/37-newsroom.md section 4). Of their own public feeds the newsroom gets the headline and the feed's short summary, never the article. What one outlet says is
// never written up: it takes two that are independent of each other, or one and an official notice. Whether two are independent is code's to say, and in doubt they are one. Pure.
import registerFile from '../../../../../config/newsroom-sources.json' with { type: 'json' };
import { speaksToAWriter } from '../../agents/clean.ts';
import { london } from '../../run/schedule.ts';
import type { Register } from '../analyst/sheet.ts';
import type { Candidate } from './economy.ts';
import { newsSheet, type Draft } from './facts.ts';
import { BODIES, draftsOf, sourceOf, takesBack, usable, type Body } from './notices.ts';
import { NO_STOCKS, type Stocks } from '../official/held.ts';
import { IN_A_ROW, SMALL, hasName, heldIn, longestCopy, stem } from './told.ts';
import { inWords, namesIn, wordsOf } from '../official/words.ts';
import { keyOf, newestPages, partsOf } from '../official/notices.ts';
import type { NoticeRow } from '../official/store.ts';

export const AGENCIES: readonly string[] = registerFile.agencies;
const HOUR = 3_600_000, FRESH = 24 * HOUR, MOST_SOURCES = 3;
/** A summary shorter than this can't show whether it was copied. */
const ENOUGH_WORDS = 8;

const textOf = (s: Pick<NoticeRow, 'title' | 'summary'>): string => `${s.title}. ${s.summary ?? ''}`;
const sentences = (text: string): string[] => text.split(/[.!?:;]+(?=\s|$)/).map(s => wordsOf(s).join(' ')).filter(s => s.split(' ').length >= 3);
const runs = (words: readonly string[], n: number): string[] => words.slice(n - 1).map((_, k) => words.slice(k, k + n).join(' '));
const shared = (a: readonly string[], b: readonly string[], n: number): number => { const its = new Set(runs(b, n)); return runs(a, n).filter(r => its.has(r)).length; };

export type OneSource = 'one outlet' | 'one owner' | 'an agency' | 'one names the other' | 'the same sentence' | 'eight words in a row' | 'much the same words' | 'too little to tell';
/** Why two reports are one source, or null when nothing speaks against two. In doubt they are one. */
export function oneSource(a: NoticeRow, b: NoticeRow, bodies: readonly Body[] = BODIES, agencies: readonly string[] = AGENCIES): OneSource | null {
  const [x, y] = [a, b].map(s => bodies.find(o => o.id === s.source));
  if (!x || !y || a.at === null || b.at === null || x.owner === null || y.owner === null) return 'too little to tell';
  if (x.id === y.id) return 'one outlet';
  if (x.owner === y.owner) return 'one owner';
  const [ta, tb] = [textOf(a), textOf(b)], [wa, wb] = [wordsOf(ta), wordsOf(tb)];
  if ([ta, tb, x.name, y.name].some(t => agencies.some(n => hasName(t, n)))) return 'an agency';
  if (bodies.some(o => o.class === 'outlet' && ((o.id !== x.id && hasName(ta, o.name)) || (o.id !== y.id && hasName(tb, o.name))))) return 'one names the other';
  const its = new Set(sentences(tb));
  if (sentences(ta).some(s => its.has(s))) return 'the same sentence';
  if (shared(wa, wb, IN_A_ROW.outlet + 1) || longestCopy(ta, tb) > IN_A_ROW.outlet) return 'eight words in a row';
  if ([a, b].some(s => wordsOf(s.summary ?? '').length < ENOUGH_WORDS)) return 'too little to tell';
  return shared(wa, wb, 4) * 3 >= Math.min(wa.length, wb.length) - 3 ? 'much the same words' : null; // a third of the shorter one, four words at a time
}

/** What a text is about: its words without the small ones. */
const about = (text: string): Set<string> => new Set(wordsOf(text).filter(w => !SMALL.has(w) && !/^\d/.test(w)).map(stem));
const named = (text: string): Set<string> => new Set(namesIn(text).filter(n => n.at > 0).flatMap(n => wordsOf(n.name)).map(stem));
const WEEK = /^(?:(?:mon|tues|wednes|thurs|fri|satur|sun)day|january|february|march|april|may|june|july|august|september|october|november|december)$/;
/** Two texts tell the same event when they share a name and three words more. Only a guess at what belongs together: what an article may say is checked word by word. */
export function sameEvent(a: string, b: string): boolean {
  const [x, y] = [about(a), about(b)], both = [...x].filter(w => y.has(w) && !WEEK.test(w)), names = new Set([...named(a), ...named(b)]);
  return both.length >= 4 && both.some(w => names.has(w));
}

/** The reports that may become an article: those of the last day that two independent outlets have, or one and an official notice. `allowed` says which outlets may be read at all. */
export function pressCandidates(rows: readonly NoticeRow[], asOf: string, register: Register, allowed: readonly string[], stocks: Stocks = NO_STOCKS, bodies: readonly Body[] = BODIES, agencies: readonly string[] = AGENCIES): Candidate[] {
  const now = Date.parse(asOf), bodyOf = (s: NoticeRow): Body => bodies.find(b => b.id === s.source)!, outlets = new Set(bodies.filter(b => b.class === 'outlet' && b.ai === 'yes' && allowed.includes(b.id)).map(b => b.id));
  const own = newestPages(rows, asOf).filter(s => outlets.has(s.source) && s.at !== null && Date.parse(s.at) <= now && now - Date.parse(s.at) <= FRESH && !speaksToAWriter(textOf(s)) && !takesBack(s)).sort((a, b) => (a.at! < b.at! ? -1 : a.at! > b.at! ? 1 : a.url < b.url ? -1 : 1));
  const official = usable(rows, asOf, allowed, 2 * FRESH, stocks), left = new Set(own), out: Candidate[] = [];
  for (const first of own) {
    if (!left.has(first)) continue;
    const event = [first];
    for (const s of event) for (const o of left) if (!event.includes(o) && sameEvent(textOf(s), textOf(o))) event.push(o); // grows while it is walked
    for (const s of event) left.delete(s);
    if (event.some(s => heldIn(textOf(s), false) !== null)) continue;
    // Once an agency's report of it is about, any of the others may rest on it, named or not.
    const isAgency = event.some(s => agencies.some(n => hasName(textOf(s), n) || hasName(bodyOf(s).name, n))), its = official.filter(r => event.some(s => sameEvent(textOf(s), textOf(r.row)))).slice(0, 1), by: NoticeRow[] = [];
    if (!isAgency) for (const s of event) if (by.length < MOST_SOURCES && by.every(o => oneSource(o, s, bodies, agencies) === null)) by.push(s);
    const told = by.length >= 2 ? by : its.length ? event.slice(0, 1) : [];
    if (!told.length) continue;
    const drafts = told.flatMap((s): Draft[] => {
      const b = bodyOf(s), day = london(Date.parse(s.at!)).date, { title, lines } = partsOf(s);
      return [title, ...lines].map((text, k): Draft => ({ says: k === 0 ? `${b.name} reported this on ${inWords(day)}, by its headline: ${text.replace(/[.\s]+$/, '')}.` : `${b.name} also reported: ${text}`, source: b.id, url: s.url, entries: [], moves: [], rests: [s.id], told: { by: b.called, text, day, outlet: true } }));
    });
    const subject = keyOf(told.map(s => s.url).sort().join(' ')), day = london(now).date, sheet = newsSheet({ id: `press-${subject}-${day}`, kind: 'press', subject, about: 'what news outlets report about one event', as_of: asOf, lead: told.map(s => s.id) }, [...drafts, ...its.flatMap(s => draftsOf(s).map((d): Draft => { const { says, source, url, entries, moves, rests, told: its } = d; return { says, source, url, entries, moves, rests, ...(its && { told: its }) }; }))], register, allowed), factsOf = (url: string): string[] => sheet.facts.filter(f => f.url === url).map(f => f.id), found = told.map(s => stocks.in(s.title, partsOf(s).told));
    out.push({ kind: 'press', subject, day, significance: 40 + 5 * (told.length + its.length), sheet, graphics: [], names: found[0]!.filter(n => found.every(f => f.includes(n))),
      sources: [...told.map(s => ({ name: bodyOf(s).name, what: partsOf(s).title, url: s.url, at: s.at!, of: s.source, facts: factsOf(s.url) })), ...its.map(s => sourceOf(s, factsOf(s.row.url)))] });
  }
  return out;
}
