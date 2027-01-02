// What a sentence of an article says, piece by piece (INT-072): its figures, times, measures and words for a way, each with the place where it stands. The
// checker holds these against the facts the sentence names. Pure; nothing is rounded, and what cannot be read as one of these stays in `left`.
import { formatDecimal, parseDecimal } from '@pentad/core/decimal';
import { type Ago, type Of, type Way } from './facts.ts';
import { MONTHS, NTH, WEEKDAYS } from '../official/words.ts';

interface At { at: number; end: number }
export interface Num extends At { is: 'num'; value: string; unit: string; below: boolean; noun: string | null; /** What stands right before it. */ cue: 'from' | 'to' | 'by' | 'than' | null; loose: boolean }
export interface When extends At { is: 'when'; y: string | null; m: number | null; d: number | null; q: number | null; weekday: string | null }
export type Token = Num | When | (At & ({ is: 'ago'; ago: Ago } | { is: 'of'; of: Of } | { is: 'way'; way: Way; word: string } | { is: 'grew'; below: boolean } | { is: 'peak'; way: 'high' | 'low'; since: boolean } | { is: 'clock'; clock: string } | { is: 'basis'; basis: '12 months' | 'a year' } | { is: 'run' } | { /** Yields without saying which. */ is: 'yields'; term: 'short' | 'long' | null }));
export type Of1<K extends Token['is']> = Extract<Token, { is: K }>;

const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'], TENS = ['twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const ORDINAL = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth', 'eleventh', 'twelfth'];
const POWER: Record<string, number> = { thousand: 3, k: 3, million: 6, m: 6, billion: 9, bn: 9, trillion: 12 };
const MONTH = `(${MONTHS.join('|')})`, YEAR = '(?:,? ((?:19|20)\\d\\d)(?!\\d))?', WEEKDAY = `(${WEEKDAYS.join('|')})`;

/** Words for what is measured. The first that fits is taken, so the narrower ones stand first. Every word here is one the newsroom may use. */
const MEASURES: [Of, string][] = [
  ['y3m', '(?:3|three)-month (?:Treasury |bill |government )*(?:yield|bill|debt|rate)s?|(?:3|three)-month(?= (?:was|stood|rose|fell|at)\\b)'], ['y2', '(?:2|two)-year(?: (?:Treasury |note |government )*(?:yield|note|debt|rate)s?)?(?! (?:high|low|run|average))'],
  ['y10', '(?:10|ten)-year(?: (?:Treasury |note |government )*(?:yield|note|debt|rate)s?)?(?! (?:high|low|run|average))'], ['y30', '(?:30|thirty)-year(?: (?:Treasury |bond |government )*(?:yield|bond|debt|rate)s?)?(?! (?:high|low|run|average))'],
  ['gap', 'gap|difference'],
  ['fed', "interest[- ]rate decisions?|(?:rate|policy) decisions?|(?:Federal Reserve|Fed|Federal Open Market Committee)(?:'s)?(?: next)?(?: (?:meeting|decision))?"],
  ['unemployment', 'unemployment(?: rate)?|jobless rate'], ['inflation', "inflation(?: rate)?|consumer prices|(?<!spending and )prices"], ['spending', "(?:personal )?(?:income|spending)(?: and (?:outlays|prices|spending|income))*"], ['trade', 'trade(?: (?:figures?|balance|in goods and services))?'],
  ['jobs', '(?:non-?farm )?payrolls?|jobs?(?: (?:growth|gains?|figures?|report))?|employment'],
  ['growth', 'gross domestic product|GDP|economic (?:growth|output)|growth|economy|output'],
];
const UP = 'rose|risen|rises?|rising|increas(?:e|es|ed|ing)|higher|up|climb(?:s|ed|ing)?|more|faster|above|widen(?:s|ed|ing)?|wider|added', DOWN = 'fell|fallen|falls?|falling|declin(?:e|es|ed|ing)|decreas(?:e|es|ed|ing)|lower|lowered|down|drop(?:s|ped|ping)?|fewer|less|slow(?:er|ed|s|ing)?|below|narrow(?:s|ed|ing|er)?|slipp?(?:s|ed|ing)?|eas(?:e|es|ed|ing)', SAME = 'unchanged|the same(?! (?:month|quarter|week|day|time|period|one)\\b)|no change|did not change|flat|steady';
const AGO_WORD: Record<string, Ago> = { day: 'day', week: 'week', month: 'month', quarter: 'quarter', year: 'year' };
const NOUNS = 'months?|weeks?|days?|years?|quarters?|people|persons?|jobs|times|figures?|releases?|yields?|announcements?|events?';
const LOOSE = /\b(?:about|around|nearly|almost|roughly|some|over|under|more than|less than|fewer than|at least|at most|up to|as (?:much|many|high|low) as|close to|just)\s*$/i;

/** Takes what fits out of the text, one after another, and leaves room of the same length, so that every place stays the place. */
export function scan(raw: string): { tokens: Token[]; left: string } {
  const tokens: Token[] = [];
  let text = raw;
  const take = (source: string, make: (m: RegExpExecArray, at: At) => Token | Token[] | null, flags = 'gi'): void => {
    text = text.replace(new RegExp(source, flags), (...all) => {
      const groups = all.slice(0, all.findIndex(x => typeof x === 'number')) as string[], at = all.find(x => typeof x === 'number') as number, got = make(groups as unknown as RegExpExecArray, { at, end: at + groups[0]!.length });
      if (got === null) return groups[0]!;
      const made = [got].flat(), to = Math.max(...made.map(t => t.end)) - at;
      tokens.push(...made);
      return '\u00a7'.repeat(to) + groups[0]!.slice(to); // what is counted stays: "jobs" is a measure as well
    });
  };
  const when = (at: At, over: Partial<When>): When => ({ is: 'when', y: null, m: null, d: null, q: null, weekday: null, ...at, ...over }), month = (s: string): number => MONTHS.findIndex(m => m.toLowerCase() === s.toLowerCase()) + 1;

  take('(?<![\\w-])(?:in|over|for) (?:the )?(?:12|twelve) months\\b(?: to\\b)?|\\b(?:12|twelve)-month\\b|\\bannual(?= inflation)', (_, at) => ({ is: 'basis', basis: '12 months', ...at }));
  take('\\b(?:at )?an? annual(?:ised)? rate(?: of)?\\b|\\bannualised\\b', (_, at) => ({ is: 'basis', basis: 'a year', ...at }));
  // One gap is worked out for us, the one between two years and ten. Any other stays a word about the yields it names.
  take('\\b(?:the )?(?:gap|difference) between (?:the )?(?:yields on )?(?:the )?(?:(?:2|two)-year and (?:the )?(?:10|ten)-year|(?:10|ten)-year and (?:the )?(?:2|two)-year)(?: (?:Treasury |US )*(?:yield|note)s?)?\\b', (_, at) => ({ is: 'of', of: 'gap', ...at }));
  for (const [of, source] of MEASURES.slice(0, 4)) take(`\\b(?:${source})\\b`, (_, at) => ({ is: 'of', of, ...at }));
  // "For the first quarter of 2027" is a time, and no row of quarters.
  take(`\\bfor (?:the )?(?!\\w+ quarter of (?:19|20)\\d\\d)(${ORDINAL.join('|')}) (?:straight |consecutive )?(month|quarter|week|day|year)(?: in a row| running)?\\b`, ([, nth, noun], at) => [{ is: 'num', value: String(ORDINAL.indexOf(nth!.toLowerCase()) + 1), unit: '', below: false, noun: noun!.toLowerCase(), cue: null, loose: false, ...at }, { is: 'run', ...at }]);
  take('\\bin a row\\b|\\b(?:straight|consecutive|running)\\b', (_, at) => ({ is: 'run', ...at }));
  take('\\b(?:12|twelve) months (?:earlier|before|ago)\\b', (_, at) => ({ is: 'ago', ago: 'year', ...at }));
  take('\\b(?:a|one|the) (day|week|month|quarter|year) (?:earlier|before)\\b|\\b(?:the )?(?:previous|prior|preceding) (day|week|month|quarter|year)\\b|\\b(?:on|over|in|during|for) (?:the|a|one) (day|week|month|quarter|year)\\b(?! (?:of|ahead|from|that|when|in which|to))|\\b(day|week|month|quarter|year)-on-\\4\\b', ([, a, b, c, d], at) => ({ is: 'ago', ago: AGO_WORD[(a ?? b ?? c ?? d)!.toLowerCase()]!, ...at }));
  take(`\\b(?:${WEEKDAY},? )?(\\d{1,2})(?:st|nd|rd|th)?(?: (?:and|to|or) |-)(\\d{1,2})(?:st|nd|rd|th)? ${MONTH}\\b${YEAR}`, ([, , a, b, m, y], at) => [a!, b!].map(d => when(at, { d: Number(d), m: month(m!), y: y ?? null })));
  take(`\\b(?:${WEEKDAY},? )?(\\d{1,2})(?:st|nd|rd|th)? (?:of )?${MONTH}\\b${YEAR}`, ([, w, d, m, y], at) => when(at, { weekday: w ?? null, d: Number(d), m: month(m!), y: y ?? null }));
  take(`\\b${MONTH} (\\d{1,2})(?:st|nd|rd|th)?(?![\\d,.]*\\d)${YEAR}`, ([, m, d, y], at) => when(at, { d: Number(d), m: month(m!), y: y ?? null }));
  take(`\\b${MONTH}\\b${YEAR}`, ([, m, y], at) => when(at, { m: month(m!), y: y ?? null }), 'g');
  take(`\\b(?:the )?(${NTH.join('|')}) quarter\\b(?: of ((?:19|20)\\d\\d))?|\\bQ([1-4])(?: ((?:19|20)\\d\\d))?\\b`, ([, nth, y, q, y2], at) => when(at, { q: nth ? NTH.indexOf(nth.toLowerCase()) + 1 : Number(q), y: y ?? y2 ?? null }));
  take(`\\b${WEEKDAY}\\b`, ([, w], at) => when(at, { weekday: w! }), 'g');
  take('\\b(\\d{1,2}):(\\d\\d)\\b', ([, h, m], at) => ({ is: 'clock', clock: `${h!.padStart(2, '0')}:${m!}`, ...at }));
  take('\\b(\\d{1,2}) ?(am|pm)\\b', ([, h, half], at) => ({ is: 'clock', clock: `${String((Number(h) % 12) + (half!.toLowerCase() === 'pm' ? 12 : 0)).padStart(2, '0')}:00`, ...at }));
  take('(?<![\\w.,$\u00a3\u20ac])((?:19|20)\\d\\d)(?![\\d%]|[.,]\\d| (?:jobs|shares|people|million|billion|thousand)\\b)', ([, y], at) => when(at, { y: y! }));

  take(`(?<![\\w.,])([+-]?)([$])?(\\d{1,3}(?:,\\d{3})+(?!\\d)|\\d+)(\\.\\d+)?(?:[ -]?(thousand|million|billion|trillion|bn|k|m)\\b)?(?: ?(%|per ?cent\\b|percentage points?\\b|cents\\b|dollars?\\b))?(?:( (?:\\w+ )?)(${NOUNS})\\b)?`, (m, at) => {
    const [all, sign, money, whole, part, scale, unit, between, noun] = m as unknown as [string, string, ...(string | undefined)[]], kind = money ? '$' : !unit ? '' : /^(?:%|per)/i.test(unit) && !/point/i.test(unit) ? '%' : /point/i.test(unit) ? 'pp' : unit.toLowerCase().startsWith('dollar') ? '$' : 'cents';
    let value = '?';
    try { value = formatDecimal(parseDecimal(`${whole!.replace(/,/g, '')}${part ?? ''}`) * 10n ** BigInt(scale ? POWER[scale.toLowerCase()]! : 0)); } catch { /* longer than any figure of ours: equal to none */ }
    const end = endOf(at, all, between, noun), before = raw.slice(0, at.at);
    return { is: 'num', value, unit: kind, below: sign === '-', noun: noun ? singular(noun) : null, cue: cueOf(before), loose: LOOSE.test(before), at: at.at, end };
  });
  take(`\\b(?:(${TENS.join('|')})(?:-(${ONES.slice(1, 10).join('|')}))?|(${ONES.join('|')}))\\b(?:( (?:\\w+ )?)(${NOUNS})\\b)?`, (m, at) => {
    const [all, tens, ones, small, between, noun] = m as unknown as (string | undefined)[], before = raw.slice(0, at.at);
    if (small?.toLowerCase() === 'one') return null; // "one of them" counts nothing; "one month" has to stand on the line in words
    const n = small ? ONES.indexOf(small.toLowerCase()) : 20 + 10 * TENS.indexOf(tens!.toLowerCase()) + (ones ? ONES.indexOf(ones.toLowerCase()) : 0);
    return { is: 'num', value: String(n), unit: '', below: false, noun: noun ? singular(noun) : null, cue: cueOf(before), loose: LOOSE.test(before), at: at.at, end: endOf(at, all!, between, noun) };
  });
  for (const [of, source] of MEASURES.slice(4)) take(`\\b(?:${source})(?![\\w-])`, (m, at) => ({ is: 'of', of, ...at }));
  take('\\b(?:grew|grow(?:s|n|ing)?|expand(?:s|ed|ing)?)\\b', (_, at) => ({ is: 'grew', below: false, ...at }));
  take('\\b(?:shrank|shrunk|shrinks?|shrinking|contract(?:s|ed|ing)|lost|losing)\\b', (_, at) => ({ is: 'grew', below: true, ...at }));
  take('\\b(?:(short|long)(?:er)?-term )?(?:(?:US|Treasury|government) )*(?:yields|borrowing costs)\\b', ([, term], at) => ({ is: 'yields', term: (term?.toLowerCase() as 'short' | 'long' | undefined) ?? null, ...at }));
  take('\\b(?:the )?(highest|lowest|peak|high|low)\\b((?: (?:reading|level|rate|figure|number|\u00a7+))? since\\b)?', ([, w, since], at) => ({ is: 'peak', way: /^(?:highest|peak|high)$/i.test(w!) ? 'high' : 'low', since: since !== undefined, ...at }));
  for (const [way, source] of [['up', UP], ['down', DOWN], ['same', SAME]] as const) take(`\\b(?:${source})\\b(?! to date\\b)`, ([w], at) => ({ is: 'way', way, word: w.toLowerCase(), ...at }));
  tokens.sort((a, b) => a.at - b.at);
  // "From 0.41 to 0.43 percentage points": the unit holds for both.
  tokens.forEach((t, k) => { const next = tokens[k + 1]; if (t.is === 'num' && next?.is === 'num' && t.unit === '' && t.noun === null && next.noun === null && /^ (?:to|and|or) $/.test(raw.slice(t.end, next.at))) t.unit = next.unit; });
  return { tokens, left: text.replace(/\u00a7/g, ' ') };
}
/** A figure ends where its unit does. A word between it and what is counted ("43,000 more jobs") stays, to be read like any other. */
const endOf = (at: At, all: string, between: string | undefined, noun: string | undefined): number => (noun ? at.at + all.length - noun.length - (between!.trim() ? between!.length : 0) : at.end);
const singular = (w: string): string => w.toLowerCase().replace(/^(?:people|persons?)$/, 'person').replace(/s$/, '');
function cueOf(before: string): Num['cue'] {
  const t = before.trimEnd();
  if (/\bfrom$/i.test(t)) return 'from';
  if (/\b(?:than|against|after|compared (?:with|to)|above|below)$/i.test(t)) return 'than';
  if (/\bto$/i.test(t)) return 'to';
  return new RegExp(`\\b(?:by|${UP}|${DOWN})$`, 'i').test(t) && !/\b(?:above|below|added)$/i.test(t) ? 'by' : null;
}
/** Where a sentence begins to speak of something else. The places stay those of the sentence, and what was read as one thing stays one. */
export function pieces(text: string, tokens: readonly Token[] = []): At[] {
  const out: At[] = [];
  let at = 0;
  for (const m of text.matchAll(/[,;:](?= )| (?:and|but|while|whereas|with)(?= )/g)) { if (tokens.some(t => t.at <= m.index && m.index < t.end)) continue; if (m.index > at) out.push({ at, end: m.index }); at = m.index + m[0].length; }
  return [...out, { at, end: text.length }];
}
