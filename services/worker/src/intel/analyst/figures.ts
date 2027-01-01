// The figures, days and codes in a sentence, and what each belongs to, so that the checker can hold a statement against its items
// (INT-040). Nothing is rounded: a figure is the same figure, with the same sign, unit and bound, or it isn't there. Pure.
import { formatDecimal, parseDecimal } from '@pentad/core/decimal';

/** Look-alikes of plain punctuation, written plainly. Every other odd character stays, and the checker refuses it. */
export const readable = (text: string): string => text.replace(/[\u00a0\u202f\u2009]/g, ' ').replace(/[\u2010-\u2015\u2212]/g, '-').replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/\u2026/g, '...').trim();

type Bound = 'most' | 'least' | 'over' | 'under' | 'about' | 'between';
interface Num { is: 'number'; value: string; sign: '+' | '-' | null; unit: string; bound: Bound | null; /** What is counted, in a statement. */ noun: string | null; /** And of which kind: "11 independent sites". */ kind: readonly string[]; /** "4 of the stories": what they are among. */ among: string | null; /** What stands beside it, in an item. */ near: ReadonlySet<string>; /** Whether the words around it say a fall. */ falls: boolean; /** Told as what it was before: "from +12", "41.2% a year earlier". */ then: boolean; at: number; end: number }
export interface Day { is: 'day'; day: number | null; month: number | null; year: number | null; /** The text before it. */ led: string }
export type Figure = Num | Day | { is: 'code'; text: string } | { is: 'weekday'; text: string };

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MONTH = '(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec)\\b\\.?', TH = '(?:st|nd|rd|th)?';
const DAYS = [
  new RegExp(`(?<![\\w.,$£€])(\\d{1,2})${TH}(?:(?: and | to | or |-)(\\d{1,2})${TH})? (?:of )?${MONTH}(?:,? (\\d{4})(?!\\d))?`, 'gi'),
  new RegExp(`\\b${MONTH} (\\d{1,2})${TH}(?![\\d,]\\d)(?:(?: and | to | or |-)(\\d{1,2})${TH}(?!\\d))?(?:,? (\\d{4})(?!\\d))?`, 'gi'),
  new RegExp(`\\b${MONTH}(?:,? (\\d{4})(?!\\d))?`, 'gi'),
];
const CODE = /\bFY ?\d{2,4}\b|\b\d{1,2}-[A-Z]{1,2}\b|\b\d{1,2}:\d{2}(?: ?[ap]m)?\b|\b\d{1,2} ?[ap]m\b|\b[A-Za-z]+\d[\w-]*|\b\d+(?!(?:bn|mn|tn|m|k|b|x|bps?|pp)\b)[A-Za-z]\w*/g;
const WEEKDAY = /\b(mon|tues|wednes|thurs|fri|satur|sun)days?\b/gi;
const UNITS: [RegExp, string][] = [[/^(?:%|per ?cent)/i, '%'], [/^percentage points?|^pp$/i, 'pp'], [/^basis points?|^bps?$/i, 'bp'], [/^(?:x|times)$/i, 'x'], [/^cents$/i, 'cents'], [/^(?:dollars?|us\$|\$|usd)$/i, '$'], [/^(?:pounds|£|gbp)$/i, '£'], [/^(?:euros?|€|eur)$/i, '€']];
const unitOf = (s: string | undefined): string => (s ? UNITS.find(([re]) => re.test(s))?.[1] ?? s : '');
const POWER: Record<string, number> = { thousand: 3, k: 3, million: 6, mn: 6, m: 6, billion: 9, bn: 9, b: 9, trillion: 12, tn: 12 };
const NUMBER = /(?<![\w.,])([+-]?)(US\$|[$£€])?([+-]?)(\d{1,3}(?:,\d{3})+(?!\d)|\d+)(\.\d+)?(?:[ -]?(thousand|million|billion|trillion|bn|mn|tn|m|k|b)\b)?(?:[ -]?(%|per ?cent\b|percentage points?\b|basis points?\b|bps?\b|pp\b|x\b|times\b|cents\b|dollars?\b|pounds\b|euros?\b)| (TWD|JPY|CNY|HKD|KRW|INR|BRL|CAD|CHF|EUR|GBP|USD|DKK|SEK|NOK|MXN|ILS|AUD|SGD)\b| (?:out )?of (100|3)\b)?/gi;
const TENS = ['twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'], ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TIME = 'days?|sessions?|weeks?|months?|years?|hours?|minutes?|quarters?';
const COUNTED = new RegExp(`^(?:${TIME}|sites?|outlets?|stor(?:y|ies)|articles?|people|person|insiders?|directors?|officers?|executives?|managers?|shareholders?|shares?|coins?|jobs|employees|workers|staff|trades?|points?|companies|names?|sectors?|events?|filings?|analysts?|customers?|stores?|countries|states|patients?|vehicles?|units?|plants?|factories|deals?|signs?|sources?|readings?|lawsuits?)$`, 'i');
const WRITTEN = new RegExp(`\\b(?:(${TENS.join('|')})(?:[ -](${ONES.slice(1, 10).join('|')}))?|(${ONES.join('|')}))\\b`, 'gi');
const singular = (w: string): string => w.toLowerCase().replace(/ies$/, 'y').replace(/(?<=\w{2})s$/, '').replace(/^person$/, 'people');
/** What "several" and the like are said of: the first word that can be counted. */
export const counted = (words: string): string | null => words.trim().split(/[ -]+/).filter(w => COUNTED.test(w)).map(singular)[0] ?? null;
/** "Seventy-five" to 75. "One" is a figure only where something is counted: "one site" and "one is bad", not "one of them". */
const digits = (text: string): string => text.replace(WRITTEN, (all, tens: string | undefined, ones: string | undefined, small: string | undefined, at: number) => {
  const counts = COUNTED.test(/^[ -](?:\w+ )??(\w+)/.exec(text.slice(at + all.length))?.[1] ?? '') || COUNTED.test(/^[ -]\w+ (\w+)/.exec(text.slice(at + all.length))?.[1] ?? '') || /^ (?:is|was) (?:good|bad|positive|negative|mixed)\b/i.test(text.slice(at + all.length));
  if (!counts && (small?.toLowerCase() === 'one' || (small?.toLowerCase() === 'two' && /\bthe $/i.test(text.slice(0, at))))) return all;
  return String(small === undefined ? 20 + 10 * TENS.indexOf(tens!.toLowerCase()) + (ones === undefined ? 0 : ONES.indexOf(ones.toLowerCase())) : ONES.indexOf(small.toLowerCase()));
});
const BOUNDS: [RegExp, Bound][] = [[/\b(?:up to|as (?:much|many|high) as|at most|no more than|not more than|a maximum of)$/i, 'most'], [/\b(?:at least|no less than|not less than|as low as|a minimum of)$/i, 'least'], [/\b(?:more than|over|above|in excess of|exceed(?:s|ed|ing)?|greater than|higher than|upwards of)$/i, 'over'], [/\b(?:less than|fewer than|under|below|lower than|short of)$/i, 'under'], [/\b(?:about|around|roughly|approximately|nearly|almost|close to|some|an estimated)$/i, 'about']];
const BEFORE = /^[ ,]*(?:(?:\d+|an?|the) \w+ )?(?:earlier|before|ago|previously)\b/i;
const FALLS = /\b(?:fell|fall(?:s|en|ing)?|down|drop\w*|declin\w*|lower|decreas\w*|los(?:t|s|es|ing)|slid|slipped|shed|sank|reduc\w*|cut|negative|minus|loss)\b/i;

function numbersOf(text: string): [Num[], string] {
  const got: Num[] = [];
  const left = text.replace(NUMBER, (...m) => {
    const [all, s1, money, s2, whole, part, scale, unit, code, most] = m as unknown as [string, string, string | undefined, string, string, ...(string | undefined)[]], at = m[10] as number;
    const before = text.slice(0, at).trimEnd(), after = text.slice(at + all.length), beside = (/^[ -]?((?:[A-Za-z'-]+ ?){0,4})/.exec(after)?.[1] ?? '').trim().split(/[ -]+/).filter(Boolean), of = beside.findIndex(w => /^of$/i.test(w)), next = beside.slice(0, of < 0 ? 3 : of);
    const kind = unitOf(money) || unitOf(unit) || (code ?? (most === undefined ? '' : `of ${most}`)), noun = kind === '' ? next.find(w => COUNTED.test(w)) ?? null : null, time = noun !== null && new RegExp(`^(?:${TIME})$`, 'i').test(noun);
    const bound = BOUNDS.find(([re]) => re.test(before))?.[1] ?? null, colon = text.lastIndexOf(':', at), things = (s: string): string[] => s.split(/\W+/).filter(w => COUNTED.test(w) && !new RegExp(`^(?:${TIME})$`, 'i').test(w));
    // "Stories: 6", and "to open 40 stores and to close 12".
    const label = kind !== '' ? [] : noun === null ? things(text.slice(0, at)) : colon < 0 ? [] : things(text.slice(0, colon));
    let value = '?';
    // Longer than any figure we keep: then it is equal to none.
    try { value = formatDecimal(parseDecimal(`${whole.replace(/,/g, '')}${part ?? ''}`, 'round') * 10n ** BigInt(scale === undefined ? 0 : POWER[scale.toLowerCase()]!)); } catch { /* stays '?' */ }
    // Money or per cent of what is counted, as in "$5,000 shares", is a figure of nothing.
    if (/^[%$£€]$/.test(kind) && /s$/.test(next[0] ?? '') && things(next[0]!).length) value = '?';
    const sign = (s1 || s2) as '+' | '-' | '';
    got.push({ is: 'number', value, sign: sign || null, unit: kind, bound: time && /\bover$/i.test(before) ? null : bound, noun: noun === null ? null : singular(noun), kind: noun === null ? [] : next.slice(0, next.indexOf(noun)).map(singular), among: of < 0 || kind !== '' ? null : beside.slice(of + 1).filter(w => COUNTED.test(w)).map(singular)[0] ?? null, near: new Set([...next, ...label].map(singular)), falls: FALLS.test(before.split(/[,;]/).at(-1)!.slice(-60)) || FALLS.test(after.slice(0, 20)), then: /\b(?:from|compared (?:with|to)|against|than|versus|vs\.?|after|been)$/i.test(before) || BEFORE.test(after), at, end: at + all.length });
    return ' # ';
  });
  // "Between $4 and $5", "a range of $4 to $5": neither end is the figure.
  for (const [k, b] of got.entries()) {
    const a = got[k - 1], to = a === undefined ? '' : text.slice(a.end, b.at).trim();
    if (a !== undefined && (a.unit === b.unit || a.unit === '') && ((/^and$/i.test(to) && /\bbetween$/i.test(text.slice(0, a.at).trimEnd())) || (/^(?:to|-)$/i.test(to) && !/\bfrom(?: about| around)?$/i.test(text.slice(0, a.at).trimEnd())))) a.bound = b.bound = 'between';
  }
  return [got, left];
}

/** The days and codes in it, and the text with a # where they stood. */
function daysOf(raw: string): [Figure[], string] {
  const figures: Figure[] = [], n = (s: string | undefined): number | null => (s === undefined ? null : Number(s)), month = (s: string): number => MONTHS.indexOf(s.slice(0, 3).toLowerCase()) + 1;
  const push = (d1: string | undefined, d2: string | undefined, m: string, y: string | undefined, led: string): string => { for (const d of d2 === undefined ? [d1] : [d1, d2]) figures.push({ is: 'day', day: n(d), month: month(m), year: n(y), led }); return ' # '; };
  let text = raw.replace(/\b(\d{4})-(\d{2})-(\d{2})\b/g, (_, y: string, m: string, d: string, at: number) => { figures.push({ is: 'day', day: Number(d), month: Number(m), year: Number(y), led: raw.slice(0, at) }); return ' # '; });
  // "+61 may support" has no day in it.
  text = text.replace(DAYS[0]!, (it, d1: string, d2: string | undefined, m: string, y: string | undefined, at: number, all: string) => (m === 'may' ? it : push(d1, d2, m, y, all.slice(0, at))));
  text = text.replace(DAYS[1]!, (_, m: string, d1: string, d2: string | undefined, y: string | undefined, at: number, all: string) => push(d1, d2, m, y, all.slice(0, at)));
  // "may" and "march" are words as well. At the start of a sentence nobody can tell, so there the checker looks for the word in the items.
  text = text.replace(DAYS[2]!, (all, m: string, y: string | undefined, at: number) => ((/^(?:may|march|mar|dec|jan|sep)$/.test(m) || (/^(?:May|March)$/.test(m) && /(?:^|[.!?:;]\s*)$/.test(text.slice(0, at)))) && y === undefined ? all : push(undefined, undefined, m, y, text.slice(0, at))));
  text = text.replace(WEEKDAY, (_, d: string) => { figures.push({ is: 'weekday', text: d.toLowerCase() }); return ' # '; });
  text = text.replace(CODE, c => { figures.push({ is: 'code', text: c.replace(/ /g, '').toLowerCase() }); return ' # '; });
  text = digits(text).replace(/(?<![\w.,$£€+-])((?:19|20)\d{2})(?![\d%]|[.,]\d| ?(?:thousand|million|billion|trillion|bn|m|k|percent|per cent|points|times|x)\b| (?:shares|sites|stories|people|jobs|employees|workers)\b)/g, (_, y: string) => { figures.push({ is: 'day', day: null, month: null, year: Number(y), led: '' }); return ' # '; });
  return [figures, text];
}
/** Every figure in it, and the text with a # where they stood. */
export function figuresOf(raw: string): { figures: Figure[]; left: string } {
  const [figures, text] = daysOf(raw), [numbers, left] = numbersOf(text);
  return { figures: [...figures, ...numbers], left };
}

/** Whether one of these is the same figure. `rough` looks at the value and the unit alone, to find what a clause speaks of. */
export function held(f: Figure, known: readonly Figure[], rough = false): boolean {
  return known.some(g => {
    if (f.is === 'number') {
      if (g.is !== 'number' || f.value === '?' || f.value !== g.value || f.unit !== g.unit) return false;
      if (rough) return true;
      if (f.bound !== g.bound && !(f.bound === 'about' && g.bound === null)) return false;
      if (f.noun !== null && ![f.noun, ...f.kind].every(w => g.near.has(w))) return false;
      // "Fell 3.1%" is "-3.1%". A reading below zero keeps its sign, or it would be told as one above.
      return f.sign === g.sign || (f.sign === null && (g.sign === '+' ? !f.falls : f.unit !== '' && f.falls)) || (g.sign === null && f.value === '0');
    }
    if (f.is === 'day') return g.is === 'day' && (f.year === null || f.year === g.year) && (f.month === null || f.month === g.month) && (f.day === null || f.day === g.day);
    return (g.is === 'code' || g.is === 'weekday') && g.is === f.is && g.text === f.text;
  });
}

/** The bare word, where a figure of it follows: "News: -41", "insiders stand at +20". */
const AS_ONE = '(?=:| (?:is|are|stands?|at|weighs?|counts?|gives?|adds?|reads?|scores?) (?:at |for )?[+-]?\\d)';
/** What a figure can be the figure of. Two in one group are the same thing to a reader. */
const MEASURES: [string, string][] = [
  ['guidance', '(?:(?:revenue|sales|earnings|profit|income|margin|growth) )?(?:guidance|outlook|forecasts?)|expect(?:s|ed|ation|ations)?'], ['tax', 'income tax(?:es)?|tax(?:es)?'], ['revenue', 'revenues?|(?:net |total )?sales|turnover|bookings'], ['eps', '(?:diluted |basic )?earnings per share|eps|per share'], ['operating', 'operating (?:income|profit|loss|earnings)'], ['net', 'net (?:income|profit|loss|earnings)'], ['income', 'income|earnings|profits?|loss(?:es)?'], ['margin', 'margins?'], ['costs', 'costs?|expenses?|spending|charges?'], ['dividend', 'dividends?'], ['buyback', 'buy-?backs?|repurchases?'],
  ['debt', 'debt|borrowings?|loans?|notes'], ['cash', 'cash(?: flow)?'], ['orders', 'orders?|backlog'], ['all', 'all shares'], ['price', '(?:share |stock )?prices?|(?:market )?reaction|(?:shares?|stock|coins?|tokens?)(?= (?:have |has |had )?(?:rose|risen|fell|fallen|gained|lost|moved|dropped|declined|climbed|jumped|slid|added|shed|went|are|is|were|was) )'], ['jobs', 'jobs|employees|workforce|payrolls?|staff'], ['unemployment', 'unemployment(?: rate)?'], ['inflation', 'inflation|cpi|consumer prices|(?:consumer )?price index'], ['rates', '(?:interest |policy |funds )?rates?'], ['gdp', 'gdp|gross domestic product|economy'],
  ['news', `news sentiment|news${AS_ONE}`], ['sector', "sector(?:'s)? sentiment|sector(?=:)"], ['others', "(?:others of )?(?:its|the|their) sector(?!(?:'s)? sentiment)|(?:its|the) (?:peers|competitors)"], ['momentum', '(?:news )?momentum'], ['insiders', `insider confidence|insiders?${AS_ONE}`], ['events', `event outlook|events?${AS_ONE}`], ['volume', 'volume|traded'], ['overall', 'overall reading'], ['opportunity', 'opportunity'], ['evidence', '(?:amount of )?evidence'], ['fear', 'fear and greed(?: index)?'],
];
const MEASURE = new RegExp(`\\b(?:${MEASURES.map(([, re]) => `(${re})`).join('|')})\\b`, 'gi');
interface Measure { is: string; at: number }
export const measuresIn = (text: string): Measure[] => [...text.matchAll(MEASURE)].map(m => ({ is: MEASURES[m.slice(1).findIndex(Boolean)]![0], at: m.index }));
/** The measure that what stands from `at` to `end` belongs to: the one after "a 12% rise in", else the last one before it, else the next. */
export function measureOf(text: string, measures: readonly Measure[], at: number, end: number): string | null {
  const rest = text.slice(end), stop = end + (/[;]|[.,](?= |$)|\s(?:and|but|while)\s/.exec(rest)?.index ?? rest.length), before = measures.filter(m => m.at < at).at(-1), after = measures.find(m => m.at >= end && m.at < stop);
  const joined = after !== undefined && /\b(?:in|of|to|for|by) (?:[\w'-]+ ){0,3}$|^ ?(?:the |its )?(?:usual |normal )?$/.test(text.slice(end, after.at));
  return (after !== undefined && (before === undefined || joined) ? after : before ?? measures[0])?.is ?? null;
}
/** "revenue 12%": each figure with the measure it belongs to. */
export function pairsOf(raw: string): string[] {
  const text = digits(daysOf(raw)[1]), measures = measuresIn(text), [numbers] = numbersOf(text);
  return measures.length ? numbers.filter(f => f.noun === null && f.among === null).map(f => `${measureOf(text, measures, f.at, f.end)!} ${f.value}${f.unit}`) : [];
}

export const keyOf = (f: Num): string => `${f.sign === '-' ? '-' : ''}${f.value}`;
/** "From +12 to -41", and "38.5%, compared with 41.2%", as earlier and later. */
export function movesOf(raw: string): { said: [string, string][]; seen: [string, string][] } {
  const text = digits(daysOf(raw)[1]), [numbers] = numbersOf(text), said: [string, string][] = [], seen: [string, string][] = [], key = keyOf;
  for (const [k, b] of numbers.entries()) {
    const a = numbers[k - 1];
    if (a === undefined || (a.unit !== b.unit && a.unit !== '')) continue;
    const between = text.slice(a.end, b.at).trim();
    if (/^to$/i.test(between) && /\bfrom(?: about| around)?$/i.test(text.slice(0, a.at).trim())) said.push([key(a), key(b)]);
    else if (/^,? ?(?:up |down )?(?:compared (?:with|to)|against|versus|vs\.?|from|after|than)$/i.test(between)) seen.push([key(b), key(a)]);
  }
  return { said, seen: [...said, ...seen] };
}
