// What official bodies publish in their own feeds (INT-071, INT-084, INT-085): each page in its newest version, when it came out, what it weighs, and whether the rules keep it off the page. In doubt they do. Pure; job.ts reads the feeds.
import registerFile from '../../../../../config/official-sources.json' with { type: 'json' };
import { speaksToAWriter } from '../../agents/clean.ts';
import { CASE, KEPT_OUT, NO_STOCKS, keptOut, type KeptOut, type Stocks } from './held.ts';
import type { NoticeRow } from './store.ts';
import { wordsOf } from './words.ts';

/** A body of config/official-sources.json. */
export interface Body {
  id: string; name: string; ai: string; on: boolean; endpoint: string; feed: string; hosts: string[]; every_hours: number; dated: string; weight: number; words: string[] | null; cases: boolean;
  licence: string; terms: string; terms_read_on: string; credit: string; note: string | null; pages: string[] | null;
}
/** `strict`: most of what it publishes is a case or an order, which can be about one person, so no word for a person and no unknown name stands in a title of it. `page`: its own list of its notices, for people. */
export interface Office extends Body { strict: boolean; page: string }
export const BODIES: readonly Office[] = registerFile.sources;
/** Those that are read: each has a switch of its own in the register. */
export const READ: readonly string[] = BODIES.filter(b => b.on).map(b => b.id);

const HOUR = 3_600_000, MOST_LINES = 4, MOST = 64;
/** From this weight a notice stands on the page. Below the figures of the economy, whatever it is. */
export const LINE_FROM = 40;
/** Something was decided, and is not only announced. */
const DECIDED = /\b(?:approv\w*|clear(?:s|ed|ance)|block\w*|ban(?:s|ned)?|fin(?:e|es|ed)|penalt\w*|tariffs?|dut(?:y|ies)|sanction\w*|prohibit\w*|settle\w*|recall\w*|adopt\w*|charg(?:es|ed)|sue[sd]?|order(?:s|ed)|authori[sz]\w*|revok\w*)\b/i;

/** An office's own household: who joins it, where it meets, what it sends round. It weighs less. */
const OWN_HOUSE = /\b(?:appoints?|appointed|names (?:new|acting)|seeks candidates|hosts?|meetings?|summit|roundtable|newsletter|highlights|accomplishments|memorandum of understanding|q&as?|readout|remarks|webinar|conference|careers|anniversary|declaration|annual results)\b/i;
/** A name for something that is the same whenever it is worked out. */
export const keyOf = (s: string): string => { let h = 0xcbf29ce484222325n; for (const c of new TextEncoder().encode(s)) h = ((h ^ BigInt(c)) * 0x100000001b3n) & 0xffffffffffffffffn; return h.toString(16).padStart(16, '0'); };
const SHORT = /(?:\b(?:Inc|Corp|Ltd|Co|No|Nos|St|Mr|Mrs|Ms|Dr|Jr|Sr|vs?|Art|approx)|\b\p{Lu}|\.\p{L})\.$/u;
function sentencesOf(text: string): string[] {
  const out: string[] = [];
  for (const piece of text.split(/(?<=[.!?])\s+(?=[\p{Lu}\d"\u201c])/u)) { const last = out.at(-1); if (last !== undefined && SHORT.test(last)) out[out.length - 1] = `${last} ${piece}`; else out.push(piece); }
  return out;
}
export const same = (a: string, b: string): boolean => wordsOf(a).join(' ') === wordsOf(b).join(' ');
/** What stands in quotation marks is somebody's own speech, and its first sentence doesn't show whose. So a whole sentence of it is no line, and nothing after a mark that never closes is. */
export const SPEECH = '\u2461';
const unquoted = (t: string): string => t.replace(/["\u201c]([^"\u201c\u201d]*)(?:["\u201d]|$)|\u2018((?:[^\u2018\u2019]|\u2019(?=\p{L}))*)(?:\u2019|$)/gu, (_, a?: string, b?: string) => { const said = a ?? b ?? ''; return wordsOf(said).length > 4 ? `${SPEECH}.` : said; }).replace(/["\u201c\u201d]/g, '');
/** The title and the whole sentences of its first lines, without what stands on every page of that office. A sentence that was cut off is no line. `told`: all of it, the cut one and somebody's own speech too, by which the rules see who is a person. */
export function partsOf({ title, summary }: Pick<NoticeRow, 'title' | 'summary'>): { title: string; lines: string[]; told: string[] } {
  const t = unquoted(title).trim();
  let s = unquoted(summary ?? '').replace(/\s*The post .{0,300} appeared first on .{0,80}$/, '').replace(/^European Commission (?:Press release|Statement) Brussels, \d{1,2} \w{3,9} \d{4}\s*/i, '');
  if (s.startsWith(t) && !/^[\p{L}\p{N}]/u.test(s.slice(t.length))) s = s.slice(t.length).replace(/^\W*\d{1,2} [A-Z][a-z]+ \d{4}\s*/, '');
  s = s.replace(/^(?:[\p{Lu}\d.,:;'\u2019&/-]+\s+){4,}(?=\p{Lu}\p{Ll}|\d)/u, '').trim(); // a head in capitals
  const told = sentencesOf(s).filter(x => x !== '' && !same(x, t));
  return { title: t, told, lines: told.filter(x => /[.!?]$/.test(x) && !x.includes(SPEECH) && wordsOf(x).length >= 5).slice(0, MOST_LINES) };
}

/** Some offices publish in Spanish and other languages too. A short title may have none of the small words of either. */
const count = (text: string, small: RegExp): number => (text.toLowerCase().match(small) ?? []).length;
function isEnglish(text: string): boolean {
  const ours = count(text, /\b(?:the|of|and|for|to|in|on|with|by|from)\b/g);
  return ours * 12 >= wordsOf(text).length || count(text, /(?<!\p{L})(?:de|del|la|las|el|los|por|para|con|una?|der|die|das|und|le|les|des|du|et|il|che)(?!\p{L})/gu) <= ours;
}
const fits = (text: string, words: readonly string[] | null): boolean => words === null || words.some(w => new RegExp(`\\b${w.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace('*', '\\w*')}(?![\\w])`, 'i').test(text));

/** The newest version of every page, as it was known by then. */
export const newestPages = (rows: readonly NoticeRow[], asOf: string): NoticeRow[] => { const by = new Map<string, NoticeRow>(); for (const r of rows) if (r.fetchedAt <= asOf && (by.get(`${r.source} ${r.url}`)?.fetchedAt ?? '') < r.fetchedAt) by.set(`${r.source} ${r.url}`, r); return [...by.values()]; };
/** When it came out. Without a time of its own it counts from when it was first seen, but for what was there already at the first look. */
export function outSince(r: NoticeRow, rows: readonly NoticeRow[]): string | null {
  if (r.at !== null) return r.at;
  const first = rows.filter(x => x.source === r.source && x.url === r.url).map(x => x.fetchedAt).sort()[0]!;
  return rows.some(x => x.source === r.source && Date.parse(first) - Date.parse(x.fetchedAt) > HOUR) ? first : null;
}

/** What a page is known by, however often it is changed. */
export const subjectOf = (r: Pick<NoticeRow, 'source' | 'url'>): string => keyOf(`${r.source} ${r.url}`);

/** An office marks a page that it has taken back: then there is no line for it, whatever it was about. */
const WITHDRAWN = /^\W*(?:withdrawn|retracted|cancelled|removed)\b(?=\W*[\]:\u2013-]|$)/iu, TAKEN_BACK = /^(?:this|the) (?:\w+ ){1,3}(?:was|has been|is) (?:withdrawn|retracted|cancelled|removed)\b/i;
/** The newest version of every page that came out within that time, whatever it is about. */
function recent(rows: readonly NoticeRow[], asOf: string, allowed: readonly string[], within: number): { row: NoticeRow; body: Office; out: string }[] {
  return newestPages(rows, asOf).flatMap(row => {
    const body = BODIES.find(b => b.id === row.source), out = outSince(row, rows);
    return !body || !allowed.includes(body.id) || out === null || out > asOf || Date.parse(asOf) - Date.parse(out) > within || Date.parse(asOf) - Date.parse(row.fetchedAt) > within ? [] : [{ row, body, out }];
  });
}
/** How many there were. */
export const countOf = (...a: Parameters<typeof recent>): number => recent(...a).length;

export interface Seen { row: NoticeRow; body: Office; out: string; title: string; lines: string[]; names: string[]; weight: number }
/** The newest version of every page that an office has on our subjects, the weightiest first, each with what code says of it. `stocks`: those of Pentad's list. */
export function judged(rows: readonly NoticeRow[], asOf: string, allowed: readonly string[], within: number, stocks: Stocks = NO_STOCKS): (Seen & { kept: KeptOut | null })[] {
  return recent(rows, asOf, allowed, within).flatMap(({ row, body, out }) => {
    const { title, lines, told } = partsOf(row), all = [title, ...lines].join(' ');
    if (WITHDRAWN.test(title) || TAKEN_BACK.test(told[0] ?? '') || (body.pages && !body.pages.some(p => new URL(row.url).pathname.includes(p))) || !isEnglish(all)) return [];
    // Whom an accusation is about, its title says: a stock that only its text names may be the one that was wronged.
    const names = [...new Set([...stocks.in(title, told), ...(body.cases || CASE.test(all) ? [] : lines.flatMap(l => stocks.in(l, [l])))])];
    // What is about a stock of the list is on the subject, whatever else it is about.
    if (names.length === 0 && !fits(all, body.words)) return [];
    return [{ row, body, out, title, lines, names, weight: Math.min(MOST, body.weight + (names.length ? 20 : 0) + (DECIDED.test(all) ? 10 : 0) - (names.length === 0 && OWN_HOUSE.test(title) ? 15 : 0)), kept: speaksToAWriter(`${row.title}. ${row.summary ?? ''}`) ? KEPT_OUT[0] : keptOut(title, told, stocks, body.strict) }];
  }).sort((a, b) => b.weight - a.weight || (a.out < b.out ? 1 : a.out > b.out ? -1 : a.row.id < b.row.id ? -1 : 1));
}
