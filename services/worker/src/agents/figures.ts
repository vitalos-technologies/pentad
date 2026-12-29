// Finds every figure and date in a piece of text, so an answer can be compared with its sheet (AGT-021, AGT-022). The
// same reading is used on both sides. When in doubt it reports a figure: a wrong "not on the sheet" costs one verdict, a
// missed one puts an invented number in front of the Owner.

/** 'mixed' is a clause that says both, or says "not": it supports nothing and is supported by nothing. */
export type Direction = 'up' | 'down' | 'mixed' | null;

export interface Figure {
  /** As written, for the reject reason. */
  text: string;
  /** Value and unit in one normal form: "$1,240 million" and "$1.24 billion" are the same key. */
  key: string;
  /** From the sign and the words of its clause. */
  direction: Direction;
  /** Which clause it is in, so the figures of one clause can be read together, and what that clause and its sentence say. */
  clause: number;
  clauseText: string;
  sentence: string;
  /** An amount below zero on the sheet ("−$310 million"), or one the answer calls negative right beside it. */
  negative: boolean;
  /** It is said to have moved to or from this figure: "crashed to $1.24 billion". */
  moved: boolean;
  /** "over", "nearly", "less than": a figure said with one is not the bare figure. */
  qualifier: string;
  /** The word after it, singular: a figure in a label counts only with its word ("30 days"). */
  next: string;
}

export interface DateMention { text: string; year?: number; month?: number; day?: number; quarter?: number; half?: number; weekday?: number; /** "next week": only the same words support it. */ said?: string }

export interface Scan {
  figures: Figure[];
  dates: DateMention[];
  /** Names with digits in them and words that stand for a figure: "8-k", "h100", "double". */
  words: { word: string; /** With its capitals. */ written: string; sentence: string }[];
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MONTH = '(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sept?(?:ember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\\b\\.?';
const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const ORDINALS = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth'];
const SMALL = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const SCALES: Record<string, number> = { hundred: 2, thousand: 3, k: 3, million: 6, mn: 6, m: 6, billion: 9, bn: 9, b: 9, trillion: 12, tn: 12, t: 12 };

const UP = /^(?:up|upward|rose|rises?|risen|rising|grew|grows?|grown|growing|growth|gain(?:s|ed|ing)?|climb(?:s|ed|ing)?|jump(?:s|ed|ing)?|surg(?:e|es|ed|ing)|soar(?:s|ed|ing)?|rall(?:y|ies|ied)|increas(?:e|es|ed|ing)|higher|improv(?:e|es|ed|ing|ement)|expand(?:s|ed|ing)?|expansion|accelerat(?:e|es|ed|ing)|beats?|above|ahead|stronger|better)$/;
const DOWN = /^(?:down|downward|fell|falls?|fallen|falling|drop(?:s|ped|ping)?|declin(?:e|es|ed|ing)|decreas(?:e|es|ed|ing)|lower|shrank|shrinks?|shrunk|shrinking|lost|los(?:e|es|ing)|loss|losses|slid|slides?|slip(?:s|ped)?|slump(?:s|ed)?|dip(?:s|ped)?|plummet(?:s|ed)?|collaps(?:e|es|ed)|contract(?:s|ed|ion)|negative|minus|deficits?|plung(?:e|es|ed)|tumbl(?:e|es|ed)|sank|sinks?|miss(?:es|ed)?|below|behind|weaker|worse|slow(?:s|ed|er|ing)?|eas(?:es|ed|ing)|cool(?:s|ed|ing)?)$/;
const NOT = /^(?:not|no|never|none|nor|neither|without|cannot|hardly|barely|scarcely|fail(?:s|ed)?|unlike|instead|rather|denie[sd]|false|untrue|could|may|might|would|should|will|if|expected|forecasts?|halt(?:s|ed)?|end(?:s|ed|ing)?|stop(?:s|ped)?|paus(?:es|ed)|stall(?:s|ed)?|revers(?:al|es|ed)|snapp?(?:s|ed)?|eras(?:es|ed)|wip(?:es|ed)|.*n't)$/;
/** Right before an amount, these make it a negative one. "From a loss to $310 million" does not. */
const NEGATIVE = /\b(?:negative|minus|loss|losses|deficit)(?: (?:of|at|was|is|were|totall?ed))?\s*$/i;
/** Where one statement ends and the next begins. A comma inside a number is not one. */
const BREAK = /[.;:!?()](?!\d)|,(?!\d)| - |\b(?:and|but|or|while|whereas|although|though|despite|as|after|before|with|when|because|since|even|amid|versus|against|which)\b/gi;
const QUALIFIER = /\b(over|under|above|below|nearly|almost|about|around|roughly|approximately|some|(?:more|less|fewer|greater|higher|lower) than|at least|at most|up to|as much as|as many as|close to|just|only)(?: an?)?\s*$/i;

const SCALE_WORDS = 'hundred|thousand|million|billion|trillion|mn|bn|tn|[kmbt]', UNIT_WORDS = 'percentage points?|basis points?|per ?cent|pct|points?|pts|pp|bps|times|x|dollars?|euros?|pounds?';
const SCALE = `(?:[ -]?(${SCALE_WORDS})(?![A-Za-z]))?`;
const UNIT = `(?: ?(%)|[ -]?(${UNIT_WORDS})(?![A-Za-z]))?`;
const UNITS: [RegExp, string][] = [
  [/^(%|per ?cent|pct)$/, '%'], [/^(percentage points?|points?|pts|pp)$/, 'pts'], [/^(basis points?|bps)$/, 'bps'],
  [/^(times|x)$/, 'x'], [/^dollars?$/, '$'], [/^euros?$/, '€'], [/^pounds?$/, '£'],
];
const unitOf = (raw: string): string => UNITS.find(([re]) => re.test(raw.toLowerCase()))?.[1] ?? '';

/** Decimal digits and a power of ten to one key: 1240 with 6 and 1.24 with 9 are both "124e7". */
function numberKey(digits: string, power: number): string {
  const [whole = '', fraction = ''] = digits.replace(/,/g, '').split('.');
  const all = (whole + fraction).replace(/^0+/, '');
  const kept = all.replace(/0+$/, '');
  return kept === '' ? '0' : `${kept}e${power - fraction.length + all.length - kept.length}`;
}

const WORD_NUMBER = `(?:${[...SMALL, ...TENS].join('|')})`;
const wordValue = (w: string): number => { const small = SMALL.indexOf(w); return small >= 0 ? small : 20 + 10 * TENS.indexOf(w); };
const singular = (w: string): string => w.toLowerCase().replace(/s$/, '');

/** The text up to and including each stop. */
export const sentences = (text: string): string[] => text.split(/(?<=[.!?])\s+/);

export function scan(source: string): Scan {
  // Same length throughout, so a position in `left` is a position in `text`.
  const text = source.replace(/[\u2212\u2013\u2014]/g, '-').replace(/[\u2018\u2019]/g, "'").replace(/\u00a0/g, ' ');
  let left = text;
  const out: Scan = { figures: [], dates: [], words: [] };

  /** Hands every match to `use` and blanks it, so nothing is read twice. */
  const take = (re: RegExp, use: (m: RegExpMatchArray) => void): void => {
    left = left.replace(re, (...args) => {
      const groups = args.slice(0, args.findIndex(a => typeof a === 'number')) as (string | undefined)[];
      const at = args.find(a => typeof a === 'number') as number;
      const m = Object.assign(groups, { index: at }) as unknown as RegExpMatchArray;
      use(m);
      return '\u0001'.repeat(m[0].length);
    });
  };
  const date = (m: RegExpMatchArray, parts: Omit<DateMention, 'text'>): void => { out.dates.push({ text: m[0], ...parts }); };
  const month = (name: string): number => MONTHS.indexOf(name.slice(0, 3).toLowerCase()) + 1;

  const ends = [...text.matchAll(/[.!?](?=\s|$)/g)].map(m => m.index + 1);
  const sentenceAt = (at: number): string => text.slice(ends.filter(e => e <= at).at(-1) ?? 0, ends.find(e => e > at) ?? text.length);
  const breaks = [...text.matchAll(BREAK)].map(m => [m.index, m.index + m[0].length] as const);
  const figure = (m: RegExpMatchArray, key: string, sign: '+' | '-' | '' = ''): void => {
    const start = m.index!, end = start + m[0].length;
    const clause = breaks.filter(([, to]) => to <= start).length;
    const from = clause ? breaks[clause - 1]![1] : 0;
    const qualifier = QUALIFIER.exec(text.slice(0, start))?.[1]?.toLowerCase() ?? '';
    const lead = text.slice(from, start).replace(new RegExp(`${qualifier}\\s*$`, 'i'), ' ');
    const clauseText = `${lead} ${text.slice(end, breaks[clause]?.[0] ?? text.length)}`;
    const words = clauseText.toLowerCase().split(/[^a-z']+/);
    const up = sign === '+' || words.some(w => UP.test(w)), down = sign === '-' || words.some(w => DOWN.test(w));
    const direction = (up && down) || words.some(w => NOT.test(w)) ? 'mixed' : up ? 'up' : down ? 'down' : null;
    const amount = /^\S* [$£€¥]/.test(key);
    const negative = amount && (sign === '-' || NEGATIVE.test(text.slice(from, start)));
    const moved = /\b(?:to|from)\s*$/i.test(text.slice(from, start));
    const next = /^[\s-]*([A-Za-z]+)/.exec(text.slice(end))?.[1] ?? '';
    out.figures.push({ text: m[0].trim(), key, direction, clause, clauseText, sentence: sentenceAt(start), negative, moved, qualifier, next: singular(next) });
  };

  // Dates and periods first, or "Q3 2026" would read as two figures.
  take(/\b(\d{4})-(\d{2})-(\d{2})(?:T[\d:.]+Z?)?(?!\d)/g, m => date(m, { year: +m[1]!, month: +m[2]!, day: +m[3]! }));
  take(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)? (?:of )?${MONTH}(?:,? (\\d{4})\\b)?`, 'g'), m => date(m, { day: +m[1]!, month: month(m[2]!), ...(m[3] ? { year: +m[3] } : {}) }));
  take(new RegExp(`\\b${MONTH} (\\d{4})\\b(?!%)`, 'g'), m => date(m, { month: month(m[1]!), year: +m[2]! }));
  take(new RegExp(`\\b${MONTH} (\\d{1,2})(?:st|nd|rd|th)?\\b(?![%.,]?\\d|%| (?:per|m|b|t)[a-z]*illion|:)(?:,? (\\d{4})\\b)?`, 'g'), m => date(m, { month: month(m[1]!), day: +m[2]!, ...(m[3] ? { year: +m[3] } : {}) }));
  const ofYear = "(?:,? (?:of )?(?:FY ?|fiscal )?(\\d{4})\\b)?";
  take(new RegExp(`\\b([QH])([1-4])\\b${ofYear}`, 'g'), m => date(m, { [m[1] === 'Q' ? 'quarter' : 'half']: +m[2]!, ...(m[3] ? { year: +m[3] } : {}) }));
  take(new RegExp(`\\b(first|second|third|fourth)[ -](?:fiscal[ -])?(quarter|half)\\b${ofYear}`, 'gi'), m =>
    date(m, { [m[2]!.toLowerCase()]: ORDINALS.indexOf(m[1]!.toLowerCase()) + 1, ...(m[3] ? { year: +m[3] } : {}) }));
  take(/\bFY ?'?(\d{4}|\d{2})\b/gi, m => date(m, { year: m[1]!.length === 2 ? 2000 + +m[1]! : +m[1]! }));
  // "may" and "march" alone are words; after "in" or "since" they are months.
  take(new RegExp(`(?<=\\b(?:[Ii]n|[Bb]y|[Ss]ince|[Uu]ntil|[Ff]rom|[Oo]n|of|[Nn]ext|[Ll]ast|[Ee]arly|[Ll]ate|[Mm]id|[Bb]efore|[Aa]fter|through)[ -])${MONTH}`, 'g'), m => date(m, { month: month(m[1]!) }));
  take(/\b(?:January|February|April|June|July|August|September|October|November|December)\b/g, m => date(m, { month: month(m[0]) }));
  take(new RegExp(`\\b(${DAYS.join('|')})s?\\b`, 'gi'), m => date(m, { weekday: DAYS.indexOf(m[1]!.toLowerCase()) }));
  // A bare year needs a word that makes it one: "in 2026", "2026 results". "It cut 2026 jobs" is a figure.
  const YEAR = '(?<![\\d.,$£€¥+-])(19\\d{2}|20\\d{2})(?![\\d%]|[.,]\\d|[A-Za-z])';
  take(new RegExp(`${YEAR}(?=[ -](?:results?|guidance|earnings|revenue|sales|outlook|forecasts?|profits?|targets?|estimates?|growth|margins?|budget|fiscal|financial|annual|report)\\b)`, 'g'), m => date(m, { year: +m[1]! }));
  take(new RegExp(`(?<=\\b(?:[Ii]n|[Dd]uring|[Ss]ince|[Uu]ntil|[Tt]hrough|[Ff]iscal|[Yy]ear|[Ee]arly|[Ll]ate|[Mm]id|of|for|by|from|before|after|to)[ -])${YEAR}(?!${SCALE.slice(0, -1)}| ?%|[ -](?!(?:is|was|has|its|as|this|versus|across)\\b)[a-z]+s\\b)`, 'g'), m => date(m, { year: +m[1]! }));

  take(/\b(?:today|tonight|tomorrow|yesterday|weekend|(?:next|last|this|past|coming|previous|current) (?:week|month|quarter|half|(?:fiscal |financial )?year)|Christmas|Easter|Thanksgiving|New Year(?:'s)?)\b/gi, m => date(m, { said: m[0].toLowerCase() }));

  const word = (m: RegExpMatchArray): void => { out.words.push({ word: m[0].toLowerCase(), written: m[0], sentence: sentenceAt(m.index!) }); };
  take(/\b(?:8-K|10-K|10-Q|6-K|20-F|40-F)\b/gi, word);
  take(/\b(?=[A-Za-z]*\d)[A-Za-z][A-Za-z0-9]*(?:-\d+)?(?:%|\b)/g, word); // "H100", "B2B"

  take(new RegExp(`(?<![A-Za-z0-9.])([+-](?=[$£€¥\\d.]))?(?:US)?([$£€¥])?([+-](?=[\\d.]))?(\\d{1,3}(?:,\\d{3})+(?:\\.\\d+)?(?![\\d])|\\d+(?:\\.\\d+)?|\\.\\d+)${SCALE}${UNIT}([A-Za-z][A-Za-z0-9]*)?`, 'gi'), m => {
    const [, sign1, currency, sign2, digits, scale, percent, named, tail] = m;
    // A hyphen after a digit is a range, not a minus sign.
    const sign = /[\d%]$/.test(text.slice(0, m.index)) ? '' : ((sign1 ?? sign2 ?? '') as '+' | '-' | '');
    const suffix = tail?.toLowerCase() ?? '';
    const unit = [currency ?? '', unitOf(percent ?? named ?? ''), /^(st|nd|rd|th)$/.test(suffix) ? 'ordinal' : suffix];
    figure(m, `${numberKey(digits!, scale ? SCALES[scale.toLowerCase()]! : 0)} ${[...new Set(unit)].join('')}`, sign);
  });

  // Figures written as words.
  take(/\bone(?=[ -](?:of|time|off)\b)/gi, () => undefined);
  take(new RegExp(`(?<![A-Za-z])((?:${WORD_NUMBER}|hundred)(?:[ -](?:and )?(?:${WORD_NUMBER}|hundred))*)${SCALE}${UNIT}(?![A-Za-z])`, 'gi'), m => {
    let n = 0;
    for (const w of m[1]!.toLowerCase().split(/[ -]/)) if (w === 'hundred') n = (n || 1) * 100; else if (w !== 'and') n += wordValue(w);
    figure(m, `${numberKey(String(n), m[2] ? SCALES[m[2].toLowerCase()]! : 0)} ${unitOf(m[3] ?? m[4] ?? '')}`);
  });
  take(new RegExp(`\\b(${ORDINALS.slice(1).join('|')})\\b`, 'gi'), m => figure(m, `${numberKey(String(ORDINALS.indexOf(m[1]!.toLowerCase()) + 1), 0)} ordinal`));
  const multiple: [RegExp, string][] = [
    [/\b(?:doubl(?:e|es|ed|ing)|twofold|twice)\b/gi, 'double'], [/\b(?:tripl(?:e|es|ed|ing)|threefold|thrice)\b/gi, 'triple'],
    [/\b(?:quadrupl(?:e|es|ed|ing)|fourfold)\b/gi, 'quadruple'], [/\b(?:half|halv(?:e|es|ed|ing))\b/gi, 'half'],
    [/\b(?:quintupl|sextupl|septupl|octupl)(?:e|es|ed|ing)\b/gi, ''], [new RegExp(`\\b(?:${WORD_NUMBER}|hundred)fold\\b`, 'gi'), ''],
    [/\ba quarter of (?=its|the|all|total|revenue|sales|profit)/gi, 'a quarter of'],
    [/\b(?:dozen|hundred|thousand|million|billion|trillion)s?\b/gi, ''],
  ];
  for (const [re, name] of multiple) take(re, m => { out.words.push({ word: name || singular(m[0]), written: m[0], sentence: sentenceAt(m.index!) }); });

  // Anything numeric that no rule above understood: a stray digit, or a digit that is not 0 to 9.
  for (const m of left.matchAll(/\p{N}+/gu)) out.figures.push({ text: m[0], key: `unread ${m[0]}`, direction: null, clause: 0, clauseText: '', sentence: '', negative: false, moved: false, qualifier: '', next: '' });
  return out;
}

const CURRENCIES = new Set(Intl.supportedValuesOf('currency'));
/**
 * Whether a word with digits is a name, like "H100" or "8-K", and not a figure stuck to letters, like "SEK900m", "x10" or
 * "about900". A name is capitals and digits, with no scale after the digits and no "X" or currency code before them.
 */
export const isName = (written: string): boolean => /^(?:\d{1,2}-[KQF]|[A-Z][A-Z0-9]*(?:-\d+)?)$/.test(written) && /\d/.test(written)
  && !/(?:\d(?:M|MN|BN|K|T|TN)|\d\dB)$/.test(written) && !/^(?:X|US|RS)\d/.test(written) && !(/^[A-Z]{3,}\d/.test(written) && CURRENCIES.has(written.slice(0, 3)));

/** What makes the number before it an amount: a scale, a unit or a sign, however much space there is between. */
const AMOUNT_AFTER = new RegExp(`^(?:[\\p{L}\\p{N}\\p{Pd}\\u2212]|[.,]\\d|\\s*[%\u2030\u2031\\p{Sc}]|\\s*\\p{Pd}?\\s*(?:${SCALE_WORDS}|${UNIT_WORDS}|per[\\s\\p{Pd}]*cent|cents?|yen|fold|(?:per|a|each) share)(?![A-Za-z]))`, 'iu');
const AMOUNT_BEFORE = /(?:[\p{L}\p{N}\p{Pd}.,]|[\p{Sc}+\u2212]\s*|(?<![A-Za-z])(?:x|plus|minus)\s*)$/iu;
const isCode = (word: string | undefined): boolean => word !== undefined && CURRENCIES.has(word);
/** Whether a listed name ("iPhone 17") stands between `before` and `after` as a name: nothing beside it makes its number an amount. */
export const standsAsName = (before: string, after: string): boolean => !AMOUNT_BEFORE.test(before) && !AMOUNT_AFTER.test(after)
  && !isCode(/([A-Z]{3})\s*$/.exec(before)?.[1]) && !isCode(/^\s*([A-Z]{3})(?![A-Za-z])/.exec(after)?.[1]);

/** True when `claim` says nothing the other date does not. */
export function sameDate(claim: DateMention, on: DateMention): boolean {
  if (claim.said !== undefined) return on.said === claim.said;
  if (claim.weekday !== undefined) {
    if (on.weekday !== undefined) return on.weekday === claim.weekday;
    return on.year !== undefined && on.month !== undefined && on.day !== undefined && new Date(Date.UTC(on.year, on.month - 1, on.day)).getUTCDay() === claim.weekday;
  }
  return (['year', 'month', 'day', 'quarter', 'half'] as const).every(k => claim[k] === undefined || claim[k] === on[k]);
}

/** One cited item, read for its figures. */
export interface Source {
  /** One scan a field that holds the item's own figures. */
  values: Scan[];
  /** Its label, period and source: a figure there counts only with the word after it. */
  labels: Scan[];
  /** The words that name what it measures. */
  subject: ReadonlySet<string>;
  isNews: boolean;
  /** Counted by code from headlines: about its label, but only as good as the news. "3 times" is its plain 3. */
  counted: boolean;
}

/** Words of a label or a sentence that could name a measure, in one form: "Sales" and "revenue" are the same. */
const EMPTY = new Set(['the', 'and', 'for', 'from', 'with', 'was', 'were', 'has', 'have', 'had', 'its', 'are', 'who', 'that', 'this', 'than', 'over', 'into', 'after', 'against', 'latest', 'last', 'next', 'new', 'quarter', 'year', 'month', 'week', 'day', 'earlier', 'per', 'date', 'change', 'less', 'said', 'say', 'more', 'compared', 'reported', 'according', 'headline', 'company']);
const SAME: Record<string, string> = { sale: 'revenue', sales: 'revenue', eps: 'earning', profit: 'income', profits: 'income' };
export function measures(text: string): Set<string> {
  const words = text.toLowerCase().split(/[^a-z]+/).filter(w => w.length > 2 && !UP.test(w) && !DOWN.test(w)).map(w => SAME[w] ?? singular(w)).filter(w => !EMPTY.has(w));
  return new Set(words);
}
const shares = (a: ReadonlySet<string>, b: ReadonlySet<string>): boolean => [...a].some(w => b.has(w));

/** Says that the news said it, not the company's accounts. "The company reported" is not enough: a planted headline says that. */
export const ATTRIBUTED = /\b(?:according to|reportedly|reported by|headlines?|(?:news|press|media) (?:reports?|items?|coverage|stories|story))\b/i;

/** The same value, unit and wording, whatever way each says it went. */
const sameValue = (claim: Figure, on: Figure): boolean => claim.key === on.key && claim.qualifier === on.qualifier && claim.negative === on.negative;
const sided = (d: Direction): boolean => d === 'up' || d === 'down';

/**
 * Which of an answer's figures its cited items do not support. A figure passes only on one item that has it, when
 *
 * - the answer names what the item measures: "Net income rose 31%" is not supported by revenue's +31%. The clause decides;
 *   a clause that names no measure at all leaves it to the sentence.
 * - the item shows the direction the answer gives it. "+31%" supports "rose 31%" and "+31%", and not "fell 31%", "moved
 *   31%" or "did not rise 31%". A level with no direction ("$1.24 billion") takes one only from beside it: from a supported
 *   figure in the same clause ("rose 31% to $1.24 billion"), or from its own field on the sheet.
 * - an amount below zero has its minus sign, or "negative" or "loss of" right before it.
 * - a figure the item itself takes from the news is still said to come from there.
 * - with `newsNeedsSource`, a count of headlines is said to come from the news. (A headline's own figure is not passed in at all.)
 */
export function unsupported(claims: readonly Figure[], sources: readonly Source[], newsNeedsSource: boolean): Figure[] {
  const known = new Set(sources.filter(s => !s.isNews).flatMap(s => [...s.subject]));
  const about = (c: Figure, s: Source): boolean => {
    const clause = measures(c.clauseText);
    return shares(clause, s.subject) || ((s.isNews || !shares(clause, known)) && shares(measures(c.sentence), s.subject));
  };
  /** What a check took from the news stays news when the manager repeats it. */
  const credited = (c: Figure, on: Figure): boolean => !ATTRIBUTED.test(on.sentence) || ATTRIBUTED.test(c.sentence);
  const same = (c: Figure, on: Figure, s: Source): boolean => sameValue(c, on) || (s.counted && c.key === `${on.key}x` && sameValue({ ...c, key: on.key }, on));
  const usable = (c: Figure): Source[] => sources.filter(s => (!(s.isNews || s.counted) || !newsNeedsSource || ATTRIBUTED.test(c.sentence)) && about(c, s));
  const passed = claims.filter(c => c.direction !== 'mixed' && (
    usable(c).some(s => s.values.some(v => v.figures.some(on => credited(c, on) && same(c, on, s) && on.direction === c.direction && (c.direction !== null || !c.moved || on.moved))))
    || (c.next !== '' && sources.some(s => s.labels.some(l => l.figures.some(on => on.next === c.next && c.key === on.key))))));
  const beside = (c: Figure): boolean => sided(c.direction) && usable(c).some(s => s.values.some(v => v.figures.some(on => credited(c, on) && sameValue(c, on) && on.direction === null) && (
    passed.some(p => p.clause === c.clause && p.direction === c.direction)
    || (v.figures.some(f => f.direction === c.direction) && !v.figures.some(f => sided(f.direction) && f.direction !== c.direction)))));
  return claims.filter(c => !passed.includes(c) && !beside(c));
}
