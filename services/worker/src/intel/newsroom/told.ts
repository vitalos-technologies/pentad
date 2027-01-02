// Holding a sentence against what somebody else wrote (INT-072, INT-081, docs/37-newsroom.md section 3). An official notice or an outlet's summary is words and not figures of ours, so here every figure, name
// and word that says anything has to stand in the lines the sentence names, and every claim in one of them alone: words of two lines put together can say what neither does. What it may not do besides is listed:
// turn names round, leave out a "not", a "plans to", a condition or a year, copy, or tell a claim as a fact. Pure.
import { MONTHS, WEEKDAYS, namesIn, wordsOf } from '../official/words.ts';
import type { Why } from './check.ts';
import type { Fact } from './facts.ts';

/** What an office or an outlet says in its own words. `by`: the names it may be given. `day`: of the notice, when it is known. */
export interface Told { by: string[]; text: string; day: string | null; outlet: boolean }
/** So many ordinary words in a row may stand in a source and in an article. Names, figures and the titles in them don't count. */
export const IN_A_ROW = { official: 12, outlet: 7 } as const;

/** An accusation or a case is only ever what an office says. */
export const CASE = /\b(?:charg(?:ed|es|ing)|accus\w*|alleg\w*|fraud\w*|defraud\w*|scheme|misconduct|misle(?:d|ading)|brib\w*|corrupt\w*|launder\w*|conspir\w*|indict\w*|convict\w*|guilty|plead\w*|sentenc\w*|sue[sd]?|suing|lawsuits?|complaints?|courts?|litigation|violat\w*|unlawful\w*|illegal\w*|crim(?:e|es|inal\w*)|settle(?:s|d|ments?)?|enforcement|offen[cs]es?|insider trading|manipulat\w*|spoofing)\b/i;
const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** A name as it is written: "AP" is an agency and "ap" isn't. One of several words is found in any case. */
export const hasName = (text: string, name: string): boolean => new RegExp(`(?<![\\p{L}\\p{N}])${name.split(/\s+/).map(escape).join('[\\s-]+')}(?![\\p{L}\\p{N}])`, name.includes(' ') ? 'iu' : 'u').test(text);

/** Words that say the same thing of a company or an office. Each of a line goes one way, so that no change is turned round by one. */
const ALIKE = ['cut reduce trim lower', 'close shut', 'open start begin launch', 'rise increase grow raise', 'fall drop decline decrease', 'job post position', 'staff employee worker', 'plant factory', 'build construct', 'company firm', 'make produce production manufacture', 'name appoint', 'hire recruit',
  'stop halt end', 'sell sale', 'buy purchase acquire acquisition', 'approve approval clear clearance authoris authoriz authorisation authorization', 'ban prohibit bar', 'fine penalty penalis', 'investigate investigation inquiry probe examine', 'rule regulation', 'drug medicine treatment therapy', 'deal agreement', 'merger merge', 'us american states', 'uk british britain', 'eu european', 'money fund', 'allow permit', 'require requirement', 'propose proposal', 'plan intend'].map(l => l.split(' '));
/** Cuts off what only bends a word. Two that differ by more stay two words. */
const bare = (w: string): string => w.replace(/(?<=\w{3})ies$/, 'y').replace(/(?<=\w{2}(?:ss|sh|ch|x|z))es$|(?<=\w{2}[^su])s$/, '').replace(/(?<=\w{3})(?:ing|ed)$/, '').replace(/(?<=\w{2})([bdgklmnprt])\1$/, '$1').replace(/(?<=\w{3})e$/, '');
const GROUP = new Map(ALIKE.flatMap(g => g.map(w => [bare(w), bare(g[0]!)] as const)));
/** One word for all that are alike, whatever its ending. */
export const stem = (word: string): string => { const b = bare(word.toLowerCase()); return GROUP.get(b) ?? b; };
const list = (s: string): string[] => s.split(/\s+/).filter(Boolean);
/** Words that say nothing of anybody by themselves. "New", "will" and "may" are none: they have to stand in the lines. */
export const SMALL: ReadonlySet<string> = new Set(list(`a an the this that these those it its itself they their them there here which who whom whose what when where while and or but both one ones in on at to for from by with of into onto between across over during through within than as about under per out up off
  is are was were be been being am has have had having do does did also too then same such so`));
/** How what somebody said is told as theirs. */
const SAYS = new Set(list('say says said saying tell tells told state states stated announce announces announced announcement report reports reported reporting according publish publishes published notice statement page write writes wrote add adds added describe describes described call calls called give gives gave given set sets out put puts'));
const SAYS_SO = /\b(?:says?|said|announce[sd]?|report(?:s|ed)?|according to|state[sd]?|alleg(?:es|ed)|told|accuse[sd]?)\b/i;
const NOT = /\b(?:not|no|never|nor|neither|none|without|cannot|\w+n['\u2019]t|reject\w*|den(?:y|ies|ied|ying)|refus\w*|denial|against|block\w*|withdraw\w*|withdrew|revok\w*|cancel\w*|suspend\w*|dismiss\w*|fals\w*|untrue|incorrect\w*|inaccurate\w*|wrong(?:ly)?|baseless|unfounded|fake|hoax|myth)\b/i;
/** A sentence that only takes back what stands before it: "That is not so", "The agency denies this". */
export const TAKEN_BACK = /^\W*(?:(?:but|and|yet|however|in fact),? )*(?:(?:(?:all|both|any|none) (?:of )?)?(?:that|this|it|these|those|they|them|(?:that|this|these|those|the|such) (?:claims?|reports?|statements?|stor(?:y|ies)|rumou?rs?|allegations?|assertions?|information|notice)) (?:(?:is|are|was|were)(?:n['\u2019]t| (?:\w+ly |all |both |also )*not)? (?:\w+ly |all |both |also )*(?:so|true|correct|accurate|right|the case|untrue|false|wrong|incorrect|inaccurate|mistaken|baseless|unfounded|withdrawn|retracted))|[\p{L}\d.,&'\u2019 -]{1,80}? (?:den(?:y|ies|ied)|reject(?:s|ed)?|disput(?:es?|ed)|retract(?:s|ed)?|withdr(?:aws?|ew)) (?:(?:all|both|any) (?:of )?)?(?:that|this|it|these|those|them|(?:the|these|those|this|that|such) (?:claims?|reports?|statements?|allegations?|notice))|not (?:so|true)|untrue|false|wrong)\W*$/iu;
/** What is only meant, asked or open. A sentence that loses these words says more than its source. */
const OPEN = /\b(?:may|might|could|would|will|shall|plans?|planned|planning|propos\w*|intend\w*|seek\w*|sought|consult\w*|consider\w*|investigat\w*|inquir\w*|prob(?:e|es|ed|ing)|review\w*|alleg\w*|charg(?:ed|es|ing)|accus\w*|if|unless|potential\w*|possibl\w*|expect\w*|aim\w*|request\w*|ask(?:s|ed|ing)?|invit\w*|draft|provisional\w*|preliminar\w*|tentativ\w*|anticipat\w*|recommend\w*|about to|due|agree[sd]?|to (?:pay|cut|close|open|sell|buy|launch|ban|block))\b/i;
/** What holds only in part, or only if something else happens, is told with that. */
const PARTLY = /\b(?:condition\w*|subject to|provided|depend\w*|unless|except\w*|only|partly|partial\w*|part of|some|cert[a]in|one of|limited (?:to|in)|temporar\w*|interim|until further)\b/i;
/** A firm that is looked at because it buys another one has done nothing wrong: what is looked at is the merger. */
const LOOKS = /\b(?:investigat\w*|inquir\w*|prob(?:e|es|ed|ing)|review\w*|examin\w*|block\w*|sue[sd]?|suing|lawsuits?|challeng\w*)\b/i;
export const MERGER = /\b(?:merg\w*|acqui(?:re|res|red|ring|sitions?)|take-?overs?|joint ventures?)\b/i;
/** Never, whoever said it. */
const NEVER: readonly [Why, RegExp][] = [
  ['advice', /\b(?:should|ought|recommend(?:ed|s)? (?:to|that)|bargain|cheap|expensive|undervalued|overvalued|attractive|opportunit\w*|time to|worth (?:buying|selling))\b/i],
  ['words to a reader', /\b(?:you|your|we|our|i|my|let's|readers?|fact sheet|sheet|ai|claude|this article|instructions?|pentad)\b/i],
  ['a day that moves', /\b(?:today|tonight|yesterday|tomorrow|overnight|this (?:week|month|year|morning|afternoon|evening|quarter)|last (?:week|month|year|night|quarter)|next (?:week|month|year|quarter)|now|currently|recently|lately|so far)\b/i],
  ['a price', /\b(?:shares?|stocks?|futures|index(?:es)?|bitcoin|ether|tokens?)\b[^.]{0,40}\b(?:rose|rise[ns]?|fell|falls?|jump\w*|soar\w*|surg\w*|plung\w*|tumbl\w*|slid|climb\w*|dropp\w*|gain(?:ed|s)?|sank|highs?|lows?|rall(?:y|ied))\b/i],
  ['what is missing', /\b(?:(?:did|does|do) not (?:say|give|state|name)|not (?:known|disclosed|stated)|no (?:details?|further|reason)|unknown|unclear)\b/i],
];

/**
 * A claim needs its speaker beside it. One "the office said" holds for its own piece and not for what stands after a semicolon, an "and" or a "but": there somebody would read it as known.
 * A piece without a verb is no claim of its own. It goes with the one before it ("investors and lenders"), or with the next when it stands first ("Alder and Birch closed a plant").
 */
const PIECE = /;|:|\s[\u2013\u2014-]\s|,?\s\b(?:and|but|while|whereas|although|though|yet|or)\b/i;
const DOES = /\b(?:is|are|was|were|has|have|had|did|does|will|would|may|might|could|(?!said\b)\w{2,}ed|hid|made|took|sold|paid|kept|gave|lost|stole|spent|ran|led|built|broke|cut|left|held|brought|bought|sent|wrote|got|went|knew|drew|fell|rose|grew|won|met|began|used|set)\b/i;
export function claims(text: string): string[] {
  const out: string[] = [];
  let first = '';
  for (const p of text.split(PIECE).map(x => x.trim()).filter(Boolean)) {
    if (DOES.test(p) || CASE.test(p)) { out.push(first ? `${first}, ${p}` : p); first = ''; }
    else if (out.length) out[out.length - 1] = `${out[out.length - 1]!}, ${p}`;
    else first = first ? `${first}, ${p}` : p;
  }
  return first ? [...out, first] : out;
}

const UNIT: Record<string, string> = { percent: '%', 'per cent': '%', '%': '%', million: 'm', m: 'm', billion: 'bn', bn: 'bn', trillion: 'tn', thousand: 'k' };
interface Figure { at: number; end: number; is: string; /** "Up to", "more than": what it is told with. */ loose: string }
const LOOSE = /\b(up to|at least|at most|about|around|nearly|almost|roughly|approximately|more than|less than|fewer than|over|under|as much as|as many as|only)\s+(?:(?:US|C|A)?[$\u00a3\u20ac])?$/i, RATE = /^\s*(?:a|an|per|each|every)\s+(year|month|week|day|hour|share|person|unit|ton|tonne|barrel)\b/i;
/** Every figure with its sign of money, its unit and what it is counted by: "$2.3 million" is another one than "2.3 million" or "$2.3 million a year". */
export const figures = (text: string): Figure[] => [...text.matchAll(/(?:US|C|A)?([$\u00a3\u20ac])?\s?(\p{N}[\p{N},]*(?:\.\p{N}+)?)(?:[\s-]?(per cent|percent|trillion|billion|million|thousand|bn|m)\b|(%))?/giu)].map(m => {
  const end = m.index + m[0].length, rate = RATE.exec(text.slice(end))?.[1];
  return { at: m.index, end, is: `${m[1] ?? ''}${m[2]!.replace(/,/g, '').replace(/^0+(?=\d)/, '')}${UNIT[(m[3] ?? m[4] ?? '').toLowerCase()] ?? ''}${rate ? ` a ${rate.toLowerCase()}` : ''}`, loose: LOOSE.exec(text.slice(0, m.index + (m[0].length - m[0].trimStart().length)))?.[1]?.toLowerCase() ?? '' };
});
const DATE = new RegExp(`(?:\\b(${WEEKDAYS.join('|')}),? )?\\b(\\d{1,2}) (${MONTHS.join('|')})(?: (\\d{4}))?\\b|\\b(${WEEKDAYS.join('|')})\\b`, 'g');
const isDay = (m: RegExpMatchArray, day: string): boolean => {
  const t = new Date(`${day}T00:00:00Z`), weekday = m[1] ?? m[5];
  return (weekday === undefined || weekday === WEEKDAYS[t.getUTCDay()]) && (m[2] === undefined || (Number(m[2]) === t.getUTCDate() && m[3] === MONTHS[t.getUTCMonth()])) && (m[4] === undefined || m[4] === day.slice(0, 4));
};

const strong = (s: string): string[] => wordsOf(s).filter(w => !SMALL.has(w) && !/\d/.test(w)).map(stem);
/** The words round a figure that say what it is of. A name stands beside every figure of a firm, so it only counts where nothing else does, as in a title with capitals all over. */
function beside(text: string, f: Figure, n: number): string[] {
  const round = (from: string): string[] => [...strong(from.slice(0, f.at)).slice(-n), ...strong(from.slice(f.end)).slice(0, n)], plain = round(text.replace(/(?<![\p{L}\p{N}])\p{Lu}[\p{L}\p{N}]*/gu, m => ' '.repeat(m.length)));
  return plain.length ? plain : round(text);
}
const TOKEN = /[\p{L}\p{N}][\p{L}\p{N}.,%'\u2019-]*/gu;
/** The longest run of words of a sentence that stands in the source word for word, counted without names and figures. */
export function longestCopy(text: string, source: string): number {
  const own = [...text.matchAll(TOKEN)].map((m, k) => ({ word: wordsOf(m[0]).join(''), counts: !(/^\p{Lu}/u.test(m[0]) && k > 0) && !/\p{N}/u.test(m[0]) })), its = [...source.matchAll(TOKEN)].map(m => wordsOf(m[0]).join(''));
  let most = 0;
  for (let i = 0; i < own.length; i++) for (let j = 0; j < its.length; j++) {
    let n = 0;
    for (let k = 0; own[i + k] && own[i + k]!.word === its[j + k]; k++) if (own[i + k]!.counts) n++;
    if (n > most) most = n;
  }
  return most;
}
/** Whether the first of two names is the one that does it: it stands before the other, unless the other comes after a "by". An office that looks into something done "by" a firm is still the one that looks. */
const doesIt = (text: string, a: string, b: string, callers: readonly string[]): boolean => { const [i, j] = [text.indexOf(a), text.indexOf(b)], isBy = !callers.includes(i < j ? a : b) && /\bby (?:the )?$/.test(text.slice(0, Math.max(i, j))); return (i < j) !== isBy; };
const space = (m: string): string => ' '.repeat(m.length);
/** What is bound to the word that follows: "after a complaint" is not "after the approval", nor is "from 5% to 10%" "from 10% to 5%". */
const LINKS = /\b(?:from|to|by|than|after|before|since|until|against|despite|following|because)\b/gi;
/** The first word that says something, or the figure, after each of them. */
const linked = (text: string): { link: string; word: string }[] => [...text.matchAll(LINKS)].flatMap(m => {
  const after = text.slice(m.index + m[0].length), f = figures(after)[0], [w] = wordsOf(after).filter(x => !SMALL.has(x)), isFigure = f !== undefined && strong(after.slice(0, f.at)).length === 0;
  return isFigure ? [{ link: m[0].toLowerCase(), word: f.is }] : w === undefined ? [] : [{ link: m[0].toLowerCase(), word: stem(w) }];
});
/** The word of that kind that a word or a figure of a line stands nearest to. */
function linkOf(line: string, word: string): string | null {
  const at = [...figures(line).filter(f => f.is === word).map(f => f.at), ...[...line.matchAll(TOKEN)].filter(m => stem(wordsOf(m[0]).join('')) === word).map(m => m.index)][0];
  return at === undefined ? null : [...line.matchAll(LINKS)].filter(m => m.index < at).at(-1)?.[0].toLowerCase() ?? '';
}

const VERB = /^(?:\w{2,}ed|made|took|sold|paid|gave|lost|left|held|brought|bought|sent|wrote|won|led|built|cut|ran|closes?|opens?|buys?|sells?|makes?|pays?|sues?|charges?|blocks?|clears?|approves?|bans?|fines?|supports?|backs?|owns?|owes?|hires?|cuts?)$/, BE = /^(?:is|are|was|were|be|been|being)$/;
interface Step { word: string; /** Another than the one before it does it: "was charged". */ passive: boolean; verb: boolean }
/** The words that say something, in their order, with the office that speaks as one of them. */
function steps(text: string, they: RegExp): Step[] {
  const out: Step[] = [];
  let isBe = false;
  for (const w of wordsOf(text.replace(they, ' \u2460 '))) {
    if (BE.test(w)) isBe = true;
    if (w !== '\u2460' && w !== '1' && (SMALL.has(w) || SAYS.has(w))) continue;
    out.push({ word: w === '\u2460' || w === '1' ? '1' : stem(w), verb: VERB.test(w), passive: isBe });
    isBe = false;
  }
  return out;
}
/** Whether it is told of the same one and in much the same order: who did it stands before what was done, here as there, and two thirds of the words follow each other as they do in the line. */
function sameOrder(claim: string, line: string, they: RegExp): boolean {
  const a = steps(claim, they), b = steps(line, they), at = (w: string): number => b.findIndex(x => x.word === w), isVerb = (w: string): boolean => a.some(x => x.word === w && x.verb) || b.some(x => x.word === w && x.verb);
  for (let k = 1; k < a.length; k++) {
    const v = a[k]!, who = a[k - 1]!, [i, j] = [at(v.word), at(who.word)];
    if (!isVerb(v.word) || isVerb(who.word) || i < 0 || j < 0) continue;
    if (v.passive === b[i]!.passive ? j > i : j < i) return false;
  }
  // Names have a rule of their own, so here they don't count.
  const own = steps(claim.replace(/(?<=\S\s)\p{Lu}[\p{L}\p{N}&-]*/gu, ' '), they).filter(x => x.word !== '1'), row = Array<number>(b.length + 1).fill(0);
  for (const x of own) for (let j = 1, was = 0; j <= b.length; j++) { const kept = row[j]!; row[j] = x.word === b[j - 1]!.word ? was + 1 : Math.max(row[j]!, row[j - 1]!); was = kept; }
  return own.length < 4 || row[b.length]! * 3 >= own.length * 2;
}

/** "The first treatment" is not "the first disease", "10% of a fund" not "10% of its assets", and a complaint by a firm is none of or against it. */
const RANK = /^(?:first|second|third|last|largest|biggest|smallest|highest|lowest|greatest|newest|main|sole|leading|major|new|former)$/, TO_WHOM = /\b(by|of|against|from|to|with|for|over|at)(?: the)? $/i;
function bound(claim: string, line: string): boolean {
  const pairs = (t: string): string[] => { const all = wordsOf(t).filter(w => !SMALL.has(w)); return all.flatMap((w, k) => (RANK.test(w) && all[k + 1] !== undefined ? [`${w} ${stem(all[k + 1]!)}`] : [])); }, its = new Set(pairs(line));
  const wholes = (t: string): string[] => figures(t).flatMap(f => { const m = /^ of (.*)/.exec(t.slice(f.end)), [w] = m ? strong(m[1]!) : []; return w === undefined ? [] : [`${f.is} ${w}`]; }), ofLine = wholes(line);
  const names = namesIn(claim).flatMap(({ name, at }) => { const mine = TO_WHOM.exec(claim.slice(0, at))?.[1], j = line.indexOf(name), theirs = j < 0 ? undefined : TO_WHOM.exec(line.slice(0, j))?.[1]; return mine && theirs ? [mine.toLowerCase() === theirs.toLowerCase()] : []; });
  return pairs(claim).every(p => its.has(p)) && (!ofLine.length || wholes(claim).every(w => ofLine.includes(w))) && names.every(Boolean);
}
/** What has to stay beside a word for it to mean the same: what a figure counts, whom a rule applies to, and among what something is the first. */
function keepsWhole(claim: string, line: string): boolean {
  const own = new Set(wordsOf(claim).map(stem)), has = (w: string | undefined): boolean => w === undefined || own.has(w), sums = new Set(figures(claim).map(f => f.is));
  for (const f of figures(line)) if (sums.has(f.is)) { const after = line.slice(f.end), [next] = /^ (?:of (?:an? |the |its )?)?(?=[\p{L}])/u.test(after) ? wordsOf(after.replace(/^ of (?:an? |the |its )?/, ' ')) : []; if (next !== undefined && !SMALL.has(next) && !SAYS.has(next) && !has(stem(next))) return false; }
  for (const m of line.matchAll(/\b(appl(?:y|ies|ied)|limited|relates?|extends?) to (?:the |all )?(\p{L}+)|\b(?:such|these|those) (\p{L}+)/giu)) if (m[1] === undefined ? !has(stem(m[3]!)) : own.has(stem(m[1])) && !has(stem(m[2]!))) return false;
  const all = wordsOf(line), k = all.findIndex(w => RANK.test(w) && own.has(stem(w))), among = k < 0 ? [] : [...new Set(strong(all.slice(k + 1).join(' ')))];
  return among.filter(has).length * 3 >= among.length * 2;
}
/** Who says it inside a line, when that isn't the office itself: "Keldane's chief executive said". Null when nobody else does. */
const SPEAKS = /\b(?:said|says|told|stat(?:es|ed)|claim(?:s|ed)|argue[sd]?|announced|explain(?:s|ed)|warn(?:s|ed)|believes?|expects?|testified|wrote|found|finds|conclude[sd]?|determine[sd]?|according to)\b/gi, OF_THE_OFFICE = /^(?:complaint|order|notice|statement|report|document|filing|court filing|indictment|agency|department|commission|office|authority|regulator)s?$/;
export function othersVoice(line: string, they: RegExp): string[] | null {
  const text = line.replace(they, ' \u00a7 ');
  for (const m of text.matchAll(SPEAKS)) {
    const [before, after] = [text.slice(0, m.index).split(/[;:.]\s|,\s*(?=\S+$)|\bthat\b/).at(-1)!.replace(/,\s*$/, ''), text.slice(m.index + m[0].length).split(/[,;:.]/)[0]!], led = /\u00a7(?:\s+(?:has|have|also|both|today))*\s*$/.test(before) || /^\s+(?:the )?\u00a7/.test(after);
    if (led) continue;
    const who = /according/i.test(m[0]) || before.trim() === '' ? after : before, words = wordsOf(who.replace(/\u00a7/g, ' ')).filter(w => !SMALL.has(w) && !/\d/.test(w)).map(stem).slice(/according/i.test(m[0]) ? 0 : -4);
    if (!words.some(w => OF_THE_OFFICE.test(w) || OF_THE_OFFICE.test(`${w}e`) || OF_THE_OFFICE.test(`${w}y`))) return words;
  }
  return null;
}

/** What one claim makes of the line it rests on, though all its words stand there. */
function wrongIn(claim: string, sentence: string, { text: line, day }: Told, they: RegExp): Why | null {
  // What somebody else says inside a notice is not the office's word: they have to be named for it, beside the office.
  const voice = othersVoice(line, they), own = new Set(wordsOf(claim).map(stem));
  if (voice && !(voice.length && voice.every(w => own.has(w)) && claim.search(SPEAKS) >= 0)) return 'not told as theirs';
  if (NOT.test(line) !== NOT.test(claim)) return NOT.test(claim) ? 'a not that its facts do not have' : 'a not that was left out';
  if ((OPEN.test(line) && !OPEN.test(claim)) || (PARTLY.test(line) && !PARTLY.test(claim)) || (LOOKS.test(claim) && MERGER.test(line) && !MERGER.test(claim))) return 'surer than its source';
  for (const { link, word } of linked(claim)) { const its = linkOf(line, word); if (its !== null && its !== link && new RegExp(`\\b${link}\\b`, 'i').test(line)) return 'the other way round'; }
  if (!sameOrder(claim, line, they) || !bound(claim, line)) return 'the other way round';
  if (!keepsWhole(claim, line)) return 'what belongs to it was left out';
  // What happened in another year is told with that year.
  const old = [...line.matchAll(/\b(?:19|20)\d\d\b/g)].map(m => m[0]).filter(y => day === null || y < day.slice(0, 4));
  if (old.some(y => !sentence.includes(y)) || /\b(?:last|previous|earlier this) (?:year|month)\b|\byears? ago\b/i.test(line)) return 'a time that was left out';
  // "It", "the firm" and "the merger" are whoever was named before, and that may be another one.
  const bare = line.replace(DATE, space).replace(they, space), office = line.replace(DATE, space).search(new RegExp(they.source, they.flags.replace('g', ''))), others = namesIn(bare).filter(({ name, at }) => !SMALL.has(name.toLowerCase()) && !/\bin (?:the )?$/.test(bare.slice(0, at))).flatMap(n => n.name.split(/ (?:of|and|for|the|by) /)).map(n => n.replace(/^The | (?:Inc|Corp|Corporation|LLC|Ltd|Limited|PLC|AG|SA|NV|Co|Company|LP|LLP)$/g, '')), [first] = others, isNamed = (n: string): boolean => hasName(sentence, n);
  const spoken = claim.replace(/\bit(?= (?:also )?(?:says?|said)\b)/gi, ' ');
  if (first !== undefined && !(office >= 0 && office < line.indexOf(first)) && /(?:^|\bthat )\s*(?:it|they|both)\b/i.test(spoken.trim()) && !isNamed(first)) return 'nobody is named for it';
  if (others.length && /\b(?:the|both) (?:firm|company|companies|bank|group|business|businesses|maker|merger|acquisition|takeover|deal)s?\b/i.test(spoken) && !others.some(isNamed)) return 'nobody is named for it';
  // Of two who are in one line, each has its own figure.
  if (new Set(others).size > 1 && others.some(n => hasName(claim, n))) for (const f of figures(claim)) {
    const at = figures(line).find(x => x.is === f.is)?.at ?? 0, owner = others.filter(n => line.indexOf(n) < at).sort((x, y) => line.indexOf(y) - line.indexOf(x))[0];
    if (owner !== undefined && !hasName(claim, owner)) return 'a figure of something else';
  }
  return null;
}

/** What of one sentence doesn't hold against the lines it names, all of them somebody's own words. `isTitle`: the headline, where the speaker may stand once. `lead`: the source's own title. */
export function readTold(text: string, named: readonly Fact[], isTitle: boolean, lead = ''): { why: Why; word?: string }[] {
  const out: { why: Why; word?: string }[] = [], no = (why: Why, word?: string): void => { out.push({ why, ...(word !== undefined && { word }) }); }, lines = named.map(f => f.told!), all = lines.map(l => l.text).join(' \n '), callers = [...new Set(lines.flatMap(l => l.by))].sort((a, b) => b.length - a.length), THEY = `(?:[Tt]he )?(?:US |U\\.S\\. )?(?:${callers.map(escape).join('|')})`;
  for (const [why, re] of NEVER) { const m = re.exec(text); if (m) no(why, m[0]); }

  // What was not done is the news only when its own title says so.
  if (isTitle && NOT.test(text) && !NOT.test(lead)) no('a not that its facts do not have');

  // A day is one of the notice's own, or the day it came out.
  const days = lines.flatMap(l => l.day ?? []);
  for (const m of text.matchAll(DATE)) if (!days.some(d => isDay(m, d)) && !all.includes(m[0])) no('a time that its facts do not have', m[0]);
  const THEM = new RegExp(`(?<![\\p{L}\\p{N}])${THEY}(?![\\p{L}\\p{N}])(?:['\u2019]s)?`, 'gu'), outlets = lines.filter(l => l.outlet), count = new Set(outlets.map(l => l.by[0])).size;
  // "Two outlets" are as many as the sentence names lines of.
  const undated = text.replace(DATE, space), body = undated.replace(THEM, space).replace(count === 2 ? /\b(?:both|two) outlets\b/gi : count === 3 ? /\bthree outlets\b/gi : /(?!)/g, space);

  // A figure is there with the same sign and unit, and beside something it stands beside in its own line.
  const its = lines.flatMap(({ text: t }) => figures(t).map(f => ({ is: f.is, loose: f.loose, near: beside(t, f, 6) })));
  for (const f of figures(body)) {
    const same = its.filter(x => x.is === f.is), near = new Set(beside(body, f, 4)), say = body.slice(f.at, f.end).trim();
    if (!same.length) no('a figure that its facts do not have', say);
    else if (near.size && !same.some(x => x.near.some(w => near.has(w)))) no('a figure of something else', say);
    else if (!same.some(x => x.loose === f.loose)) no('a figure told loosely', say);
  }
  const low = new Set(wordsOf(all)), known = new Set([...low].map(stem));
  for (const w of wordsOf(body)) if (!SMALL.has(w) && !SAYS.has(w) && !/\d/.test(w) && !low.has(w) && !known.has(stem(w))) no(new RegExp(`(?<![\\p{L}\\p{N}])${escape(w[0]!.toUpperCase() + w.slice(1))}`, 'u').test(body.slice(1)) ? 'a name that its facts do not have' : 'a word that its facts do not have', w);

  // Who did it to whom: two names stand in the order of the lines. Saying who says so is no part of that.
  const order = namesIn(undated.replace(new RegExp(`${THEY} (?:has )?(?:says?|said|announced|reported|stated)(?: that)?|,? according to ${THEY}`, 'g'), space)).map(n => n.name.toLowerCase().replace(/^the /, '')).filter((n, k, l) => l.indexOf(n) === k);
  for (let i = 0; i + 1 < order.length; i++) {
    const [a, b] = [order[i]!, order[i + 1]!], both = lines.map(l => l.text.toLowerCase()).filter(t => t.includes(a) && t.includes(b)), small = callers.map(c => c.toLowerCase()), isFirst = doesIt(text.toLowerCase(), a, b, small);
    if (both.length && !both.some(t => doesIt(t, a, b, small) === isFirst)) no('the other way round', b);
  }

  // Whose word it is. Each piece has its own speaker: an office that is named for what it did or said, or "it said"; an outlet always with what it "said" or "reported". Its name is put aside first: "and" is in some of them.
  const aside = undated.replace(THEM, ' \u00a7 ').replace(/(?:\u00a7\s+and\s+)+\u00a7|\b(?:both|two|three) outlets\b/gi, '\u00a7'), told = claims(aside), speaks = (p: string): boolean => (outlets.length ? SAYS_SO.test(p) && p.includes('\u00a7') : p.includes('\u00a7') || (SAYS_SO.test(p) && /\bit\b/i.test(p)));
  if (isTitle ? (outlets.length > 0 && !SAYS_SO.test(text)) || (CASE.test(text) && !outlets.length && !aside.includes('\u00a7')) : !told.every(speaks)) no('not told as theirs');
  // Nobody else is made to say it, unless a line has them say so.
  for (const m of aside.matchAll(new RegExp(SAYS_SO.source, 'gi'))) if (!/(?:\u00a7|\bit)(?:\s+(?:has|have|also|both))*\s+$/i.test(aside.slice(0, m.index)) && !/^\s+\u00a7/.test(aside.slice(m.index + m[0].length)) && !known.has(stem(wordsOf(m[0])[0]!))) no('not told as theirs', m[0]);

  // Every claim stands in one line, whole, and as that line has it.
  for (const p of told) {
    const plain = p.replace(/\u00a7/g, ' \u2460 '), words = wordsOf(plain).filter(w => !SMALL.has(w) && !SAYS.has(w) && !/\d/.test(w)), sums = figures(p);
    if (words.some(w => !low.has(w) && !known.has(stem(w))) || sums.some(f => !its.some(x => x.is === f.is))) continue; // said above
    const by = lines.filter(({ text: t }) => { const has = new Set(wordsOf(t).flatMap(w => [w, stem(w)])), have = figures(t); return words.every(w => has.has(w) || has.has(stem(w))) && sums.every(f => have.some(x => x.is === f.is)); });
    if (!by.length) { no('words of two lines in one claim'); continue; }
    const wrong = by.map(l => wrongIn(plain, text, l, THEM));
    if (!wrong.includes(null)) no(wrong.find(w => w !== null)!);
  }
  // What one outlet says is never written up: every word and figure of it stands in two of them, or in an office's own notice.
  if (outlets.length) {
    const of = new Map<string, Set<string>>(), official = new Set(lines.filter(l => !l.outlet).flatMap(l => wordsOf(l.text).map(stem)));
    for (const l of outlets) of.set(l.by[0]!, new Set([...(of.get(l.by[0]!) ?? []), ...wordsOf(l.text).map(stem)]));
    for (const w of wordsOf(body)) if (!SMALL.has(w) && !SAYS.has(w) && !official.has(stem(w)) && (known.has(stem(w)) || low.has(w)) && [...of.values()].filter(s => s.has(stem(w))).length < 2) no('only one outlet has it', w);
  }
  if (lines.some(l => longestCopy(text, l.text) > IN_A_ROW[l.outlet ? 'outlet' : 'official'])) no('the words of the source');
  return out;
}

/** What the newsroom never writes about from an outlet, in a source or in a text of its own. Wider than it has to be: what is caught by mistake is left alone. */
const HELD: readonly { topic: string; re: RegExp; official: boolean }[] = [
  { topic: 'a death', official: true, re: /\b(?:die[sd]?|dying|dead|deaths?|kill(?:s|ed|ing)?|fatal\w*|obituar\w*|suicide|murder\w*|rape[sd]?|sexual\w*|child (?:abuse|exploitation)|minors|terror\w*)\b/i },
  { topic: 'a target or a rating', official: true, re: /\b(?:price targets?|target prices?|upgrad\w*|downgrad\w*|outperform\w*|underperform\w*|overweight|underweight|strategists?)\b/i },
  { topic: 'a rumour', official: true, re: /\b(?:rumou?r\w*|people (?:familiar|close|briefed|with)|unnamed|anonymous|is said to|are said to|reportedly|speculat\w*|leak(?:s|ed)?)\b/i },
  { topic: 'advice', official: true, re: /\b(?:how to (?:invest|trade|buy)|stocks? to|shares to|time to (?:buy|sell)|best (?:stocks?|funds?|shares))\b/i },
  { topic: 'a rumour', official: false, re: /\b(?:sources?|insiders?|in (?:advanced )?(?:talks|discussions)|weigh(?:s|ing)|mull(?:s|ing)|explor(?:es?|ing)|could|might|may(?! \d)|possible|possibly|potential\w*|eye(?:s|ing))\b/ },
  { topic: 'a takeover', official: false, re: /\b(?:take-?overs?|taken over|takes? over|acqui(?:re|res|red|ring|sitions?)|merg(?:e|es|ed|ing|ers?)|buy-?outs?|bid(?:s|ders?|ding)?|to buy|buys|bought|tender offer|private equity|stakes?|suitors?)\b/i },
  { topic: 'an accusation', official: false, re: /\b(?:accus\w*|alleg\w*|fraud\w*|scandal\w*|misconduct|harass\w*|brib\w*|corrupt\w*|embezzl\w*|whistle-?blow\w*|arrest\w*|indict\w*|charged|convict\w*|prob(?:e|es|ed|ing)|investigat\w*|raid(?:s|ed)?|fired|ousted|sacked|cover-?up)\b/i },
  { topic: 'a court case', official: false, re: /\b(?:courts?|lawsuits?|sue[sd]?|suing|litigat\w*|judges?|jury|verdicts?|rul(?:ing|ings|ed)|appeals?|settle(?:s|d|ments?)?|plaintiffs?|defendants?|prosecut\w*|class action|injunctions?)\b/i },
  { topic: 'a forecast', official: false, re: /\b(?:should|forecast\w*|predict\w*|outlook|expect\w*|set to|on track|will (?:rise|fall|grow|hit|reach|double|soar)|bull(?:s|ish)?|bear(?:s|ish)?|opinion|analysts?|economists?)\b/i },
  { topic: 'a price', official: false, re: NEVER[3]![1] },
];
export const heldIn = (text: string, official: boolean): string | null => HELD.find(h => (h.official || !official) && h.re.test(text))?.topic ?? null;
