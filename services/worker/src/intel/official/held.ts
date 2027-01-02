// Which titles of official notices Market news shows (INT-085). A title may point at a person in more ways than a list of accusing words or of first names can hold, so it is the other way round: a word that isn't known to
// be an ordinary one, a firm, an office or a place counts as somebody's name. In doubt the title stays off, and the page says instead that there is a notice. Pure.
import { FIRST_NAME } from '@pentad/core/intel/match';
import { speaksToAWriter } from '../../agents/clean.ts';
import { wordsIn, type Word } from './ordinary.ts';

/** `in`: those a title is about, with the office's own sentences under it. `firm`: whether these words are the name of a firm of the list, and not of a person. `called`: how a line of ours names it. */
export interface Stocks { in: (title: string, lines: readonly string[]) => string[]; firm: (name: string) => boolean; /** Whether it names somebody who leads a firm of the list. */ person: (text: string) => boolean; called: (symbol: string) => string }
export const NO_STOCKS: Stocks = { in: () => [], firm: () => false, person: () => false, called: symbol => symbol };

/** An accusation or a case is only ever what an office says. */
export const CASE = /\b(?:charg(?:ed|es|ing)|accus\w*|alleg\w*|fraud\w*|defraud\w*|misconduct|misle(?:d|ading)|brib\w*|corrupt\w*|launder\w*|conspir\w*|indict\w*|convict\w*|guilty|plead\w*|sentenc\w*|sue[sd]?|suing|lawsuits?|courts?|litigation|violat\w*|unlawful\w*|illegal\w*|crim(?:e|es|inal\w*)|settle[sd]?|settlement with|enforcement|offen[cs]es?|insider trading|manipulat\w*|spoofing|penalt\w*|judgments?|prohibition|arrest\w*|embezzl\w*|steal\w*|stole|stolen|thefts?|extradit\w*|ponzi|pyramid schemes?|scam\w*|disqualif\w*|orders? against|seiz\w*|forfeit\w*)\b/i;
/** What is done to somebody, asked of them or said about them without the name of an offence. */
const POINTS = /\b(?:warn(?:s|ed|ing)?|halt(?:s|ed|ing)?|revok\w*|sanction\w*|ban(?:s|ned|ning)?|bar(?:s|red)|orders|ordered|fin(?:es|ed)|scheme run|conduct of|investigat\w*|inquiry into|probe|letter to|statement (?:on|about)|action over|blocking property|undertakings? from|(?<!clinical )trials?|jail\w*|prison\w*|caught|dismiss\w*|resign\w*|removed|undisclosed)\b/i;
/** Here somebody is the matter, or the one who speaks, without being accused of anything. */
const ABOUT_SOMEBODY = /\b(?:pardon\w*|clemency|commut\w*|nominat\w*|accountab\w*|visas?|custody|detention|asylum|proceedings|respect to|release of|matter|appoint\w*|designation of|names|named|removing|removal of|risks? from|protection for|clearance|(?:statement|remarks|message|speech|address|letter|sold|owned|led) (?:by|from)|(?:call|meeting|interview|visit|talks) (?:between|with|of|by)|death of|passing of|memory|honou?r\w*|tribute|congratulat\w*|welcom\w*)\b/i;
/** An office that looks into a deal accuses nobody. */
const A_DEAL = /\b(?:acquisition|merger|takeover|joint venture)\b/i;
/** Only a person is. */
const BEHIND_BARS = /\b(?:sentenced|arrest(?:s|ed)?|jail(?:s|ed)?|extradited|imprison\w*|prison|deport\w*|caught|disqualified|former|ex|retired|self-\w+)\b/i;
/** What only ever says who somebody is. */
export const PERSON = /\b(?:man|men|woman|women|he|she|his|her|him|former|ceo|cfo|chief|executives?|officers?|directors?|(?:co-)?founders?|owners?|presidents?|traders?|brokers?(?!-dealers?)|advis[eo]rs?|employees?|accountants?|attorneys?|lawyers?|doctors?|physicians?|pharmacists?|residents?|nationals?|citizens?|individuals?|defendants?|persons?|couples?|brothers?|sisters?|husband|wife|sons?|nurses?|pastors?|influencers?|promoters?|ringleaders?|members?|operators?|head|engineers?|managers?|scientists?|professors?|officials?|business(?:man|men|woman|women)|landlords?)\b/i;
const TITLES = new Set(['mr', 'mrs', 'ms', 'dr', 'prof', 'sir', 'senator', 'governor', 'judge', 'mx', 'dame', 'lord', 'lady']), SMALL_IN_NAMES = new Set(['de', 'van', 'von', 'der', 'den', 'bin', 'al', 'la', 'del', 'di', 'da', 'ibn', 'ter']);
const LEGAL = new Set(['inc', 'corp', 'corporation', 'llc', 'ltd', 'limited', 'lp', 'llp', 'plc', 'ag', 'sa', 'nv', 'bv', 'co', 'company', 'gmbh', 'spa', 'se', 'asa', 'oyj', 'bancorp', 'bancshares', 'holdings', 's.a', 's.a.', 'b.v', 'b.v.', 'n.v', 'n.v.', 'l.p', 'l.p.']);
/** What a firm's or an office's name ends with. None of them is a family name as well. */
const FIRM = new Set(['bank', 'group', 'holding', 'capital', 'partners', 'fund', 'funds', 'trust', 'technology', 'technologies', 'systems', 'service', 'services', 'industries', 'international', 'global', 'energy', 'pharma', 'pharmaceutical', 'pharmaceuticals', 'therapeutics', 'lab', 'labs', 'laboratories', 'health', 'healthcare', 'hospital', 'clinic', 'medical', 'insurance', 'grid', 'foods', 'motors', 'airlines', 'airways', 'software', 'semiconductor', 'semiconductors', 'media', 'entertainment', 'electric', 'brands', 'products', 'networks', 'investments', 'ventures', 'logistics', 'chemicals', 'materials', 'solutions', 'devices', 'platforms', 'financial', 'securities', 'exchange', 'association', 'university', 'company', 'companies', 'entities', 'management', 'homes', 'farms', 'airport', 'railway', 'telecom', 'communications', 'properties', 'realty', 'advisors', 'associates', 'markets']);
/** After a firm's name in a title comes what it does, or nothing more of a name. */
const GOES_ON = new Set(['agrees', 'pays', 'settles', 'admits', 'pleads', 'charged', 'fined', 'ordered', 'enters', 'recalls', 'issues', 'voluntarily', 'expands', 'wins', 'faces', 'sued', 'will', 'must', 'receives', 'completes', 'sells', 'buys', 'acquires', 'merger', 'takeover', 'case', 'inquiry', 'entities', 'to']);
/** Places of two words that are names by themselves. */
const PLACE = /\b(?:San (?:Antonio|Diego|Francisco|Jose|Juan|Marino)|Los Angeles|Santa (?:Barbara|Clara|Cruz|Fe|Monica)|(?:El|Las|Des|Fort|Baton|Hong|Cook|Marshall|Saint|St\.?|Martha's|Rio|Abu|New) (?:Paso|Vegas|Moines|Worth|Rouge|Kong|Islands|Louis|Paul|Petersburg|Vineyard|de|Dhabi|Orleans)|Sri Lanka|Costa Rica|Puerto Rico|Camp David|Guantanamo Bay|Long Island|Pearl Harbor|Wall Street)\b/giu;
/** After a firm's name as well, and part of nobody's. */
const SMALL = /^(?:about|for|in|as|at|after|into|its|before|under|than|that|which|because|due|following|during|without)$/;
/** Months and days stand behind a name as well: "… Monday". */
const DAY = /^(?:january|february|march|april|may|june|july|august|september|october|november|december|monday|tuesday|wednesday|thursday|friday|saturday|sunday)$/;
/** The public, as those who are protected: it is nobody in particular. */
const PUBLIC = /^(?:investors|consumers|customers|patients|taxpayers|users|workers|borrowers|depositors|policyholders|homeowners|shareholders|stockholders|people|families|children|adults|farmers|americans|citizens)$/, FOR_THEM = /\b(?:from|to|for|of|on|in|protects?|protecting|promoting|supporting|misleading|defraud(?:ing|ed)?|harm(?:ing|s|ed)?|help(?:s|ing)?|warns)(?:\s+(?!(?:two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|\d+)\b)[\p{L}.-]+){0,3}\s+$/iu;
/** Here a word for a person means none. */
const OF_NOBODY = /\b(?:insider (?:trading|dealing)|executive (?:departments?|orders?|office|branch|agenc\w+)|pilot (?:program(?:me)?s?|projects?|schemes?|phases?|stud(?:y|ies)|tests?)|(?:investor|consumer|patient|worker|whistleblower) (?:advisory|protections?|education|alerts?|bulletins?|advocate|safety|confidence|awards?|program(?:me)?))\b/gi;
/** A rule for a whole trade accuses nobody and means nobody, though it says whom it is for. */
const A_RULE = /^(?:the )?[\p{L}\p{N} .]{2,40}?\b(?:proposes|adopts|approves|finalizes|publishes|issues|extends|seeks|requests|rescinds|removes|amends|updates|provides|clarifies|consults)\b.*\b(?:rules?|rulemaking|amendments?|guidance|propos(?:als?|ed)|comments?|no-action|relief|advisory|exemptions?|framework|requirements?|standards?|reforms?)\b/iu;
const TRADE = /^(?:investment|broker|dealer|broker-dealer|advis[eo]r|trader|director|executive|manager|operator|participant|member|holder|owner|customer|investor|accountant|auditor|issuer|lender|borrower|registrant|merchant|introducing)s?$/, ONE_OF_THEM = /\b(?:former|ex|his|her|their|ceo|cfo|chief|departure|appoint\w*|names|resign\w*|dismiss\w*)\b/i;
const TRADED = /^(?!(?:un)?registered|limited|related|affiliated|united|combined|proposed|listed|branded|undeclared|based).*ed$/, NUMBER = /^(?:two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|dozens?|several|\d{1,2})$/i, NOT_A_THING = /^(?:in|for|with|to|over|on|after|by|from|plead|pleads|sentenced|charged|indicted|convicted|arrested|admit|face|get|barred|fined|sued|agree|ordered)$/;
/** After "to" these are what is done, and no name. */
const TO_DO = /^(?:pay|close|sell|end|hold|block|stop|cut|lead|serve|win|help|aid|guard|grant|hire|bring|return|rule|speed|start|test|train|treat|trade|use|vote|weigh|limit|list|lift|lend|host|handle|hear|face|ease|curb|drop|bar|ban|back|act|add|mark|move|name|open|order|pass|place|plan|push|raise|reach|read|rest|review|sign|split|spend|state|step|strike|support|swap|take|talk|tap|tell|turn|wait|warn|work)$/;
/** What is done to whoever comes right behind it. */
const DONE = /^(?:charges|sues|fines|sanctions|orders|bars|bans|warns|against|of)$/, DONE_TO = /^(?:charges|sues|fines|finds|sanctions|orders|bars|bans|warns|halts|against|with|of|to|from|by|and|on|over|v|vs)$/;

/** What is said of whoever stands before it. */
const DONE_BY = /^(?:sentenced|charged|convicted|pleads|pleaded|arrested|indicted|extradited|barred|banned|fined|admits|admitted|agrees|ordered|gets|faces|jailed|sued|caught|found|settles|pays|must|resigns|leaves|accused|guilty)$/;

const spaced = (w: Word): boolean => /^\s+$/.test(w.gap) || w.gap === '. ';
const mayBe = (w: Word): boolean => !w.known || w.surname || w.first || w.initials;
const first = new RegExp(FIRST_NAME.source, 'u'), isFirst = (w: Word): boolean => first.test(`${w.text[0]!}${w.text.slice(1).toLowerCase()} `);
/** Words with a capital next to each other, each run of them by itself. The small words of a name don't part it. */
function runsOf(words: readonly Word[]): Word[][] {
  const out: Word[][] = [];
  let run: Word[] = [], through = false;
  for (const w of words) {
    if (run.length > 0 && SMALL_IN_NAMES.has(w.small) && !w.capital && spaced(w)) { through = true; continue; }
    const on = run.length > 0 && (spaced(w) || (w.gap === ', ' && LEGAL.has(w.small)));
    if (!w.capital || !on) { if (run.length > 0 && (!through || !w.capital || !on)) out.push(run); run = []; }
    if (w.capital) run.push(w);
    through = false;
  }
  if (run.length > 0) out.push(run);
  return out;
}

/** What the office's own sentences say of who is who: there a capital is a name, and a word that is also written small is none. */
interface Told { people: ReadonlySet<string>; firms: readonly (readonly string[])[]; small: ReadonlySet<string> }
function toldBy(lines: readonly string[], stocks: Stocks): Told {
  const people = new Set<string>(), firms: string[][] = [], small = new Set<string>();
  for (const line of lines) {
    const words = wordsIn(line);
    for (const w of words) if (!w.capital) for (const p of [w.small, ...w.small.split('-')]) small.add(p);
    for (const m of line.matchAll(/\(([^()]{2,60})\)/g)) if (/\b(?:Inc|Corp|Corporation|LLC|Ltd|Limited|LP|LLP|PLC|plc|AG|SA|NV|Co|Bank|Group)\b\.?,? $/.test(line.slice(0, m.index))) firms.push(wordsIn(m[1]!).map(w => w.small));
    for (const run of runsOf(words)) {
      // "Yesterday", "Former Judge": what stands before the name.
      let from = 0, called = false;
      for (; from < run.length; from++) { const w = run[from]!, who = w.person || TITLES.has(w.small); if (!who && (!w.known || mayBe(w))) break; called ||= who; }
      const name = run.slice(Math.min(from, run.length)), last = name.at(-1);
      if (!last || stocks.firm(name.map(w => w.text).join(' ')) || name.map(w => w.text).join(' ').replace(PLACE, '') === '') continue;
      const legal = name.findIndex(w => LEGAL.has(w.small)), ends = FIRM.has(last.small) ? !(name.length === 2 && (isFirst(name[0]!) || name[0]!.first)) : last.known && !mayBe(last) && !last.person && !last.place && !DAY.test(last.small);
      if (name.length > 1 && (legal > 0 || ends)) { firms.push(name.map(w => w.small)); continue; }
      let to = name.length;
      while (to > 0 && name[to - 1]!.known && !mayBe(name[to - 1]!)) to--;
      const core = name.slice(0, to), strange = core.some(w => !w.known && !w.initials);
      if (core.length > 1 ? strange || core.some((w, k) => (w.first || isFirst(w) || w.initials) && core.slice(k + 1).some(x => mayBe(x))) : called && strange) for (const w of core) if (!w.known || w === core.at(-1)) people.add(w.small);
    }
  }
  return { people, firms, small };
}

/** "Ember Grid / Kite Homes merger inquiry": only firms merge, though somebody can buy one. */
const MERGER = /^([^/]+) \/ ([^/]+) merger inquiry$/;
/** A firm of the list, another firm, body or place, or an ordinary word, which the office itself writes small. None of these is a person's name, though the last can be a word for one. */
type Is = 'stock' | 'firm' | 'plain' | null;
function namedOtherwise(title: string, words: readonly Word[], told: Told, stocks: Stocks): Is[] {
  const is = words.map((): Is => null), mark = (from: number, to: number, as: Is): void => { for (let k = from; k < to; k++) is[k] ??= as; };
  for (let k = 0; k < words.length; k++) for (let n = Math.min(5, words.length - k); n > 0; n--) {
    const last = words[k + n - 1]!;
    // "Corvin Marrick" is nobody's firm, though one is called Marrick.
    const before = words[k - 1], aName = n === 1 && before !== undefined && spaced(words[k]!) && before.capital && !before.person && is[k - 1] === null && (!before.known || before.first || before.initials || isFirst(before)), goesOn = words[k + 1];
    if (n === 1 && words[k]!.first && goesOn?.capital && spaced(goesOn) && goesOn.surname && !goesOn.person && !FIRM.has(goesOn.small)) continue;
    if (words[k]!.capital && !aName && stocks.firm(title.slice(words[k]!.at, last.at + last.text.length))) { mark(k, k + n, 'stock'); k += n - 1; break; }
  }
  for (const firm of told.firms) {
    const legal = firm.findIndex(w => LEGAL.has(w)), bare = legal > 0 ? firm.slice(0, legal) : firm;
    for (let k = 0; k < words.length; k++) {
      let n = 0;
      while (n < firm.length && words[k + n]?.small === firm[n]) n++;
      // The whole name, or its beginning up to a word that a firm's name ends with, or its first word alone.
      while (n > 1 && n < bare.length && !FIRM.has(firm[n - 1]!)) n--;
      if (n > 1 || (n === 1 && !told.people.has(firm[0]!) && words[k]!.capital)) mark(k, k + n, 'firm');
    }
  }
  const merger = MERGER.exec(title);
  if (merger) {
    const cut = merger[1]!.length;
    for (const part of [words.filter(w => w.at < cut), words.filter(w => w.at > cut).slice(0, -2)]) if (part.length === 1 || part.some(w => FIRM.has(w.small) || LEGAL.has(w.small) || (w.known && !mayBe(w)))) for (const w of part) is[words.indexOf(w)] ??= 'firm';
  }
  for (const m of title.matchAll(PLACE)) words.forEach((w, k) => { if (w.at >= m.index && w.at < m.index + m[0].length) is[k] ??= 'firm'; });
  words.forEach((w, k) => {
    if (w.small.split('-').every(p => told.small.has(p))) is[k] ??= 'plain';
    if (LEGAL.has(w.small)) is[k] ??= 'firm';
    // A firm by the end of its name, where nothing of a name goes on behind it.
    const next = words[k + 1];
    if (!w.capital || !(LEGAL.has(w.small) || (FIRM.has(w.small) && (!next || !next.capital || !spaced(next) || GOES_ON.has(next.small) || DONE_TO.test(next.small) || SMALL.test(next.small))))) return;
    let from = k;
    while (from > 0 && k - from < 3 && words[from - 1]!.capital && (spaced(words[from]!) || from === k) && mayBe(words[from - 1]!) && !words[from - 1]!.person) from--;
    if (from < k && !/['\u2019]s$/i.test(title.slice(words[k - 1]!.at, w.at).trim()) && !(from > 0 && words[from - 1]!.person) && !words.slice(from, k).some((x, n) => (isFirst(x) || x.initials) && n < k - from - 1)) mark(from, k + 1, 'firm');
  });
  return is;
}

/**
 * Whether a title may point at a person. `lines`: the office's own sentences under it, which say who is who; often there are none. `strict`: as the register says of an office.
 */
export function mayNameAPerson(title: string, lines: readonly string[], stocks: Stocks, strict = false): boolean {
  if (stocks.person(title)) return true;
  const words = wordsIn(title), told = toldBy(lines, stocks), is = namedOtherwise(title, words, told, stocks), named = (k: number): boolean => is[k] !== null, someone = (k: number): boolean => words[k]!.person && (is[k] === null || is[k] === 'plain');
  if (/(?!\p{Script=Latin})\p{L}/u.test(title)) return true; // other letters than ours
  const accuses = CASE.test([title, ...lines].join(' ')) || (POINTS.test(title) && !A_DEAL.test(title)), somebody = ABOUT_SOMEBODY.test(title), strange = (k: number): boolean => !words[k]!.known && !words[k]!.initials && words[k]!.capital && !named(k);
  const alone = (k: number): boolean => {
    const w = words[k]!, before = words[k - 1], next = words[k + 1];
    return !(before?.small === 'to' && TO_DO.test(w.small)) && (!before || !spaced(w) || ((strict ? DONE_TO : DONE).test(before.small) && !(before.small === 'of' && /^(?:merger|acquisition|takeover|purchase|sale|unit|state|city|bank|department|ministry|court)$/.test(words[k - 2]?.small ?? '')))) && (!next || !next.capital || !spaced(next) || /^(?:With|For|Over|To|In|On|After|And|From|At|By|As)$/.test(next.text) || DONE_BY.test(next.small));
  };
  for (let k = 0; k < words.length; k++) {
    const w = words[k]!;
    if (!w.capital) continue;
    // Somebody whom the office's own sentences name.
    if (told.people.has(w.small) && is[k] !== 'stock') return true;
    if (strange(k) && (strict || accuses || somebody)) return true;
    let n = k + 1;
    while (words[n] && !words[n]!.capital && SMALL_IN_NAMES.has(words[n]!.small)) n++;
    const next = words[n], close = next?.capital && (spaced(next) || next.gap === ', ');
    if (w.small === 'will' && k === 0 && close && next.surname && !title.endsWith('?')) return true;
    if (close && is[n] !== 'stock') {
      if ((strange(k) && (strange(n) || (next.surname && !named(n)))) || (w.first && !named(k) && strange(n))) return true;
      if ((isFirst(w) && !w.place && is[k] !== 'stock') || (w.first && (!w.place || strict) && !named(k) && next.surname && !next.person && !named(n) && next.gap !== ', ')) return true;
      if (w.initials && mayBe(next) && !named(n)) return true;
      if ((TITLES.has(w.small) || someone(k)) && (TITLES.has(w.small) && w.small !== 'judge' ? true : strange(n) || next.initials)) return true;
    }
    // A name that is a word as well, and alone: "Charges Baker With", "Baker Sentenced".
    if ((strict || accuses) && w.surname && !named(k) && alone(k)) return true;
  }
  if (!strict && !accuses) return false;
  if (BEHIND_BARS.test(title)) return true;
  const plain = title.replace(OF_NOBODY, m => ' '.repeat(m.length)), rule = A_RULE.test(title) && !accuses && !ONE_OF_THEM.test(title);
  return words.some((w, k) => (someone(k) && plain[w.at] !== ' ' && !(PUBLIC.test(w.small) && FOR_THEM.test(title.slice(0, w.at))) && !(rule && w.small.split('-').every(p => TRADE.test(p) || !wordsIn(p)[0]?.person)))
    || (w.small === 'national' && k > 0 && words[k - 1]!.place && words[k - 1]!.capital) || (NUMBER.test(w.text) && words[k + 1] !== undefined && (NOT_A_THING.test(words[k + 1]!.small) || TRADED.test(words[k + 1]!.small))));
}

export const KEPT_OUT = ['it speaks to a writer', 'it may point at a person'] as const;
export type KeptOut = (typeof KEPT_OUT)[number];
export const keptOut = (title: string, lines: readonly string[], stocks: Stocks, strict = false): KeptOut | null => (speaksToAWriter(title) ? KEPT_OUT[0] : mayNameAPerson(title, lines, stocks, strict) ? KEPT_OUT[1] : null);
