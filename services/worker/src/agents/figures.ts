// Finds every figure and date in a piece of text, so an answer can be compared with its sheet (AGT-021, AGT-022). The
// same reading is used on both sides. When in doubt it reports a figure: a wrong "not on the sheet" costs one verdict, a
// missed one puts an invented number in front of the Owner.

export type Direction = 'up' | 'down' | null;

export interface Figure {
  /** As written, for the reject reason. */
  text: string;
  /** Value and unit in one normal form: "$1,240 million" and "$1.24 billion" are the same key. */
  key: string;
  sign: '+' | '-' | '';
  /** From the sign, or from the words beside it: "fell 5%" is down. */
  direction: Direction;
  /** The sentence holds a word such as "loss" or "fell". */
  downSentence: boolean;
  /** The word after it, singular: a figure in a label counts only with its word ("30 days"). */
  next: string;
}

export interface DateMention { text: string; year?: number; month?: number; day?: number; quarter?: number; half?: number; weekday?: number }

export interface Scan {
  figures: Figure[];
  dates: DateMention[];
  /** Names with digits in them and words that stand for a figure: "8-k", "h100", "double". */
  words: string[];
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MONTH = '(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sept?(?:ember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\\b\\.?';
const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const ORDINALS = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth'];
const SMALL = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const SCALES: Record<string, number> = { hundred: 2, thousand: 3, k: 3, million: 6, mn: 6, m: 6, billion: 9, bn: 9, b: 9, trillion: 12, tn: 12, t: 12 };

const UP = /^(up|rose|rises?|risen|rising|grew|grows?|grown|growth|gain(s|ed)?|climb(s|ed)?|jump(s|ed)?|surg(e|es|ed)|soar(s|ed)?|increas(e|es|ed)|higher|improv(e|es|ed)|expand(s|ed)?|accelerat(es|ed)|beats?)$/;
const DOWN = /^(down|fell|falls?|fallen|falling|drop(s|ped)?|declin(e|es|ed)|decreas(e|es|ed)|lower|shrank|shrinks?|lost|loss|losses|slid|slips?|slipped|contract(s|ed)|negative|minus|plung(es|ed)|tumbl(es|ed)|sank|miss(es|ed)?)$/;

const SCALE = '(?:[ -]?(hundred|thousand|million|billion|trillion|mn|bn|tn|[kmbt])(?![A-Za-z]))?';
const UNIT = '(?: ?(%)|[ -]?(percentage points?|basis points?|per ?cent|pct|points?|pts|pp|bps|times|x|dollars?|euros?|pounds?)(?![A-Za-z]))?';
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

  const figure = (m: RegExpMatchArray, key: string, sign: Figure['sign'] = ''): void => {
    const start = m.index!, end = start + m[0].length;
    // The three words before it, back to the last stop, bracket or other figure.
    const before = /[^.;,!?()\d%]*$/.exec(text.slice(0, start))![0].trim().toLowerCase().split(/\s+/).slice(-3).reverse();
    const next = /^[\s-]*([A-Za-z]+)/.exec(text.slice(end))?.[1] ?? '';
    // "up from 12%" says nothing about which way 12% itself went.
    const relative = before[0] === 'from' || before[0] === 'to';
    const beside = relative ? undefined : [...before, next.toLowerCase()].find(w => UP.test(w) || DOWN.test(w));
    const direction = sign === '+' ? 'up' : sign === '-' ? 'down' : beside === undefined ? null : UP.test(beside) ? 'up' : 'down';
    const sentence = `${/(?:(?![.!?]\s).)*$/s.exec(text.slice(0, start))![0]} ${text.slice(end).split(/[.!?](?:\s|$)/)[0]!}`;
    const downSentence = sentence.toLowerCase().split(/[^a-z]+/).some(w => DOWN.test(w));
    out.figures.push({ text: m[0].trim(), key, sign, direction, downSentence, next: singular(next) });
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
  take(/(?<![\d.,$£€¥+-])(19\d{2}|20\d{2})(?![\d%]|[.,]\d|[A-Za-z]| ?(?:%|percent|per cent|hundred|thousand|million|billion|trillion|dollars|points|bps|basis))/g, m => date(m, { year: +m[1]! }));

  const word = (m: RegExpMatchArray): void => { out.words.push(m[0].toLowerCase()); };
  take(/\b(?:8-K|10-K|10-Q|6-K|20-F|40-F)\b/gi, word);
  take(/\b(?=[A-Za-z]*\d)[A-Za-z][A-Za-z0-9]*(?:-\d+)?\b/g, word); // "H100", "B2B"

  take(new RegExp(`(?<![A-Za-z0-9.])([+-](?=[$£€¥\\d.]))?(?:US)?([$£€¥])?([+-](?=[\\d.]))?(\\d{1,3}(?:,\\d{3})+(?:\\.\\d+)?(?![\\d])|\\d+(?:\\.\\d+)?|\\.\\d+)${SCALE}${UNIT}([A-Za-z][A-Za-z0-9]*)?`, 'gi'), m => {
    const [, sign1, currency, sign2, digits, scale, percent, named, tail] = m;
    // A hyphen after a digit is a range, not a minus sign.
    const sign = /[\d%]$/.test(text.slice(0, m.index)) ? '' : ((sign1 ?? sign2 ?? '') as Figure['sign']);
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
    [new RegExp(`\\b(?:${WORD_NUMBER}|hundred)fold\\b`, 'gi'), ''],
    [/\ba quarter of (?=its|the|all|total|revenue|sales|profit)/gi, 'a quarter of'],
    [/\b(?:dozen|hundred|thousand|million|billion|trillion)s?\b/gi, ''],
  ];
  for (const [re, name] of multiple) take(re, m => { out.words.push(name || singular(m[0])); });

  // Anything numeric that no rule above understood: a stray digit, or a digit that is not 0 to 9.
  for (const m of left.matchAll(/\p{N}+/gu)) out.figures.push({ text: m[0], key: `unread ${m[0]}`, sign: '', direction: null, downSentence: false, next: '' });
  return out;
}

/** True when `claim` says nothing the other date does not. */
export function sameDate(claim: DateMention, on: DateMention): boolean {
  if (claim.weekday !== undefined) {
    if (on.weekday !== undefined) return on.weekday === claim.weekday;
    return on.year !== undefined && on.month !== undefined && on.day !== undefined && new Date(Date.UTC(on.year, on.month - 1, on.day)).getUTCDay() === claim.weekday;
  }
  return (['year', 'month', 'day', 'quarter', 'half'] as const).every(k => claim[k] === undefined || claim[k] === on[k]);
}

/** True when the sheet's figure supports the claim: same value and unit, and not the other way round. */
export function sameFigure(claim: Figure, on: Figure): boolean {
  if (claim.key !== on.key) return false;
  if (claim.sign !== '') return claim.direction === on.direction;
  if (claim.direction !== null && on.direction !== null) return claim.direction === on.direction;
  return on.sign !== '-' || claim.direction === 'down' || claim.downSentence;
}
