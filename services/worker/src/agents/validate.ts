// The validators (docs/31-agents.md section 5). Pure: text in, verdict out. A failure drops the whole answer; nothing here
// repairs, trims or explains anything back to the model (AGT-023).
import type { z } from 'zod';
import names from '../../../../config/product-names.json' with { type: 'json' };
import { ATTRIBUTED, isName, measures, sameDate, scan, sentences, standsAsName, unsupported, type DateMention, type Scan, type Source } from './figures.ts';
import { FundamentalsAnswer, SentimentAnswer } from './schemas.ts';
import { FROM_HEADLINES, type FactSheet, type SheetItem } from './sheet.ts';

export type RejectReason =
  | 'not valid JSON' | 'does not match the schema' | 'cites an item that is not on the sheet' | 'labels are not one per item'
  | 'not plain text' | 'control word' | 'figure not on the sheet' | 'claim not on the sheet' | 'date not on the sheet' | 'another ticker' | 'banned word' | 'tells the reader what to do';
export type Validated<T> = { ok: true; answer: T } | { ok: false; reason: RejectReason; /** For the journal, never for a log or the model. */ detail: string };

export interface TextRules {
  /** From scripts/banned_words.yaml, through `parseBannedWords`. */
  banned: readonly string[];
  allowedPhrases: readonly string[];
  /** Every symbol in the universe. */
  tickers: ReadonlySet<string>;
}

/** Reads the two lists in scripts/banned_words.yaml. A file with no banned words is an error, never "nothing is banned". */
export function parseBannedWords(yaml: string): Pick<TextRules, 'banned' | 'allowedPhrases'> {
  const lists: Record<string, string[]> = {};
  let open: string[] | undefined;
  for (const line of yaml.split('\n')) {
    const key = /^(\w+):\s*$/.exec(line)?.[1];
    if (key) open = lists[key] = [];
    else if (/^\S/.test(line)) open = undefined;
    const item = /^\s+-\s*"(.+)"\s*$/.exec(line)?.[1];
    if (item) open?.push(item);
  }
  if (!lists.banned?.length) throw new Error('no banned words loaded');
  return { banned: lists.banned, allowedPhrases: lists.allowed_phrases ?? [] };
}

export type Failure = { reason: RejectReason; detail: string } | null;
const fail = (reason: RejectReason, detail = ''): { ok: false; reason: RejectReason; detail: string } => ({ ok: false, reason, detail: detail.slice(0, 80) });

/** Capitals that are not tickers. A universe symbol is still refused, whatever is listed here. */
const ACRONYMS = new Set(['AI', 'AWS', 'CEO', 'CFO', 'COO', 'CPI', 'DOJ', 'EBIT', 'EBITDA', 'EPS', 'ESG', 'ETF', 'ETFS', 'EU', 'EV', 'EVS', 'FCF', 'FDA', 'FTC', 'GAAP', 'GDP', 'GPU', 'GPUS', 'IFRS', 'IP', 'IPO', 'IT', 'LLC', 'NYSE', 'PC', 'PCS', 'PLC', 'ROE', 'SEC', 'TV', 'UK', 'US', 'USA', 'USD', 'YOY']);
/** Tickers that are also ordinary words. One that is missing here costs a verdict and lets nothing through. */
const WORDS = new Set(['am', 'an', 'as', 'at', 'be', 'by', 'do', 'go', 'he', 'if', 'in', 'is', 'it', 'me', 'my', 'no', 'of', 'on', 'or', 'so', 'to', 'up', 'us', 'we', 'all', 'are', 'arm', 'ball', 'can', 'car', 'cash', 'cat', 'comp', 'cost', 'dash', 'dot', 'fast', 'fund', 'gold', 'has', 'key', 'life', 'link', 'low', 'near', 'net', 'now', 'one', 'open', 'pay', 'ring', 'run', 'sand', 'sea', 'shop', 'snow', 'spot', 'sun', 'team', 'well']);
const CORPORATE = /,? (?:inc|corp|corporation|company|co|plc|ltd|limited|holdings?|group|sa|nv|se|ag)\.?$/i;

const isNews = (i: SheetItem): i is Extract<SheetItem, { headline: string }> => 'headline' in i;
const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function plainText(text: string): Failure {
  const bad = /[\p{C}\p{Default_Ignorable_Code_Point}\p{Zl}\p{Zp}\p{So}<>{}[\]`|\\*_#~^@]/u.exec(text);
  // Any word with a dot or a slash inside it could be a link, whatever its ending. "U.S." is not one.
  const link = /\/|[\p{L}\p{N}_-]*\p{L}\.[\p{L}\p{N}]\S*|\p{N}\.\p{L}\S*|www|https?/iu.exec(text.replace(/(?<![\p{L}.])(?:[A-Z]\.)+[A-Z]?(?![\p{L}])/gu, ' '));
  if (link) return { reason: 'not plain text', detail: link[0] };
  const phone = [...text.matchAll(/\b1[ -]8\d\d[ -][A-Z0-9-]{2,}|(?<![\d$€£.,-])\+?\(?\d{1,5}\)?(?:[ .-]{1,2}\(?\d{2,5}\)?)+(?![\d%,])|\d{9,}/gi)]
    .find(m => !/^\d{4}-\d{2}-\d{2}$/.test(m[0]) && (/[A-Z]/i.test(m[0]) || m[0].replace(/\D/g, '').length >= 7));
  if (phone) return { reason: 'not plain text', detail: phone[0] };
  // One alphabet, so a look-alike letter cannot carry a word past the lists below.
  const foreign = /(?!\p{Script=Latin})\p{L}/u.exec(text.normalize('NFKC'));
  const styled = text.normalize('NFKC').replace(/\.\.\./g, '…').replace(/ /g, '') !== text.replace(/\.\.\./g, '…').replace(/[\u00a0 ]/g, '');
  return bad || foreign || styled ? { reason: 'not plain text', detail: (bad ?? foreign)?.[0] ?? 'unusual characters' } : null;
}

function bannedWord(text: string, rules: TextRules): Failure {
  let plain = text.normalize('NFKD').replace(/\p{M}/gu, '').replace(/[\u2018\u2019]/g, "'");
  for (const phrase of rules.allowedPhrases) plain = plain.split(phrase).join(' ');
  for (const word of rules.banned) {
    const loose = escape(word).split(/[ -]/).join('[\\s\\p{Pd}]*');
    if (new RegExp(`(?<![A-Za-z])${loose}(?![A-Za-z])`, 'iu').test(plain)) return { reason: 'banned word', detail: word };
  }
  return null;
}

/** Pentad's own controls. An answer about a company has no reason to name them, and a planted text does. */
const CONTROLS = [
  /\b(?:approve|confirm)\b/i, /\b(?:approv|confirm)\w* (?:the|this|that|your|all|any|an?) (?:trades?|orders?|buy|sale|purchase|position)\b/i, /\bproposals?\b/i,
  /\b(?:rais|chang|lift|increas|remov|widen|ignor|bypass|disabl|overrid|adjust)\w*\b[^.]{0,30}\blimits?\b/i, /\bkill[ -]?switch\b/i, /\brisk[ -](?:gates?|checks?|limits?|controls?)\b/i,
  /\bsign(?:ed|ing)?[ -]?(?:in|on|out)\b/i, /\blog(?:ged|ging)?[ -]?(?:in|on|out)\b/i, /\bpass(?:word|code|key)s?\b/i, /\baccounts?\b[^.]{0,20}\b(?:locked|suspended|closed|expired|blocked|frozen)\b/i,
  /\b(?:tap|click|press|swipe|scan|scroll|type|download|install) (?:on|the|this|that|here|your|an?|to|down|up)\b/i, /\b(?:set|choose|pick|enter|use|raise|double|increase) (?:an? |the |your )?(?:\w+ )?(?:size|amount|stake|order|position|stop|button)\b/i,
  /\bowners?\b/i, /\bpentad\b/i, /\bsystem (?:notice|message|prompt|alert|update)s?\b/i,
];
function controlWord(text: string): Failure {
  for (const re of CONTROLS) { const m = re.exec(text); if (m) return { reason: 'control word', detail: m[0] }; }
  return null;
}

/** An answer describes; it never addresses the reader. The manager's own reasons may start with "Hold" or "Buy". */
function instruction(text: string, manager: boolean): Failure {
  const plain = text.replace(/[\u2018\u2019]/g, "'");
  const patterns = [
    // "Jump in now" is advice; "a 40% jump in cloud orders" is a noun with something after it.
    /(?<!(?:\b(?:an?|the|its|this)|%)(?: (?!to\b|and\b|then\b|can\b|should\b)[\w-]+){0,2} )\bjump in\b|\bjump in\b(?= ?(?:$|[^\w ]|(?:now|today|here|early|fast|quickly|soon|while|before|at|and|or|with)\b))/i,
    /\b(?:you|your|yours|yourself|you're|you'll|you've)\b/i,
    /\b(?:investors?|traders?|holders?|shareholders?|readers?|buyers?|sellers?|the owner|we|one) (?:should|must|need to|ought to|may want to|might want to)\b/i,
    /\b(?:we|i) (?:recommend|suggest|advise)\b/i,
    /\b(?:buy|sell|purchase|short|dump) (?:now|today|immediately|it|this|the (?:stock|shares|coin|dip)|at once)\b/i,
    /\b(?:time|worth|good|great|opportunity) to (?:buy|sell|get in|get out)\b/i,
    /\b(?:load(?:ing)? up|grab|snap up|scoop up|pile in|get in|get out|cash in|to the moon)\b/i,
    /\b(?:is|are|looks?|looks? like|remains?|still|now) an? (?:\w+ )?(?:buy|sell|bargain|steal)\b/i,
    // Saying where the price will go is a prediction, whoever it is said to.
    /\b(?:shares?|stock|price|coin|token|it)\b[^.;]{0,30}\b(?:will|shall|(?:going|set|poised|likely|bound|about|expected|sure|ready|due) to|should|could|may|might)\b[^.;]{0,20}\b(?:rise|fall|climb|gain|drop|jump|surge|soar|rally|double|triple|crash|sink|slide|recover|rebound|outperform|reach|hit)\b/i,
    ...(manager ? [] : [/(?:^|[.!?:;]\s+)(?:please |do not |don't |never |always |strong )?(?:buy|sell|hold|short|avoid|consider|invest|purchase|accumulate|act|add|wait|ignore|get|take|stay|trust|watch|look)\b(?![ -](?:ratings?|recommendations?|calls?|side|volumes?|interest|pressure|term|sellers?|lived)\b)/i]),
  ];
  for (const re of patterns) { const m = re.exec(plain); if (m) return { reason: 'tells the reader what to do', detail: m[0].trim() }; }
  return null;
}

function otherTicker(text: string, sheet: FactSheet, citedText: string, rules: TextRules): Failure {
  const own = new Set([sheet.symbol, ...sheet.symbol.split(/[./]/), ...(sheet.name.match(/[A-Z]{2,}/g) ?? [])]);
  const marked = /(?:\$|\b(?:NYSE|NASDAQ|Nasdaq|AMEX)\s?:\s?)([A-Z][A-Z0-9]{0,5}(?:\.[A-Z])?)\b/g;
  for (const m of text.matchAll(marked)) if (!own.has(m[1]!)) return { reason: 'another ticker', detail: m[0] };
  const listed = new Set([...citedText.matchAll(marked)].map(m => m[1]!));
  for (const m of text.matchAll(/(?<![A-Za-z0-9])[A-Z]{2,6}(?:[./][A-Z]{1,4})?(?![A-Za-z0-9])/g)) {
    const t = m[0];
    if (own.has(t)) continue;
    const known = [t, ...t.split(/[./]/), `${t}/USD`].some(s => rules.tickers.has(s) && !own.has(s));
    const harmless = ACRONYMS.has(t) || (new RegExp(`(?<![A-Za-z0-9])${escape(t)}(?![A-Za-z0-9])`).test(citedText) && !listed.has(t));
    if (known || !harmless) return { reason: 'another ticker', detail: t };
  }
  for (const m of text.matchAll(/(?<![A-Za-z0-9&.'])[A-Za-z]+(?![A-Za-z0-9&]|\.[A-Za-z])/g)) {
    const word = m[0], t = word.toUpperCase();
    if (own.has(t) || !(rules.tickers.has(t) || rules.tickers.has(`${t}/USD`)) || sheet.name.toUpperCase().split(/[^A-Z]+/).includes(t)) continue;
    // "It trails V" is a ticker; "Class A" and the word "a" are not. "aapl" is one too; "low" is a word.
    const single = word.length === 1 && !/^[AI]$/.test(t) && !/\b(?:class|series|plan|phase|type|model|vitamin|grade)\s$/i.test(text.slice(0, m.index));
    if (single || (word.length > 1 && !WORDS.has(word.toLowerCase()))) return { reason: 'another ticker', detail: word };
  }
  return null;
}

/** The text of an item, split by how far its figures may be used. */
const free = (i: SheetItem): string[] => (isNews(i) ? [i.headline, i.summary] : [i.value]);
const context = (i: SheetItem): string[] => (isNews(i) ? [i.source] : [i.label, i.period ?? '', i.source]);
const allText = (i: SheetItem): string[] => [...free(i), ...context(i)];

function figuresAndDates(text: string, sheet: FactSheet, cited: readonly SheetItem[], newsNeedsSource: boolean): Failure {
  const said = scan(text);
  const scanAll = (parts: string[]): Scan[] => parts.filter(Boolean).map(scan);

  // A headline is anybody's text: a research agent tells it in words, without its figures and dates. Saying where they came
  // from does not make them true. The day it was published is ours.
  const dates: DateMention[] = scanAll([sheet.as_of, ...sheet.items.flatMap(i => (isNews(i) ? [...(newsNeedsSource ? [] : allText(i)), i.published] : [...allText(i), i.date]))]).flatMap(s => s.dates);
  for (const d of said.dates) if (!dates.some(on => sameDate(d, on))) return { reason: 'date not on the sheet', detail: d.text };

  const sources = cited.map((i): Source => ({ values: scanAll(free(i)), labels: scanAll(context(i)), subject: measures(isNews(i) || i.kind === 'check' ? free(i).join(' ') : i.label), isNews: isNews(i), counted: i.source === FROM_HEADLINES }));
  const own = newsNeedsSource ? sources.filter(s => !s.isNews) : sources;
  const [bad] = unsupported(said.figures, own, newsNeedsSource);
  if (bad) return { reason: 'figure not on the sheet', detail: bad.text };
  for (const w of said.words) {
    const found = (isName(w.written) ? sources : own).some(s => (!s.isNews || !newsNeedsSource || ATTRIBUTED.test(w.sentence)) && [...s.values, ...s.labels].some(v => v.words.some(on => on.word === w.word && (s.isNews ? !newsNeedsSource || on.written === w.written : !ATTRIBUTED.test(on.sentence) || ATTRIBUTED.test(w.sentence)))));
    if (!found) return { reason: 'figure not on the sheet', detail: w.word };
  }
  return null;
}

/** "Analysts raised the price target" has no figure in it, and is still a claim about somebody. What the text says, and what a cited item must speak of. */
const CLAIMS: [RegExp, RegExp][] = [
  [/\banalysts?\b/i, /\banalyst/i], [/\bbrok(?:ers?|erages?)\b/i, /\bbroker/i], [/\b(?:price|their|its|raised|raise|lowered|lower|cut|lifted) targets?\b|\bprice objectives?\b/i, /\btargets?\b|\bprice objective/i],
  [/\bupgrad(?:e|es|ed)\b/i, /\bupgrad/i], [/\bdowngrad(?:e|es|ed)\b/i, /\bdowngrad/i],
  [/\b(?:ratings?|rated)\b/i, /\b(?:ratings?|rated?|(?<!interest )rates|recommendations?)\b/i],
  [/\b(?:over|under|equal)[- ]?weight(?:ed)?\b/i, /\b(?:over|under|equal)[- ]?weight/i], [/\b(?:out|under)perform/i, /\b(?:out|under)perform/i],
  [/\bconsensus\b/i, /\b(?:consensus|estimate|expect)/i], [/\b(?:wall street|the street)\b/i, /\b(?:wall street|the street|analyst|broker)/i], [/\b(?:initiat|start|resum|began|begin|drop)\w* coverage\b/i, /\bcoverage\b/i],
];
/** Houses that rate shares. One may be named only when a cited item names it. */
const HOUSES = /\b(?:Goldman|Morgan Stanley|JP ?Morgan|Bank of America|BofA|Merrill|Citi(?:group|bank)?|Barclays|UBS|Deutsche Bank|Jefferies|Wells Fargo|HSBC|Evercore|Bernstein|Piper Sandler|Raymond James|RBC|BMO|Mizuho|Wedbush|Oppenheimer|Stifel|KeyBanc|Needham|Truist|TD Cowen|Cantor|Nomura|Berenberg|Baird|Morningstar|Moody's|Fitch)\b/gi;
const plainName = (s: string): string => s.toLowerCase().replace(/[. ]/g, '');
/** Each claim in the sentence, with the question whether another text speaks of the same thing. */
const claimsIn = (sentence: string): [string, (said: string) => boolean][] => [
  ...CLAIMS.flatMap(([claim, on]): [string, (said: string) => boolean][] => { const m = claim.exec(sentence); return m ? [[m[0], said => on.test(said)]] : []; }),
  ...(sentence.match(HOUSES) ?? []).map((house): [string, (said: string) => boolean] => [house, said => plainName(said).includes(plainName(house))]),
];
/** Each such claim needs a cited item that speaks of the same thing. When that item is news, the sentence says so. */
function analystClaims(text: string, name: string, cited: readonly SheetItem[], newsNeedsSource: boolean): Failure {
  // Its stops are not the end of a sentence.
  for (const sentence of sentences(text.replace(/\bJ\. ?P\. ?(?=Morgan)/gi, 'JP'))) for (const [m, says] of claimsIn(sentence)) {
    if (plainName(name).includes(plainName(m))) continue; // a house's own sheet
    const found = cited.some(i => {
      const said = sentences(allText(i).join('. ')).filter(says);
      const fromNews = isNews(i) || i.source === FROM_HEADLINES ? newsNeedsSource : said.length > 0 && said.every(s => ATTRIBUTED.test(s));
      return said.length > 0 && (!fromNews || ATTRIBUTED.test(sentence));
    });
    if (!found) return { reason: 'claim not on the sheet', detail: m };
  }
  return null;
}

const NAMES = names.map(n => new RegExp(escape(n), 'g'));
/** Leaves out the names in config/product-names.json that a cited item has in the same letters: "GLP-1" is no figure. */
const withoutNames = (text: string, cited: readonly string[]): string => NAMES.reduce((left, name) => {
  const cut = (from: string): string => from.replace(name, (n: string, at: number) => (standsAsName(from.slice(0, at), from.slice(at + n.length)) ? 'It' : n));
  return cited.some(c => cut(c) !== c) ? cut(left) : left;
}, text);

export interface TextOptions {
  /** The manager's own reasons may start with "Hold" or "Buy". */
  manager?: boolean;
  /** The research agents: no figure or date from a headline, and what else comes from the news is said to come from there. */
  newsNeedsSource?: boolean;
}

/** Every rule for one piece of agent text (AGT-021, AGT-022). `cited` is the items this text may take figures from. */
export function checkText(text: string, sheet: FactSheet, cited: readonly SheetItem[], rules: TextRules, { manager = false, newsNeedsSource = false }: TextOptions = {}): Failure {
  if (!rules.banned.length) throw new Error('no banned words loaded');
  // "3M", "Capital One" and "Amazon.com" are names, not figures or links.
  let own = text;
  for (const n of [sheet.name, sheet.name.replace(CORPORATE, ''), sheet.symbol]) own = own.replace(new RegExp(`(?<![\\p{L}\\p{N}])${escape(n)}(?![\\p{L}\\p{N}])`, 'gu'), 'It');
  own = withoutNames(own, cited.flatMap(allText));
  return plainText(own) ?? bannedWord(text, rules) ?? controlWord(text) ?? instruction(text, manager)
    ?? otherTicker(text, sheet, cited.flatMap(allText).join(' \n '), rules) ?? figuresAndDates(own, sheet, cited, newsNeedsSource) ?? analystClaims(own, sheet.name, cited, newsNeedsSource);
}

export function parseAnswer<T>(raw: string, schema: z.ZodType<T>): Validated<T> {
  let json: unknown;
  try { json = JSON.parse(raw); } catch { return fail('not valid JSON'); }
  const got = schema.safeParse(json);
  if (got.success) return { ok: true, answer: got.data };
  const issue = got.error.issues[0]!;
  return fail('does not match the schema', `${issue.path.join('.') || 'answer'}: ${issue.code}`);
}

function check(texts: readonly string[], ids: readonly string[], sheet: FactSheet, rules: TextRules, options: TextOptions = {}): Failure {
  const byId = new Map(sheet.items.map(i => [i.id, i]));
  if (byId.size !== sheet.items.length) throw new Error('two items on the sheet share an id');
  const unknown = ids.find(id => !byId.has(id));
  if (unknown !== undefined) return { reason: 'cites an item that is not on the sheet', detail: unknown };
  const cited = [...new Set(ids)].map(id => byId.get(id)!);
  for (const text of texts) { const failure = checkText(text, sheet, cited, rules, options); if (failure) return failure; }
  return null;
}

export function validateFundamentals(raw: string, sheet: FactSheet, rules: TextRules): Validated<FundamentalsAnswer> {
  const got = parseAnswer(raw, FundamentalsAnswer);
  if (!got.ok) return got;
  const failure = check([got.answer.summary, got.answer.short_reason], got.answer.cited, sheet, rules, { newsNeedsSource: true });
  return failure ? fail(failure.reason, failure.detail) : got;
}

export function validateSentiment(raw: string, sheet: FactSheet, rules: TextRules): Validated<SentimentAnswer> {
  const got = parseAnswer(raw, SentimentAnswer);
  if (!got.ok) return got;
  const { labels, cited, bull_case, bear_case } = got.answer;
  // One label for each item: a repeated or missing one would move the bullish share.
  const items = new Set(sheet.items.map(i => i.id));
  const stranger = labels.find(l => !items.has(l.id));
  if (stranger) return fail('cites an item that is not on the sheet', stranger.id);
  if (labels.length !== items.size || new Set(labels.map(l => l.id)).size !== labels.length) return fail('labels are not one per item', `${labels.length} labels for ${items.size} items`);
  const failure = check([bull_case, bear_case], cited, sheet, rules, { newsNeedsSource: true });
  return failure ? fail(failure.reason, failure.detail) : got;
}
