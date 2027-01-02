// The newsroom's checker (INT-072, docs/37-newsroom.md section 3): the heart of it. Pure: an article and its fact sheet in, a list of what does not hold out. Every sentence names
// the facts it rests on, and each of its figures, times, ways and names has to be one of theirs, of the same thing, at the same time and told as what it is. Every other word has
// to be a plain one. So a cause, an opinion or a sum of the writer's own has no way through: there is no word for it. Nothing is mended here.
import { speaksToAWriter } from '../../agents/clean.ts';
import type { Article, Sentence } from './answer.ts';
import { type Ago, type Entry, type Fact, type Kind, type NewsSheet, type Of, type Way } from './facts.ts';
import { leftOut } from './must.ts';
import { pieces, scan, type Num, type Of1, type Token, type When } from './scan.ts';
import { hasName, heldIn, readTold, stem, SMALL } from './told.ts';
import { BESIDE_A_FIGURE, DONE, EXPLAINING, FUTURE, NOT, OFFICE, OFFICIAL, PLAIN, PRESENT, REASONS, hasForm, oneForm } from './words.ts';
import { readable, type Banned } from './text.ts';
import { weekdayOf, wordsOf } from '../official/words.ts';

export const WHYS = [
  'no facts named', 'a fact that is not on the sheet', 'too many facts named', 'letters that are not plain', 'a banned word', 'words to a reader', 'a figure that its facts do not have', 'a figure of something else', 'a figure of another time', 'a figure told as what it is not', 'a figure told loosely',
  'a time that its facts do not have', 'a change that its facts do not have', 'the other way round', 'a record that its facts do not have', 'a run that its facts do not have', 'a comparison of our own', 'told as done and still to come', 'told as still to come', 'a name that its facts do not have', 'a word that its facts do not have',
  'a cause', 'advice', 'an opinion', 'a forecast', 'a price', 'a day that moves', 'what is missing', 'a not that its facts do not have', 'a quotation', 'the headline is too long', 'the headline is not plain', 'the standfirst is too long', 'the standfirst adds nothing', 'too short', 'too long', 'a sentence that is too long', 'a sentence that tells nothing of its facts', 'an explanation that does not keep to its line', 'said twice', 'left out',
  'two kinds of lines in one sentence', 'a not that was left out', 'surer than its source', 'not told as theirs', 'the words of the source', 'only one outlet has it', 'a held topic', 'nobody is named for it', 'words of two lines in one claim', 'a time that was left out', 'what belongs to it was left out', 'one direction only',
  'the answer cannot be read', 'an editor says no', 'an editor did not answer for all of it', 'the fact editor finds it on other lines',
] as const;
export type Why = (typeof WHYS)[number];
/** `where`: "title", "standfirst" or the number of the sentence in the text, from 1. `word`: what it is about; it goes to the writer and is never shown or logged. */
export interface Problem { where: string; why: Why; word?: string }

export const STANDFIRST_WORDS = 30, MOST_FACTS = 4, SENTENCE_WORDS = 45;
/** What somebody else said is told short: there is no more of it than a title and a few lines. */
export const sizeOf = (kind: Kind): { title: number; words: readonly [number, number] } => (kind === 'notice' || kind === 'press' ? { title: 90, words: [30, 160] } : { title: 70, words: [120, 350] });
const CODE = /[<>{}[\]`|\\*_#=~^@]|https?:|\bwww\.|[a-z0-9-]{2,}\.(?:com|net|org|gov|io)\b|&\w+;/i;
const AGOS: readonly Ago[] = ['day', 'week', 'month', 'quarter', 'year'];
const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const isBanned = (text: string, { banned }: Banned): boolean => banned.some(b => new RegExp(`(?<![a-z])${b.split(/[ -]/).map(escape).join('[\\s,.;:-]*')}(?![a-z])`, 'i').test(text));
const WORD = /[A-Za-z\u00c0-\u017f][A-Za-z\u00c0-\u017f'-]*/g, wordsIn = (text: string): string[] => text.match(WORD) ?? [];
export const countWords = (text: string): number => text.split(/\s+/).filter(w => /\w/.test(w)).length;
const key = (e: Entry): string => `${e.of}|${e.role}|${e.when ?? ''}|${e.value ?? ''}|${e.ago ?? ''}`;

/** Whether a time in a sentence is the time of this entry. A day is never told as its month, but for one that is still to come. */
function isTime(w: When, e: Entry): boolean {
  if (e.when === null) return false;
  const [y, m, d] = e.when.split('-') as [string, string, string?];
  if (w.y !== null && (w.y !== y || (w.q === null && w.m === null && w.weekday === null))) return false; // "in 2031": a month is no year
  if (w.q !== null) return m === `Q${w.q}`;
  if (m.startsWith('Q')) return w.m === null && w.d === null && w.weekday === null;
  if (w.weekday !== null && (d === undefined || weekdayOf(e.when) !== w.weekday[0]!.toUpperCase() + w.weekday.slice(1).toLowerCase())) return false;
  if (w.m !== null && w.m !== Number(m)) return false;
  if (w.d !== null) return d !== undefined && w.d === Number(d);
  return d === undefined || w.weekday !== null || e.role === 'due';
}

const isYield = (o: Of): boolean => /^y\d/.test(o), isMeasure = (t: Token, of: Of): boolean => (t.is === 'of' && (t.of === of || (isYield(t.of) && isYield(of)))) || (t.is === 'yields' && isYield(of));
/** Whether a sentence says what a line says that explains something, and no more: every word of that line after its first ones, most of them in their order, and beside them only small words and the measure itself. */
function explainsAs({ of, rest }: NonNullable<Fact['means']>, line: string, text: string, tokens: readonly Token[]): boolean {
  const words = (s: string): string[] => wordsOf(s.replace(/\b(?:a|one) year (?:earlier|before|ago)\b|\b(?:12|twelve) months (?:before|ago)\b/gi, '12 months earlier')).filter(w => !SMALL.has(w) && !EXPLAINING.has(w) && !POINTS.has(w)).map(oneForm);
  const its = words(text), must = words(rest), may = new Set([...words(line), ...tokens.filter(t => of !== null && isMeasure(t, of)).flatMap(t => words(text.slice(t.at, t.end)))]);
  // The longest row of the line's words that the sentence has in the same order.
  const same = must.reduce<number[]>((row, m) => { const next = [0]; its.forEach((w, k) => next.push(w === m ? row[k]! + 1 : Math.max(next[k]!, row[k + 1]!))); return next; }, Array<number>(its.length + 1).fill(0)).at(-1)!;
  return must.every(w => its.includes(w)) && its.every(w => may.has(w)) && same >= must.length * 0.75;
}
const POINTS: ReadonlySet<string> = new Set(['figure', 'figures', 'number', 'rate', 'reading', 'says', 'show', 'shows', 'tells']);
/** One sentence, held against the facts it names. `carry` and `last`: what the sentence before it was about and its last figure, for "it" and "that". */
interface Read { problems: Problem[]; told: Entry[]; /** The ways it says something went, and since when. */ went: { of: Of; ago: Ago }[]; about: Of | null }
function readSentence(text: string, where: string, named: readonly Fact[], carry: Of | null, last: Entry | undefined, { as_of: asOf, facts }: NewsSheet): Read {
  // "In December", without a year, is the last one there was.
  const yearBefore = `${Number(asOf.slice(0, 4)) - 1}${asOf.slice(4, 7)}`, sameTime = (w: When, e: Entry): boolean => isTime(w, e) && (w.y !== null || e.when! > yearBefore);
  const problems: Problem[] = [], told: Entry[] = [], went: Read['went'] = [], no = (why: Why, word?: string): void => { problems.push({ where, why, ...(word !== undefined && { word }) }); };
  const { tokens, left } = scan(text), parts = pieces(text, tokens), entries = named.flatMap(f => f.entries), moves = named.flatMap(f => f.moves);
  const say = (t: Token): string => text.slice(t.at, t.end), pieceOf = (t: { at: number }): number => parts.findIndex(p => t.at >= p.at && t.at < p.end), inPiece = <K extends Token['is']>(is: K, k: number): Of1<K>[] => tokens.filter((t): t is Of1<K> => t.is === is && pieceOf(t) === k);
  const all = <K extends Token['is']>(is: K): Of1<K>[] => tokens.filter((t): t is Of1<K> => t.is === is);
  const gap = (a: Token, b: Token): string => text.slice(a.end, b.at);

  /** The measure something belongs to: the one after "… in", else the last one before it in its piece, else the next there, else the last one of an earlier piece. */
  const ofWhat = (t: Token): Of | null => {
    const k = pieceOf(t), own = inPiece('of', k), before = own.filter(o => o.at < t.at).at(-1), after = own.find(o => o.at > t.at);
    if (after && (/^ (?:in|on|for|of) (?:the |US |a |an )*$/.test(gap(t, after)) || (!before && /^ (?:the |US )*$/.test(gap(t, after))))) return after.of;
    return (before ?? after ?? all('of').filter(o => pieceOf(o) < k).at(-1))?.of ?? (carry !== null && !all('of').some(o => o.at < t.at) ? carry : all('of')[0]?.of ?? null);
  };
  /** What stands with a figure in its piece, with no other figure between: after it first ("2.7% in November"), then before it. */
  const beside = <K extends Token['is']>(n: Num, is: K): Of1<K> | null => {
    const own = inPiece(is, pieceOf(n)), nums = inPiece('num', pieceOf(n)).filter(x => x !== n), free = (from: number, to: number): boolean => !nums.some(x => x.at >= from && x.at < to);
    return own.find(t => t.at >= n.end && free(n.end, t.at)) ?? own.filter(t => t.end <= n.at && free(t.end, n.at)).at(-1) ?? (free(n.end, parts[pieceOf(n)]!.end) ? alone(pieceOf(n) + 1, is) : null);
  };
  /** ", in December 2030": a piece that holds a time and nothing else belongs to what stands before it. */
  const alone = <K extends Token['is']>(k: number, is: K): Of1<K> | null => { const [t, ...more] = inPiece(is, k), p = parts[k]; return t && !more.length && p && /^\s*(?:in|on)?\s*$/.test(text.slice(p.at, t.at)) && /^\W*$/.test(text.slice(t.end, p.end)) ? t : null; };

  /** "Prices" aren't "inflation": while the rate falls they still rise. So of prices only the rate itself may be told, as what they rose by in 12 months. */
  const ofPrices = (t: Token): boolean => { const o = all('of').filter(x => x.at < t.at).at(-1); return o !== undefined && o.of === 'inflation' && /prices$/i.test(say(o)); }, over12 = all('basis').some(b => b.basis === '12 months') || all('ago').some(a => a.ago === 'year');
  const bound = new Map<Token, Entry[]>(), usedWhen = new Set<Token>();
  const nums = all('num'), runs = all('run');
  for (const n of nums) {
    if (n.loose) { no('a figure told loosely', say(n)); continue; }
    const fits = (e: Entry): boolean => e.value === n.value && e.unit === n.unit && (n.noun === null || n.noun === (e.noun ?? null) || (e.noun === undefined && n.unit !== ''));
    let left = entries.filter(fits);
    if (!left.length) { no('a figure that its facts do not have', say(n)); continue; }
    const step = (why: Why, keep: (e: Entry) => boolean): boolean => { const next = left.filter(keep); if (!next.length) { no(why, say(n)); return false; } left = next; return true; };
    if (left.every(e => e.role === 'count')) {
      // "3 months in a row" has to be a run of that length; any other count is told as it stands.
      if (runs.some(r => r.at === n.at || (r.at >= n.end && r.at - n.end < 3)) && !named.some(f => f.run === Number(n.value))) no('a run that its facts do not have', say(n));
      bound.set(n, left); told.push(left[0]!);
      continue;
    }
    const of = ofWhat(n), when = beside(n, 'when'), ago = beside(n, 'ago');
    if (!step('a figure of something else', e => of === null || e.of === of)) continue;
    // A time at the head of the sentence holds for what follows, until a figure takes one of its own.
    const head = when === null && ago === null ? all('when').filter(w => pieceOf(w) < pieceOf(n) && (!usedWhen.has(w) || /^\s*when\b/.test(text.slice(parts[pieceOf(n)]!.at)))).at(-1) ?? null : null, time = when ?? head;
    if (time) usedWhen.add(time);
    if (time && !step('a figure of another time', e => sameTime(time, e) || (e.role === 'by' && entries.some(x => x.of === e.of && (x.role === 'now' || (x.role === 'before' && x.ago === e.ago)) && sameTime(time, x))))) continue;
    if (ago && !step('a figure of another time', e => e.ago === ago.ago || (e.role === 'now' && time !== null))) continue;
    const isSum = (e: Entry): boolean => (e.of === 'jobs' || (ofPrices(n) && over12)) && (e.role === 'now' || (e.role === 'before' && (time !== null || ago !== null)));
    if (ofPrices(n) && !over12) { no('a figure told as what it is not', say(n)); continue; }
    const told2 = (e: Entry): boolean => {
      if (!ofPrices(n) && /^ (?:more|fewer|less|higher|lower)\b/.test(text.slice(n.end).replace(/^ ?jobs/, ''))) return e.role === 'by';
      if (n.cue === 'from') return e.role === 'before' || e.role === 'from' || e.role === 'high' || e.role === 'low';
      if (n.cue === 'than') return e.role === 'before';
      if (n.cue === 'by') return e.role === 'by' || isSum(e);
      if (n.cue === 'to') return e.role === 'now' || e.role === 'to' || (e.role !== 'by' && time !== null);
      if (e.role === 'before') return time !== null || ago !== null;
      if (e.role === 'by') return inPiece('way', pieceOf(n)).length > 0 || inPiece('of', pieceOf(n)).some(o => o.of === 'gap') || /\b(?:rise|fall|drop|increase|decrease|decline|change|gap|difference) of(?: the)? ?$/i.test(text.slice(0, n.at));
      if (e.role === 'high' || e.role === 'low') return all('peak').some(p => p.way === e.role) || time !== null;
      return e.role !== 'from' && e.role !== 'to';
    };
    if (!step('a figure told as what it is not', told2)) continue;
    // Below zero has to be said, by its sign or by the word.
    const below = n.below || tokens.some(t => (t.is === 'grew' && t.below) || (t.is === 'way' && t.way === 'down' && n.cue === 'by')) || /\bminus $/i.test(text.slice(0, n.at));
    if (left.some(e => e.role === 'now' || e.role === 'before') && !left.some(e => (e.below ?? false) === below || (e.role === 'by')) && left.every(e => e.role !== 'by')) { no('the other way round', say(n)); continue; }
    bound.set(n, left); told.push(left[0]!);
  }

  // Every time in it is the time of something its facts say, and of the thing it stands with.
  const open = named.filter(f => f.open), openDays = open.flatMap(f => f.entries);
  for (const w of all('when')) {
    const fit = entries.filter(e => sameTime(w, e)), of = ofWhat(w), since = named.some(f => f.peak && sameTime(w, { of: 'count', role: 'count', value: null, unit: '', when: f.peak.since }) && all('peak').some(p => p.since && p.at < w.at));
    if (since) continue;
    if (!fit.length) { no('a time that its facts do not have', say(w)); continue; }
    if (of !== null && entries.some(e => e.of === of && e.when !== null) && !fit.some(e => e.of === of)) { no('a figure of another time', say(w)); continue; }
    const cue = /\b(months to|months from|than|from|against|with)(?: in| on)?(?: the)? $/.exec(text.slice(0, w.at))?.[1];
    // "The 13 months to December": the end of them and no other. "More than in November": what it is set against.
    if (cue?.startsWith('months')) { const ends = entries.filter(e => e.role === 'count' && e.when !== null).map(e => e.when!).sort(), end = cue === 'months to' ? ends.at(-1) : ends[0]; if (end && !fit.some(e => e.when === end)) no('a figure of another time', say(w)); continue; }
    if (cue && cue !== 'with' && !fit.some(e => e.role === 'before' || e.role === 'high' || e.role === 'low')) { no('a figure of another time', say(w)); continue; }
    if (!cue && !usedWhen.has(w) && inPiece('way', pieceOf(w)).some(x => !/^(?:higher|lower|more|fewer|less)$/.test(x.word)) && !fit.some(e => e.role === 'now' || e.role === 'due')) { no('a figure of another time', say(w)); continue; }
    if (/\bin $/.test(text.slice(0, w.at)) && /\b(?:published|released|issued|reported|announced|publication|release)\b/.test(text.slice(0, w.at)) && !nums.length && !all('way').length) { no('a figure of another time', say(w)); continue; } // a month is when it was so, and not when it came out
    if (/\bon $/.test(text.slice(0, w.at)) && /\b(?:published|released|issued)\b/.test(text.slice(0, w.at)) && named.some(f => f.entries[0]?.of === 'fed' && f.entries[0].role === 'now') && !named.some(f => f.entries[0] && sameTime(w, f.entries[0]))) { no('a figure of another time', say(w)); continue; } // the day it came out, not the day it is about
    if (fit.every(e => e.role === 'due')) told.push(fit[0]!);
  }
  for (const c of all('clock')) if (!entries.some(e => e.clock === c.clock) || !/^ ?(?:UK|in the UK)\b/.test(text.slice(c.end))) no('a time that its facts do not have', say(c));
  for (const b of all('basis')) { const of = ofWhat(b); if (!(of === 'inflation' || (of === 'growth' && b.basis === 'a year'))) no('a figure of another time', say(b)); }

  // Which way things went.
  const agosOf = (k: number): Ago[] => [...inPiece('ago', k).map(a => a.ago), ...inPiece('num', k).flatMap(n => (bound.get(n) ?? []).filter(e => e.role === 'before' || e.role === 'by').slice(0, 1).flatMap(e => e.ago ?? [])), ...inPiece('when', k).flatMap(w => { const as = entries.filter(e => e.role === 'before' && sameTime(w, e)); return as.length && !entries.some(e => e.role === 'now' && sameTime(w, e)) ? as.slice(0, 1).flatMap(e => e.ago ?? []) : []; })];
  const verbless = (k: number): boolean => { const p = parts[k]; return p !== undefined && !/\b(?:was|were|is|are|stood|stands|had|has|came|put)\b/i.test(text.slice(p.at, p.end)) && !inPiece('way', k).length && !inPiece('of', k).length; };
  // The words of a line that only explains something count in a sentence that explains it, and in no other.
  const explained = named.filter(f => f.means && explainsAs(f.means, f.says, text, tokens)), heard = named.filter(f => !f.means || f.entries.length > 0 || explained.includes(f)), lines = heard.map(f => f.says).join(' ');
  /** "How much more": the word stands on a line of ours between the same two words, and there it says no way. */
  const asOnLine = (t: Token, on = lines): boolean => { const [b] = /[\w']+ $/.exec(text.slice(0, t.at)) ?? [], [a] = /^ [\w']+/.exec(text.slice(t.end)) ?? []; return b !== undefined && a !== undefined && on.toLowerCase().includes(`${b}${say(t)}${a}`.toLowerCase()); };
  for (const w of all('way')) {
    if (asOnLine(w)) continue;
    if (asOnLine(w, named.map(f => f.says).join(' '))) { no('an explanation that does not keep to its line', say(w)); continue; }
    const k = pieceOf(w), of = ofWhat(w), next = tokens.find(t => t.at >= w.end && pieceOf(t) === k);
    // "Revised up": from what it was told as to what it is now, and not since another month.
    const [was, is] = (['from', 'to'] as const).map(role => entries.find(e => e.of === of && e.role === role)).map(e => e && Number(e.value) * (e.below ? -1 : 1));
    if (/\brevis/i.test(text) && was !== undefined && is !== undefined) { if (w.way !== (is > was ? 'up' : 'down')) no('the other way round', say(w)); continue; }
    if (/^(?: than)? (?:the )?$/.test(next ? gap(w, next) : '') && next?.is === 'of' && /than$|above$|below$/.test(text.slice(w.at, next.at).replace(/ the $/, '').trim())) { no('a comparison of our own', say(w)); continue; }
    const number = inPiece('num', k).find(n => n.at >= w.end && n.at - w.end < 6), sum = number && (bound.get(number) ?? []).find(e => e.of === 'jobs' && (e.role === 'now' || e.role === 'before'));
    if (ofPrices(w)) { const level = inPiece('num', k).some(n => (bound.get(n) ?? []).some(e => e.of === 'inflation' && e.unit === '%' && (e.below ?? false) === (w.way === 'down'))); if (!level || !over12 || w.way === 'same') no('a change that its facts do not have', say(w)); continue; }
    const some = inPiece('yields', k).filter(y => y.at < w.at).at(-1);
    if (some && !inPiece('of', k).some(o => o.at < w.at)) {
      // "Yields rose" is said of at least two, all of the length it names, and of no one that went another way.
      const agos = agosOf(k), its = moves.filter(m => /^y\d/.test(m.of) && (!agos.length || agos.includes(m.ago))), kinds = new Set(its.map(m => m.of)), long = (o: Of): boolean => o === 'y10' || o === 'y30';
      if (kinds.size < 2 || (some.term !== null && [...kinds].some(o => long(o) !== (some.term === 'long')))) no('a change that its facts do not have', say(w));
      else if (!its.every(m => m.way === w.way)) no('the other way round', say(w));
      continue;
    }
    if (sum && (number.cue === 'by' || w.word === 'added')) { if ((sum.below ?? false) !== (w.way === 'down')) no('the other way round', say(w)); continue; }
    // "It was higher a year earlier": then it was, so since then it went the other way.
    const isThen = /^(?:higher|lower|more|fewer|less)$/.test(w.word) && next !== undefined && (next.is === 'ago' || next.is === 'when') && /^ (?:in |on )?$/.test(gap(w, next)), way: Way = isThen ? (w.way === 'up' ? 'down' : 'up') : w.way;
    if (w.word === 'added') { no('a change that its facts do not have', say(w)); continue; }
    const its = moves.filter(m => m.of === of);
    if (!its.length) { no('a change that its facts do not have', say(w)); continue; }
    const agos = new Set(agosOf(k));
    // "Up from 2.7% in November and 3.2% a year earlier": the word holds for both.
    for (let j = k + 1; verbless(j) && (inPiece('num', j).some(n => (bound.get(n) ?? []).some(e => e.role === 'before' || e.role === 'by')) || inPiece('ago', j).length > 0); j++) for (const a of agosOf(j)) agos.add(a);
    // "It fell" is said of the last step there was. Against any other time it is told with that time.
    const near = AGOS.find(a => facts.some(f => f.moves.some(m => m.of === of && m.ago === a))), isSaid = (a: Ago): boolean => all('ago').some(t => t.ago === a) || all('when').some(t => entries.some(e => e.of === of && e.role === 'before' && e.ago === a && sameTime(t, e)));
    if (![...(agos.size ? agos : new Set(its.map(m => m.ago)))].some(a => a === near || isSaid(a))) { no('a change that its facts do not have', say(w)); continue; }
    const holds = agos.size ? [...agos].every(a => its.some(m => m.ago === a && m.way === way)) : its.every(m => m.way === way);
    if (!holds) no('the other way round', say(w)); else went.push(...[...(agos.size ? agos : new Set(its.map(m => m.ago)))].map(ago => ({ of: of!, ago })));
  }
  for (const g of all('grew')) {
    if (asOnLine(g, explained.map(f => f.says).join(' '))) continue; // "the jobs that employers added or lost"
    const of = ofWhat(g), its = entries.filter(e => e.of === of && e.role === 'now');
    if ((of !== 'growth' && of !== 'jobs') || !its.length) no('a change that its facts do not have', say(g));
    else if (its.some(e => (e.below ?? false) !== g.below)) no('the other way round', say(g));
  }
  for (const p of all('peak')) {
    const of = ofWhat(p), since = p.since ? all('when').find(w => w.at >= p.end) : undefined;
    if (p.since) { if (!named.some(f => f.peak?.way === p.way && f.entries.some(e => e.of === of) && since && sameTime(since, { of: 'count', role: 'count', value: null, unit: '', when: f.peak.since }))) no('a record that its facts do not have', say(p)); continue; }
    const back = last !== undefined && !inPiece('num', pieceOf(p)).some(n => (bound.get(n) ?? []).some(e => e.role !== 'count')) && /^(?:That|It)\b/.test(text) && pieceOf(p) === 0;
    if (back && entries.some(e => e.role === p.way && e.of === last.of && e.when === last.when && e.value === last.value)) continue;
    const near = nums.filter(n => pieceOf(n) === pieceOf(p) || (pieceOf(n) === pieceOf(p) + 1 && /^ (?:at |of )?$/.test(text.slice(parts[pieceOf(n)]!.at, n.at))));
    if (!near.some(n => (bound.get(n) ?? []).some(e => e.role === p.way && (of === null || e.of === of)))) no('a record that its facts do not have', say(p));
    else for (const n of inPiece('num', pieceOf(p))) if (!(bound.get(n) ?? []).some(e => e.role === p.way || e.role === 'count')) no('a record that its facts do not have', say(n));
  }
  if (runs.length && !named.some(f => f.run !== undefined && nums.some(n => n.value === String(f.run)))) no('a run that its facts do not have', say(runs[0]!));

  // What is still to come is told so, clause by clause, and nothing else is.
  const clauses = parts.flatMap(p => { const cuts = [...text.slice(p.at, p.end).matchAll(/\b(?:when|where|after|before|until|ahead of)\b/gi)].map(m => p.at + m.index).filter(at => at > p.at && !tokens.some(t => t.at <= at && at < t.end)); return [p.at, ...cuts].map((at, k) => ({ at, end: cuts[k] ?? p.end })); });
  /** The word with which a clause tells something as done that only these lines have, and they say that it is to come. */
  function toldEarly(): string | null {
    const wordsFrom = (fs: readonly Fact[]): Set<string> => new Set(wordsIn(fs.map(f => f.says).join(' ')).map(w => w.toLowerCase().replace(/'s$/, '')));
    const ofThese = (these: readonly Fact[]): ((c: { at: number; end: number }) => boolean) => {
      const others = named.filter(f => !these.includes(f)), own = wordsFrom(these), known = wordsFrom(others), its = these.flatMap(f => f.entries), rest = others.flatMap(f => f.entries);
      return c => tokens.some(t => t.at >= c.at && t.at < c.end && ((t.is === 'when' && its.some(e => sameTime(t, e)) && !rest.some(e => sameTime(t, e))) || (t.is === 'clock' && its.some(e => e.clock === t.clock)) || (t.is === 'of' && t.of !== 'fed' && its.some(e => e.of === t.of) && !rest.some(e => e.of === t.of))))
        || [...text.slice(c.at, c.end).matchAll(WORD)].some(m => { const at = c.at + m.index, w = m[0].toLowerCase().replace(/'s$|'$/, ''); return !PLAIN.has(w) && w !== 'us' && w !== 'uk' && hasForm(own, w) && !hasForm(known, w) && !tokens.some(t => t.at <= at && at < t.end && t.is !== 'yields' && (t.is !== 'of' || t.of !== 'fed')); });
    };
    // What an office does as a rule is no more done than what it will do: "it sets a range" is no "it set a range".
    const isOpen = ofThese(open), isToCome = ofThese(named.filter(f => f.open || f.means?.of === 'fed'));
    let before = false;
    for (const c of clauses) {
      const says = text.slice(c.at, c.end), day = tokens.some(t => t.at >= c.at && t.at < c.end && ((t.is === 'when' && openDays.some(e => sameTime(t, e))) || (t.is === 'clock' && openDays.some(e => e.clock === t.clock)))), tells = isToCome(c) || (open.length > 0 && /\b(?:(?<!to the )next|due|scheduled)\b/i.test(says));
      for (const m of says.matchAll(DONE)) {
        const ahead = says.slice(0, m.index);
        if ((tells || (before && /\b(?:it|they|which|who)(?: ha(?:s|d|ve))?(?: also)? $/i.test(ahead))) && !/\b(?:be|to) $/i.test(ahead) && !(day && /\b(?:is|are) $/i.test(ahead))) return m[0];
      }
      if (isOpen(c) && !/^(?:before|until|ahead of)\b/i.test(says) && ![...says.matchAll(new RegExp(FUTURE.source, 'gi'))].some(m => day || !PRESENT.test(m[0])) && (!future || /\b(?:is|are|has|have|shows?|says?|said|decides|meets|publishes|announces|comes?)\b/i.test(says))) return '';
      before = tells;
    }
    return null;
  }
  const future = FUTURE.test(text), dueTold = openDays.some(e => all('when').some(w => sameTime(w, e)) || all('of').some(o => o.of === e.of));
  const early = open.length && !future && dueTold && !nums.length ? '' : toldEarly();
  if (early !== null) no('told as done and still to come', early || undefined);
  if (!open.length && /\b(?:due|will|scheduled|to come|set for)\b/i.test(text)) no('told as still to come');

  // Names and words.
  const mine = new Set(wordsIn(lines)), low = new Set([...mine].map(w => w.toLowerCase().replace(/'s$/, ''))), offices = new Set(named.flatMap(f => (OFFICE[f.source] ?? '').split(' ')));
  for (const m of text.matchAll(WORD)) {
    const w = m[0].replace(/'s$|'$/, ''), isFirst = m.index === 0 || /[.!?:]["']? $/.test(text.slice(Math.max(0, m.index - 3), m.index));
    if (!/[A-Z]/.test(w) || mine.has(w) || offices.has(w) || w === 'US' || (w === 'UK' && /^ time\b/.test(text.slice(m.index + m[0].length)))) continue;
    if (tokens.some(t => (t.is === 'when' || t.is === 'num') && m.index >= t.at && m.index < t.end)) continue;
    if (isFirst && /^[A-Z][a-z'-]*$/.test(w)) continue; // its small form is looked at below
    no('a name that its facts do not have', m[0]);
  }
  const blank = (m: string): string => ' '.repeat(m.length);
  const rest = left.replace(/\bafter\b/gi, (m, at: number) => (nums.some(n => /^ (?:the )?$/.test(text.slice(at + m.length, n.at))) ? blank(m) : m)).replace(/\bso(?= (?:it|they) )/g, blank); // "2.9%, after 2.6% in November"; "so it rose by 0.3"
  const itsFigures = tokens.filter(t => t.is === 'num' || t.is === 'grew' || t.is === 'peak' || (t.is === 'way' && !asOnLine(t))), isFine = (w: string): boolean => PLAIN.has(w) || hasForm(low, w) || (explained.length > 0 && EXPLAINING.has(w)) || [...offices].some(o => o.toLowerCase() === w) || w === 'us' || w === 'uk';
  for (const [why, re] of REASONS) for (const m of (why === 'a day that moves' ? text : rest).matchAll(new RegExp(re.source, 'gi'))) { // "2.9% last month": such a day is looked for before the figures are taken out
    if (m[0] === 'US' || (lines.toLowerCase().includes(m[0].toLowerCase()) && why !== 'a cause')) continue;
    no(why, m[0]);
  }
  // "Yields rise as inflation rises" puts one thing down to the other.
  for (const m of text.matchAll(/\b(?:as|with)(?= )/gi)) if (tokens.some(t => t.is === 'of' && /^ (?:the |US |its )*$/.test(text.slice(m.index + m[0].length, t.at)) && all('way').some(w => w.at >= t.end && /^ (?:is |are |was |were |has |have )?$/.test(text.slice(t.end, w.at))))) no('a cause', m[0]);
  // "2.9% a month": what a figure is for stands on its line.
  for (const m of text.matchAll(/\b(?:an?|per|each|every) (?:day|week|month|quarter|year)\b/gi)) if (!tokens.some(t => t.is === 'ago' && t.at <= m.index && m.index < t.end) && !lines.toLowerCase().includes(m[0].toLowerCase())) no('a figure told as what it is not', m[0]);
  // And what it speaks of is something its lines speak of.
  for (const t of tokens) if ((t.is === 'of' || t.is === 'yields') && !heard.some(f => [...f.entries, ...f.moves].some(e => (t.is === 'of' ? e.of === t.of : isYield(e.of))) || (f.means?.of && isMeasure(t, f.means.of))) && !lines.toLowerCase().includes(say(t).toLowerCase())) no('a figure of something else', say(t));
  if (!problems.length) for (const [at, w] of [...rest.matchAll(WORD)].map(m => [m.index, m[0].replace(/'s$|'$/, '').toLowerCase()] as const)) if (!(w === 'official' ? OFFICIAL.test(text.slice(at + w.length)) : isFine(w)) && !(BESIDE_A_FIGURE.has(w) && itsFigures.some(t => pieceOf(t) === pieceOf({ at }) || (pieceOf(t) === pieceOf({ at }) + 1 && text[parts[pieceOf({ at })]!.end] === ':'))) && !(w.includes('-') && w.split('-').every(isFine))) no(named.some(f => f.means && !heard.includes(f) && hasForm(new Set(wordsOf(f.says)), w)) ? 'an explanation that does not keep to its line' : 'a word that its facts do not have', w);
  // Nothing in it that is a figure, a time or a way: then it may only explain, and that as the line does.
  if (!problems.length && !itsFigures.length && !explained.length && !all('when').length && !all('clock').length) no('a sentence that tells nothing of its facts');
  if (NOT.test(rest) && !NOT.test(lines) && !/\bdid not change\b|\bno change\b/i.test(text)) no('a not that its facts do not have');
  return { problems, told, went: [...went, ...told.flatMap(e => (e.ago && (e.role === 'before' || e.role === 'by') ? [{ of: e.of, ago: e.ago }] : []))], about: all('of').at(-1)?.of ?? carry };
}

const plainLetters = (text: string): boolean => text === text.normalize('NFC') && !/[\r\n\t]|[^\x20-\x7e\u00a3\u20ac\u00c0-\u017f]/.test(text) && !CODE.test(text);
/** Everything that does not hold in an article. */
export function checkArticle(a: Article, sheet: NewsSheet, banned: Banned): Problem[] {
  const problems: Problem[] = [], facts = new Map(sheet.facts.map(f => [f.id, f])), told = new Map<string, number>(), toldBy: Record<string, Entry[]> = {};
  let carry: Of | null = null, last: Entry | undefined, isYearly = false, went: Read['went'] = [];
  const look = (s: Sentence, where: string): Entry[] => {
    const text = readable(s.text), ids = [...new Set(s.facts)], no = (why: Why): Entry[] => { problems.push({ where, why }); return []; };
    if (!ids.length) return no('no facts named');
    if (!ids.every(id => facts.has(id))) return no('a fact that is not on the sheet');
    if (ids.length > MOST_FACTS) return no('too many facts named');
    if (!plainLetters(text)) return no('letters that are not plain');
    const wasYearly = isYearly;
    isYearly = /\bannual/i.test(text);
    if (isBanned(text, banned)) return no('a banned word');
    if (speaksToAWriter(text)) return no('words to a reader');
    if (countWords(text) > SENTENCE_WORDS) no('a sentence that is too long');
    if (text.includes('"')) no('a quotation');
    const named = ids.map(id => facts.get(id)!), others = named.filter(f => f.told);
    if (others.length) {
      // Somebody else's words and our own figures are never mixed: one could be taken for the other.
      if (others.length < named.length) return no('two kinds of lines in one sentence');
      if (heldIn(text, !others.some(f => f.told!.outlet)) !== null) no('a held topic');
      problems.push(...readTold(text, named, where === 'title', sheet.facts[0]?.told?.text).map(p => ({ where, ...p })));
      carry = null; last = undefined;
      return [];
    }
    const read = readSentence(text, where, named, carry, last, sheet);
    problems.push(...read.problems);
    carry = read.about; last = read.told.filter(e => e.role !== 'count').at(-1); went = read.went;
    // The office tells a quarter's growth as a yearly rate. Without that word a reader takes it for the quarter's own; "the rate" will do right after it.
    if (read.told.some(e => e.of === 'growth' && e.unit === '%') && !isYearly && !(wasYearly && /\brate\b/i.test(text))) no('what belongs to it was left out');
    toldBy[where] = read.told;
    return read.told;
  };
  const size = sizeOf(sheet.kind), title = readable(a.title.text), standfirst = readable(a.standfirst.text), body = a.paragraphs.map(p => p.sentences);
  const inTitle = look(a.title, 'title'); // the standfirst may go on from it: "It was 2.6% in November."

  if (title.length > size.title) problems.push({ where: 'title', why: 'the headline is too long' });
  if (/[?!:;"]|\.$/.test(title) || /^[^a-z]*$/.test(title)) problems.push({ where: 'title', why: 'the headline is not plain' });
  went = [];
  const inStandfirst = look(a.standfirst, 'standfirst'), moves = sheet.facts.flatMap(f => f.moves), wayOf = (w: { of: Of; ago: Ago }): Way | undefined => moves.find(m => m.of === w.of && m.ago === w.ago)?.way, turned = { up: 'down', down: 'up', same: null } as const;
  // Up since a month and down since a year: the line under the headline tells both or neither.
  if (went.some(w => { const own = wayOf(w), other = own && moves.filter(m => m.of === w.of && m.way === turned[own]); return other?.length && !other.some(m => went.some(x => x.of === m.of && x.ago === m.ago)); })) problems.push({ where: 'standfirst', why: 'one direction only' });
  carry = null; last = undefined; isYearly = false;
  if (countWords(standfirst) > STANDFIRST_WORDS) problems.push({ where: 'standfirst', why: 'the standfirst is too long' });
  const before = new Set(inTitle.map(key));
  const inHead = new Set(wordsOf(title).map(stem)), isTold = sheet.kind === 'notice' || sheet.kind === 'press', adds = wordsOf(standfirst).filter(w => !SMALL.has(w) && !inHead.has(stem(w))).length;
  if (isTold ? adds < 3 : !inStandfirst.some(e => !before.has(key(e))) && !a.standfirst.facts.some(f => !a.title.facts.includes(f))) problems.push({ where: 'standfirst', why: 'the standfirst adds nothing' });
  // Whose notice it is stands at the top, and again where the text begins.
  if (isTold) for (const [where, text, of] of [['standfirst', `${title} ${standfirst}`, a.standfirst], ['1', readable(body[0]?.[0]?.text ?? ''), body[0]?.[0]]] as const) if (!(of?.facts ?? []).every(f => facts.get(f)?.told?.by.some(b => hasName(text, b)) ?? true)) problems.push({ where, why: 'nobody is named for it' });

  const seen = new Set([title, standfirst].map(t => t.toLowerCase().replace(/[^a-z0-9]/g, ''))), named = new Set<string>(), inBody = new Set<string>();
  let n = 0;
  for (const p of body) for (const s of p) {
    const where = String(++n), got = look(s, where), own = readable(s.text).toLowerCase().replace(/[^a-z0-9]/g, '');
    for (const f of s.facts) named.add(f);
    for (const k of new Set(got.map(key))) { inBody.add(k); told.set(k, (told.get(k) ?? 0) + 1); if (told.get(k)! === 3) problems.push({ where, why: 'said twice' }); }
    if (seen.has(own)) problems.push({ where, why: 'said twice' });
    seen.add(own);
  }
  const words = body.flat().reduce((sum, s) => sum + countWords(s.text), 0);
  if (words < size.words[0]) problems.push({ where: 'text', why: 'too short', word: `${words} words` });
  if (words > size.words[1]) problems.push({ where: 'text', why: 'too long', word: `${words} words` });
  for (const f of sheet.facts) {
    // A comparison is told when what it compares with is, or the difference.
    const then = f.entries.filter(e => e.role === 'before' || e.role === 'by'), its = then.length ? then : f.entries.filter(e => e.role !== 'count');
    if (f.must && !(its.length ? its.some(e => inBody.has(key(e))) : named.has(f.id))) problems.push({ where: 'text', why: 'left out', word: f.id });
  }
  for (const what of leftOut(a, sheet)) problems.push({ where: 'text', why: 'left out', word: what });
  return problems;
}

/** The sentences as the fact editor is asked about them: the headline is 1, the standfirst 2. */
export const numbered = (a: Article): { n: number; text: string; facts: string[] }[] => [a.title, a.standfirst, ...a.paragraphs.flatMap(p => p.sentences)].map((s, k) => ({ n: k + 1, text: s.text, facts: s.facts }));
export type { Way };
