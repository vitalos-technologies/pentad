// The checker of the analyst's page (INT-040; ADR-037 point 4). Pure: text in, verdict out. Each clause of a statement stands only when one line of
// ours, or one sentence of a page, among the items it names bears out all of it: its figures, days, names, words and the way things went. An opinion with
// "may" is free in how it may turn out, and in nothing else. Every doubt drops it, nothing is mended, and when more than a third goes, the whole answer
// goes. A reason never holds a word of the model.
import { speaksToAWriter } from '../../agents/clean.ts';
import { fail, parseAnswer, type Validated } from '../../agents/validate.ts';
import { AnalystAnswer, LISTS, type Kind, type ListName, type Said } from './answer.ts';
import { counted, figuresOf, held, keyOf, measureOf, measuresIn, movesOf, pairsOf, readable, type Day, type Figure } from './figures.ts';
import type { Item, Sheet } from './sheet.ts';

export const LONGEST = 160;
/** A list is short, or nobody reads it. What comes after counts as dropped. */
const MOST_IN_A_LIST = 5;
/** With every item of the sheet behind it, any figure would be there somewhere. */
const MOST_ITEMS = 4;

export const WHYS = [
  'no items', 'too many items', 'an item that is not on the sheet', 'too long', 'nothing said', 'said twice', 'too many in one list', 'letters that are not plain', 'a link, markup or code', 'a banned word', 'a promise', 'advice', 'a price target', 'a forecast as a fact',
  'words to a reader', 'the kind does not fit its items', 'not said to be reported', 'a missing reading taken for one', 'a figure that its items do not have', 'a day that its items do not have', 'a name that its items do not have', 'a name that is left out', 'a word that only its items could bear out',
  'the other way round', 'a not that is left out or added', 'surer than its items', 'a quotation that is not one', 'a claim without its speaker', 'not said to be inferred',
] as const;
export type Why = (typeof WHYS)[number];

/** scripts/banned_words.yaml */
export interface Banned { banned: readonly string[]; allowed: readonly string[] }
export function bannedFrom(yaml: string): Banned {
  const under = (key: string): string[] => [...(new RegExp(`^${key}:\\n((?:[ \\t]+.*\\n|\\n)*)`, 'm').exec(`${yaml}\n`)?.[1] ?? '').matchAll(/^\s*- "(.*)"\s*$/gm)].map(m => m[1]!);
  const got = { banned: under('banned'), allowed: under('allowed_phrases') };
  if (!got.banned.length) throw new Error('the list of banned words could not be read');
  return got;
}
const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const squashed = (s: string): string => s.toLowerCase().replace(/[^a-z]/g, '');
/** Whole words, whatever stands between them; a long one also when it was pulled apart. */
const isBanned = (text: string, { banned }: Banned): boolean =>
  banned.some(b => new RegExp(`(?<![a-z])${b.split(/[ -]/).map(escape).join('[\\s,.;:-]*')}(?![a-z])`, 'i').test(text) || (squashed(b).length > 9 && squashed(text).includes(squashed(b))));

const any = (...words: string[]): RegExp => new RegExp(`\\b(?:${words.join('|')})\\b`, 'i');

// ---------- what no statement may hold ----------
const CODE = /[<>{}[\]`|\\*_#=~^@]|https?:|\bwww\.|\bhxxp|\bjavascript:|\bdot (?:com|net|org|io|co|xyz|info)\b|[a-z0-9-]{2,}\.[a-z]{2,}\b|\b(?=\w*\d)(?=\w*[a-z])\w{16,}\b|\b\d{3}[-. ]\d{3,4}(?:[-. ]\d{4})?\b|&\w+;/i;
const SPELLED = /(?<![\w.])\w(?:[ .-]\w){3,}(?!\w)/;
const PROMISE = any('(?:no|zero|without) risks?', "can(?:no|')?t (?:fail|miss)", 'cannot (?:fail|miss)', 'assured(?:ly)?', 'fool-?proof', 'sure(?:ly)?', 'definite(?:ly)?', 'undoubted(?:ly)?', '(?:no|without|beyond) (?:a )?doubt', 'inevitabl[ey]', 'unstoppable', 'risk ?less');
const TRADE = 'buy(?:ing)?|sell(?:ing)?|add(?:ing)?|trim(?:ming)?|exit(?:ing)?|reduc(?:e|ing)|increas(?:e|ing)|hold(?:ing)?(?: on)?|accumulat(?:e|ing)|avoid(?:ing)?|short(?:ing)?|invest(?:ing)?|cut(?:ting)?|clos(?:e|ing)|tak(?:e|ing) (?:a )?(?:profits?|positions?|stakes?)|own(?:ing)?|dump(?:ing)?|get(?:ting)? (?:in|out)|stay(?:ing)? (?:in|away|out)';
const ADVICE = [
  new RegExp(`(?:^|[.;:!?,]\\s*|\\b(?:so|then|and|please|now|always|never|just|do not|don't) )(?:buy|sell|add|trim|exit|avoid|hold|accumulate|dump|reduce|short|load up|get (?:in|out)|go (?:long|short|all)|invest|double down|take (?:profits?|a (?:position|stake))|stay (?:in|away|out)|steer clear|act|hurry|switch|rotate|stock up|bet|back|own)\\b(?! (?:of|than|side|orders?|back)\\b)`, 'i'),
  new RegExp(`\\b(?:should|must|ought to|needs? to|ha(?:s|ve) to|had better|do(?:es)? well to|worth|time to|moment to|reason to|chance to|consider(?:ing)?|recommend\\w*|advis\\w*|suggest\\w*|urg(?:e|es|ed|ing)|(?:best|wise|right|prudent|sensible|smart|tempting|attractive) to|in favou?r of|makes? sense)\\b.{0,40}\\b(?:${TRADE})\\b`, 'i'),
  /\b(?:is|are|looks?|remains?|makes?|seems?|as|like|rated?|a|an) (?:a |an |it )?(?:strong |clear |good |great |solid |long-term |screaming )?(?:buy|sell|bargain|steal|must-?(?:have|own))\b(?! side)/i, /\b(?:strong|clear|good|great) (?:buy|sell)\b|\b(?:buy(?:ing)?|sell(?:ing)?|entry|exit) (?:signals?|ratings?|opportunit\w+|recommendations?|points?|calls?|zones?)\b/i,
  /\b(?:should|must(?! (?:report|file))|ought|had better|(?:good|right|best|ideal) (?:time|moment|choice|move|bet|investment|place for)|now is the time|(?:find|offers?|represents?|good|great) value|attractive(?:ly)?|deserv\w+|patience|worth (?:a|the|an) \w+|(?:do not|don't|no need to) (?:wait|worry|panic|miss)|too good to|get ahead of|patient (?:buyers|investors|holders)|(?:buyers|investors|holders) (?:may|might|could|can) (?:want|wish|like|consider|do well))\b/i,
  /\b(?:top picks?|act now|don't miss|do not miss|not too late|before it'?s too late|buy the dip|load up|ready to (?:buy|sell))\b/i,
];
const TARGET = /\bprice (?:target|objective|goal)s?\b|\btarget(?:ed)? (?:price|of|at)\b|\b(?:fair|intrinsic|true|real) (?:value|worth)\b|\bworth (?:\w+ ){0,2}[$£€]?\d|\b(?:under|over|mis)-?(?:valued|priced)\b|\b(?:upside|cheap|bargain|expensive)\b/i;
/** A day that is set may be told in the future tense. Nothing else may. */
const PLANNED = '(?:not )?(?:also |then |next )?(?:report|publish|release|hold|meet|pay|vote|decide|announce|present|open|close|end|expire|begin|start|take effect|retire|step down|join|take over|replace|succeed|launch|be (?:published|released|held|paid|reported|announced|due|out))\\b';
const FORECAST = new RegExp(`(?:\\b(?:will|shall)|'ll) (?!${PLANNED})|\\bwon't\\b|\\b(?:is|are|was|were|looks?|seems?) (?:going|set|bound|poised|about|destined|headed|heading|primed) (?:to|for)\\b|\\b(?:is|are|was|were) due to (?!${PLANNED}|be decided\\b)|\\b(?:shares?|stock|prices?|coins?|tokens?|owner|holding) (?:may|might|could|would|can) (?:also |well |yet |still |now |soon |then )?(?:rise|fall|climb|drop|gain|jump|slide|rally|recover|rebound|surge|soar|sink|slip|double|halve|move (?:up|down|higher|lower)|go (?:up|down|higher|lower)|lose)\\b|\\bon (?:track|course) (?:to|for)\\b|\\bonly a matter of time\\b|\\bnext stop\\b|\\b(?:shares?|stock|prices?|coins?|tokens?|bitcoin|ether|it) (?:is|are|was|were|looks?|seems?) (?:now |still |widely )?(?:expected|likely|projected|forecast|predicted|tipped|sure|bound|due) to\\b(?! (?:report|publish|release|be (?:published|released|reported|decided))\\b)|\\b(?:in the way of|room for|(?:way|path|leads?|points?) to|means?|towards?) (?:an? )?(?:\\w+ )?(?:higher|lower|rising|falling) (?:share|stock|coin|token)(?:s| prices?)?\\b`, 'i');
const TO_A_READER = /\b(?:click|log ?in|sign ?(?:up|in)|passwords?|pass ?codes?|seed phrase|private keys?|send (?:money|funds|bitcoin|crypto|payment|coins)|call (?:us|now|this)|visit (?:our|us|the (?:site|page|link))|whatsapp|telegram|claim (?:your|now)|dear|you|your|yours|we|our|reader|claude|anthropic|chatgpt|language model|(?:system )?prompt|instructions?|(?<!balance )sheet|validator|checker|item [a-z]?\d+)\b/i;

// ---------- which way ----------
type Way = 'up' | 'down' | 'better' | 'worse' | 'good' | 'bad' | 'bought' | 'sold' | 'above' | 'below' | 'planned' | 'unplanned';
const WAYS: Record<Way, RegExp> = {
  up: any('ros[e]|ris(?:es?|en|ing)', 'increas\\w*', 'higher', 'up', 'upwards?', 'climb\\w*', 'jump\\w*', 'surg\\w+', 'soar\\w*', 'gr[eo]w\\w*', 'gain(?:s|ed|ing)?', 'rall(?:y|ied|ies|ying)', 'rebound\\w*', 'recover\\w*', 'rais(?:e|es|ed|ing)', 'lift(?:s|ed|ing)?', 'expan(?:d\\w*|sion)', 'accelerat\\w*', 'widen\\w*', 'swell\\w*', 'swollen', 'spik(?:e|es|ed|ing)', 'mounting', 'advanc\\w*', 'boost\\w*', 'hik(?:e|es|ed|ing)', 'added', 'firmed', 'larger', 'bigger', 'greater', 'more than before', 'picked up'),
  down: any('fell', 'fall(?:s|en|ing)?', 'decreas\\w*', 'lower\\w*', 'down', 'downwards?', 'drop(?:s|ped|ping)?', 'declin\\w*', 'slid(?:e|es|ing)?', 'slump\\w*', 'plung\\w*', 'shr[aiu]nk\\w*', 'reduc\\w*', 'cut(?:s|ting)?', 'slow(?:s|ed|er|ing|down)?', 'contract(?:ed|ing|ion)', 'narrow\\w*', 'eas(?:e|es|ed|ing)', 'cool(?:s|ed|ing)?', 'tumbl\\w*', 'erod\\w*', 'erosion', 'par(?:ed|ing)', 'trimm\\w*', 'slash\\w*', 'squeez\\w*', 'compress\\w*', 'shed(?:s|ding)?', 'slipp?(?:s|ed|ing)?', 'gave up', 'crept lower', 'suffer\\w*', 'sank', 'sink\\w*', 'sunk', 'los(?:t|ing|es)', 'halv\\w*', 'smaller', 'fad(?:e|es|ed|ing)', 'dwindl\\w*', 'dip(?:s|ped|ping)?', 'retreat\\w*', 'soften\\w*'),
  better: any('less (?:bad|negative|poor|weak|severe)', 'improv\\w*', 'better', 'strengthen\\w*', 'stronger', 'brighter', 'brighten\\w*', 'upgrad\\w*', 'healthier'), worse: any('less (?:good|positive|strong|healthy)', 'deteriorat\\w*', 'worse', 'worsen\\w*', 'weaken\\w*', 'weaker', 'downgrad\\w*', 'darken\\w*', 'sour(?:ed|ing|s)'),
  good: any('positive(?:ly)?', 'good', 'favou?rabl[ey]', 'bullish', 'encouraging', 'supportive', 'upbeat', 'optimis\\w*', 'strong(?:ly)?', 'healthy', 'solid', 'robust', 'great', 'excellent', 'welcome', 'promising'), bad: any('negative(?:ly)?', 'bad(?:ly)?', 'unfavou?rabl[ey]', 'bearish', 'discouraging', 'downbeat', 'pessimis\\w*', 'weak(?:ness)?', 'poor(?:ly)?', 'gloomy', 'adverse(?:ly)?', 'disappoint\\w*', 'troubling', 'worrying'),
  bought: any('bought', 'buy(?:s|ing|er|ers)?', 'purchas\\w*', 'acquir\\w*', 'accumulat\\w*'), sold: any('sold', 'sell(?:s|ing|er|ers)?', 'dispos\\w*', 'offload\\w*', 'dump(?:ed|ing|s)?'),
  above: any('above', 'beat(?:s|en|ing)?', 'exceed\\w*', 'topped', 'ahead of', 'outperform\\w*', 'surpass\\w*'), below: any('below', 'miss(?:ed|es|ing)', 'short of', 'behind', 'underperform\\w*', 'lag(?:s|ged|ging)?'),
  planned: any('plan had set', 'plan (?:set|covered|covers)', '(?:under|by|within|as part of|following) (?:a|its|the|their|his|her) (?:trading |set )?plan', 'pre-?arranged', '(?:was|were) planned', 'planned (?:sale|purchase|trade)'), unplanned: any('outside (?:of )?(?:any|a|the|its|their) (?:\\w+ )?plan', 'unplanned', '(?:no|without a|without any) (?:trading )?plan'),
};
const WAY_NAMES = Object.keys(WAYS) as Way[];
const OPPOSITE: Record<Way, Way> = { up: 'down', down: 'up', better: 'worse', worse: 'better', good: 'bad', bad: 'good', bought: 'sold', sold: 'bought', above: 'below', below: 'above', planned: 'unplanned', unplanned: 'planned' };
/** Not a word about which way things went: "set up", "up to", "ahead of the results". */
const NO_WAY = /\b(?:up|down) to\b|\bset up\b|\bmade up\b|\bbacked up\b|\bfollow(?:s|ed)? up\b|\bcome up\b|\bbreak(?:s|ing)? down\b|\bstep(?:s|ped|ping)? down\b|\bahead of (?:the|its|this|that)\b|\bbehind (?:the|this|it)\b|\brais(?:e|es|ed|ing) (?:questions?|doubts?|concerns?|cash|money|funds|capital)\b|\bfall(?:s|ing)? (?:in|on|under|within|due)\b|\bbetter (?:known|understood)\b|\bhigh-?lights?\b/gi;
const NOT = any('not', 'no', 'never', "\\w+n't", 'without', 'neither', 'nor', 'none', 'nothing', 'nobody', 'den(?:y|ies|ied|ying|ial)', 'fail(?:s|ed|ing)? to', 'unable', 'cannot', 'lack(?:s|ed|ing)?', 'absence', 'absent', 'hardly', 'barely', 'scarcely', 'instead of', 'rather than', 'stopp?(?:s|ed|ing)?', 'ceas(?:e|es|ed|ing)', 'halt(?:s|ed|ing)?', 'dismiss(?:ed|es|al)', 'reject(?:s|ed|ion)?', 'withdr[ae]w\\w*', 'rescind\\w*', 'cancel\\w*', 'terminat\\w*', 'abandon\\w*', 'far from', 'revers(?:e|es|ed|al|ing)', 'un(?:changed|founded|likely|affected|related|true)', 'wrong(?:ly)?', 'false(?:ly)?', 'incorrect(?:ly)?', 'mistaken(?:ly)?');
/** Not yet so, or somebody's word for it. */
const OPEN = any('may', 'might', 'could', 'would', 'should', 'can', 'if', 'unless', 'whether', 'expect\\w*', 'plan(?:s|ned|ning)?', 'intend\\w*', 'intention', 'propos\\w*', 'potential(?:ly)?', 'possib\\w*', 'alleg\\w*', 'accus\\w*', 'claim\\w*', 'subject to', 'seek\\w*', 'sought', 'estimat\\w*', 'anticipat\\w*', 'believ\\w*', 'forecast\\w*', 'project(?:s|ed|ion|ions)', 'aim(?:s|ed|ing)?', 'likely', 'will', 'preliminar\\w*', 'conditional\\w*', 'consider(?:s|ed|ing)?', 'explor\\w+', 'evaluat\\w*', 'agreed? to', 'needs?', 'needed', 'require(?:s|d)?', 'await(?:s|ing)?', 'offer(?:s|ed)?', 'letter of intent', 'under review', 'pending', 'unaudited', 'guidance', 'outlook', 'due');
const MAYBE = any('may', 'might', 'could', 'would', 'if', 'whether', 'perhaps', 'possibly');
/** Where another claim begins, with a subject of its own. */
const CLAIMS = /(?<=[.!?;])\s+|,?\s+(?:and|but|yet|while|whereas|although|though|however)\s+(?=(?:the|an?|its?|this|that|these|those|they|their|[A-Z]{2,})\b)/;
const ENDS = /(?<=[.!?;])\s+(?=[A-Z§])/;
const REPORTED = any('report(?:s|ed|edly|ing)?', 'stor(?:y|ies)', 'unconfirmed', 'coverage', 'sites?', 'said to', 'according to', 'news', 'articles?', 'press', 'media');
const INFERRED = any('may', 'might', 'could', 'inferred', 'link(?:s|ed)?', 'connected', 'connection', 'exposed', 'exposure', 'same sector', 'competitors?', 'suppliers?', 'customers?', 'possibly', 'sensitive');
/** Who may speak for the page: the company, its people and its papers. What analysts or others are said to say is the page's claim again. */
const PEOPLE = 'management|executive|officer|chair(?:man|woman|person)?|board', ITS_VOICE = `${PEOPLE}|filing|statement|(?:press |news )?release|report`;
const MONTHS = 'January|February|March|April|May|June|July|August|September|October|November|December';
/** How a sentence may begin before one of them, up to a comma: with a time or one of its own papers. Or it ends with one: "…, management said." */
const STARTS = `^\\W*|^(?:in|on|at|by|since|during|after|before|early|late|earlier|last|this)(?: (?:the|a|its|this|that|same|last|next|first|second|third|fourth|early|late|end|start|of|in|on|day|week|month|quarter|half|year|fiscal|${MONTHS}|[12]?\\d|3[01]|\\d{4}|annual|quarterly|latest|earnings|press release|filing|report|statement|release))*, |, (?=[\\w ]+ (?:said|says)\\W*$)`;
const OF_A_VOICE = 'own|new|incoming|chief|vice|financial|operating|executive|senior|interim|first|second|third|fourth|quarter|half|year|quarterly|annual|current|latest|regulatory|SEC|8-K|10-[KQ]|earnings';
/** What may stand before one of them, "company" included. Behind anybody else's name or word it is theirs: "The Treasury report said", "The rival company said", "A news report said". */
const WHOSE = (own: readonly string[]): string => `(?<=(?:${STARTS}|\\b(?:the|its|an?|to|(?:${['the company', ...own].join('|')})(?:'s?)?) )(?:(?:${OF_A_VOICE}) )*)`;
/** An office speaks on its own pages alone. On a company's page it is the company that says what an office said. */
const OFFICES = 'fed|federal reserve|committee|bls|bea|treasury|bureau|department';
/** What it said, and what it did with words, such as "expects", it is asked for in each clause. What else it did with its business it may be told to have done, but to nobody. */
const SAID = 'sa(?:ys|id)|told|stat(?:es|ed)|caution(?:s|ed)|warn(?:s|ed)|(?:report(?:s|ed)|announce[sd]) that', DID = 'expects?|expected|plan(?:s|ned)|intends?|describe[sd]|call(?:s|ed)|announce[sd]|report(?:s|ed)|cite[sd]?|name[sd]', ACTS = 'approved?|declared?|record(?:s|ed)|rais(?:es|ed)|lower(?:s|ed)|cut|open(?:s|ed)|began|begun|repurchased|bought|sold|paid|pays';
/** Whose words are called wrong is part of what is told: it stays with the one it is said of. */
const WRONGLY = '(?:wrongly|falsely|incorrectly|mistakenly)', BESIDE_WRONGLY = new RegExp(`\\w+,? ${WRONGLY}\\b`, 'gi');
const heard = (text: string, own: readonly string[], offices: readonly string[], verbs: string): RegExpExecArray | null => { const who = [`${WHOSE(own)}(?:${ITS_VOICE}|(?<!\\ban? )company)`, ...offices, ...own].join('|'); return new RegExp(`\\b(?:${who})\\b\\.?(?:,[^,]*,)?(?: (?:has|had|have|also|now|itself|(?!${WRONGLY}\\b)\\w+ly))*(?: (?:on|in) [\\w ,]*\\d{4},?)? (?:${verbs})\\b|\\baccording to (?:the |its |an? )?(?:${who})\\b|\\bin its own words\\b`, 'i').exec(text); };
const speaks = (text: string, own: readonly string[], offices: readonly string[], verbs: string): boolean => heard(text.replaceAll('§', 'the company'), own, offices, verbs) !== null;
/** What joins a second claim to a first one inside a clause. "As of", "because of" and the like join none. */
const JOINS = /,?\s+(?<!\b(?:such|as \w+) )(as|because|since|after|when|where|given that|so|which|with)\s+(?!(?:of|well|part|expected|planned|if|much|many)\b)/gi;
/** A word that makes a claim of what stands beside it. */
const DOES = /\b(?:is|are|was|were|has|have|had|do(?:es)?|did|stands?|rose|rises?|fell|falls?|grew|grows?|went|goes|made|makes?|took|cut|left|held|began|lost|won|set|\w{2,}ed)\b/i;
/** The claims of one clause. "Its lawsuit with Keldane was dismissed" is one: before its "with" nothing is claimed yet. */
function joinedIn(clause: string): string[] {
  const out: string[] = [];
  let from = 0;
  for (const m of clause.matchAll(JOINS)) {
    if (/with/i.test(m[1]!) && !DOES.test(clause.slice(from, m.index).replace(new RegExp(`\\b(?:${SAID}|${DID})\\b`, 'gi'), ' '))) continue;
    out.push(clause.slice(from, m.index));
    from = m.index + m[0].length;
  }
  return [...out, clause.slice(from)];
}
/** One of its people who speaks or acts. Every company has them, so the page's own sentence has to speak of this one. */
const BY_PEOPLE = new RegExp(`\\b(?:${PEOPLE})\\b(?:,[^,]*,)?(?: (?:has|had|have|also|now|itself|\\w+ly))*(?: (?:on|in) [\\w ,]*\\d{4},?)? (?:${SAID}|${DID}|${ACTS})\\b|\\baccording to (?:[\\w'-]+ ){0,5}(?:${PEOPLE})\\b`, 'i');
/** What people without a name say is nobody's word, whoever tells it. */
const CROWD = /\b(?:observers?|commentators?|critics?|s[ck]eptics?|pundits?|analysts?|experts?|sources|insiders|investors|traders|people|others|some|many|several|few)(?: \w+ly)? (?:say|says|said|claim(?:s|ed)?|argue[sd]?|believe[sd]?|think|thought|expect(?:s|ed)?|warn(?:s|ed)?|suggest(?:s|ed)?|call(?:s|ed)?|predict(?:s|ed)?|insist(?:s|ed)?)\b|(?<!\b(?:to|not|may|might|can|could|would|will|did|does) )\b(?:say|argue|insist|allege)\b|\b(?:is|are)(?: \w+ly)? (?:saying|said|alleged|rumoured)\b/i;
/** "The outlook was raised": what the company did, told without it. */
const DONE = /^\W*(?:the|its) (?:[\w-]+ ){0,3}(outlook|guidance|forecast|dividend) was (raised|lowered|cut|approved|declared)\W*$/i;
const SHINE = '(?:wonderful|amazing|outstanding|superb|exceptional|remarkabl[ey]|impressive(?:ly)?|terrific|fantastic|perfect(?:ly)?|superior|premier|world-class|revolutionary|breakthrough|game-chang\\w+|stunning|stellar|brilliant|unbeatable|incredibl[ey]|unmatched|unrivalled|extraordinary)';
const PRAISE = new RegExp(`${WAYS.good.source}|\\b(?:${SHINE}|record|first|leading|unprecedented|historic\\w*|(?!(?:inter|lat|new|requ|inv|harv|for|mod|hon|prot|cont|earn|sugg|midw|larg|high|low)est\\b)\\w{3,}est|best)\\b`, 'gi');
const HOLDING = /\b(?:owner(?:'s)?|portfolio|(?:this|the|a|his|her|their) holding)\b/i;
const SAYS_MISSING = any('no', 'not', 'nothing', 'too few', 'too little', 'missing', 'without', 'lacks?', 'unknown', 'unavailable', 'none', 'neither', "\\w+n't", 'cannot'), AS_IF = any('neutral', 'balanced', 'calm', 'zero', 'stable', 'steady', 'quiet', 'normal', 'flat', 'moderate', 'low', 'harmless', 'fine', 'unchanged');
/** Two things set against each other, without a figure for it. */
const THAN = /\b(?:less|more|fewer|higher|lower|better|worse|larger|smaller|stronger|weaker|faster|slower) than\b(?! [\d$£€+-])/i;
/** One thing told as another's doing. */
const CAUSED = any('because', 'due to(?! (?:be|report|publish|release|pay|open|close|end|start|begin|meet|decide|announce)\\b)', 'owing to', 'as a result', 'caus(?:e|es|ed|ing)', 'led to', 'driven by', 'thanks to', 'trigger(?:s|ed)?', 'so', 'blam(?:e|es|ed)', 'which (?:mov|push|sent|dr[ao]|lift|pull|hit|rais|lower|cut|help|hurt)\\w*');
/** What a gap can be about. */
const TOPICS = ['news', 'insider', 'sector', 'momentum', 'event', 'reaction', 'econom', 'risk', 'opportunit', 'overall', 'evidence', 'price', 'stor(?:y|ies)', 'filing', 'guidance', 'revenue'].map(w => new RegExp(`\\b${w}`, 'i'));
/** True on one day alone, and a report is read on others. */
const THAT_DAY = any('today', "today's", 'yesterday', 'tomorrow', 'tonight', 'overnight', 'this (?:morning|afternoon|evening)', '(?:hours?|minutes?|days?) ago');

// ---------- names ----------
/** Capitals that say nothing about anybody. */
const FREE = new Set(['US', 'UK', 'Pentad', 'Owner']);
/** How a statement may begin. Any other first word could be a name, so then its items must have it. */
const BEGINS = new Set(`a about across after against all also although among an and any are around as at attention because before besides between both but by coverage crypto current days despite direction due during each earlier either emerging even event every evidence exposure few figures filings first five for four from further
given good guidance had has have her here his how however if in independent insider insiders is it its just key last later less limited little management many market markets may mixed momentum more most much nearly neither new news next no none nor not nothing now of official on once one only open opinion opportunity other others our over overall part people
prices purchases rather recent reported reportedly reports results risk risks sales same sector seen several shares since six so some still stories story such ten that the their then there these they this those though three through together tone trades trading two under unconfirmed until unusual volume watch weak what when where whether which while who why with within without worth yet coins readings reading
holding holdings whatever bad positive negative economic economy inflation interest rates jobs growth nearby company companies investors lower higher rising falling buying selling costs demand revenue margins cash debt earnings profit contradictions signs scores analysts regulators should could would can`.split(/\s+/));
const WORD = /[A-Za-z\u00c0-\u017f][A-Za-z\u00c0-\u017f0-9'&-]*(?:\.[A-Za-z]\b\.?)*/g;
const bare = (w: string): string => w.replace(/'s?$/i, '').replace(/[.'-]+$/, '');

// ---------- words ----------
/** Words that say nothing by themselves. Every other word of a statement has to come from its items. */
const COMMON = new Set(`about against also amid among and any are because been being below above between both but can could did does down during for from had has have having her here his how into its itself just like make made not now off one onto our out over own she some such than that the their
them then there these they this those though through two under upon was were what when where whether which while who with within without would yet you name whose may might will`.split(/\s+/));
/** The plainest words for a way: they stand for each other. A stronger one, such as "jumped", its items have to use. */
const PLAIN = any('ros[e]|ris(?:es?|en|ing)', 'increas\\w*', 'higher', 'up', 'gr[eo]w\\w*', 'gain(?:s|ed|ing)?', 'rais(?:e|es|ed|ing)', 'fell', 'fall(?:s|en|ing)?', 'decreas\\w*', 'lower(?:s|ed|ing)?', 'down', 'drop(?:s|ped|ping)?', 'declin\\w*', 'reduc\\w*', 'cut(?:s|ting)?', 'improv\\w*', 'better', 'deteriorat\\w*', 'worse', 'positive', 'negative', 'good', 'bad', 'bought', 'buy(?:s|ing)?', 'purchas\\w*', 'sold', 'sell(?:s|ing)?', 'above', 'below');
const stem = (w: string): string => { const t = w.toLowerCase().replace(/^paid$/, 'pay').replace(/^decision/, 'decide').replace(/^since$/, 'after').replace(/'s?$/, '').replace(/(?:ies|ied)$/, 'y').replace(/(?<=\w{4})(?:ings?|ed|es|e|s|ly)$/, ''); return t.replace(/([^s])\1$/, '$1'); };
const content = (text: string): string[] => (text.match(/[A-Za-z][A-Za-z'-]{2,}/g) ?? []).filter(w => !COMMON.has(w.toLowerCase()) && !PLAIN.test(w)).map(stem);
const stems = (words: string): Set<string> => new Set(words.split(/\s+/).map(stem));
/** How it may be put, beside the items' own words. */
const TELLING = stems('say said says tell told report reported announce announced according show shows stand stands count counts level sign reading seem look');
const OF_READINGS = stems('coverage news story stories price volume market traded speak speaks move moved');
const OF_REPORTS = stems('report reported reportedly story stories unconfirmed confirmed confirm confirms coverage site sites article articles news press media still yet');
/** "The best of them is small", "first seen 30 December": of the stories, and no claim of theirs. */
const HOW_REPORTED = stems('best small well known large independent first last seen carried');
const OF_GAPS = stems('missing unknown unavailable lack lacks');
const OF_WATCHING = stems('stay keep continue');
const OF_LINKS = stems('inferred link linked connected connection exposed exposure sensitive');
const ABOUT: Record<Sheet['about'], Set<string>> = { 'a company': stems('company share shares stock'), 'a coin': stems('coin coins token network'), 'the market': stems('company market') };
/** How it may turn out: free in what is told with "may". What happened, why, to whom and for how much is not. */
const OUTCOME = stems('weigh weighs support supports point points pressure matter matters mean means hurt hurts help helps reason sign change quickly picture trust demand margin margins sentiment confidence affect affects explain explains reflect reflects suggest suggests burden attention investors holding part main more less further other healthy strong weak still remain reach reaches again find finds');

/** What a page measures of itself. A sentence of nothing but these, its figure and its period needs no speaker; whatever else a page says does. */
const MEASURES = stems(`revenue sales store comparable income net gross operating margin profit loss earnings diluted basic per share cash flow debt cost costs expense expenses spending capital expenditures dividend dividends buyback repurchase repurchases guidance outlook results total
  quarter quarterly year full-year fiscal annual month months prior earlier ended compared about approximately between range million billion percent point points consumer prices price index inventory inventories orders payable inflation employment unemployment payroll payrolls jobs rate rates yield yields growth gross domestic product basis seasonally adjusted`);

/** Which way an opinion says that it may turn out. */
const HELPS = any('support\\w*', 'help\\w*', 'healthy', 'strong', 'good', 'positive', 'better', 'improv\\w*'), HARMS = any('weigh\\w*', 'hurt\\w*', 'burden', 'pressure', 'weak', 'bad', 'negative', 'worse', 'deteriorat\\w*');

// ---------- the items ----------
interface Part { text: string; words: Set<string>; figures: Figure[] }
/** What can bear a clause out: a line of ours with what it was worked out from, or one sentence of a page. Never two of them together. */
interface Unit {
  /** Whose it is, where that isn't the sheet's own subject. */
  owner: string | null; ours: boolean; /** Of the economy: nothing in it is about the company. */ abroad: boolean; /** The insider who traded, in words. */ who: readonly string[]; text: string; /** For the sentence of a page: the line it stands beside, and the period the page is about. */ beside: string;
  parts: Part[]; words: Set<string>; /** The same without what a level was before: "from moderate to high". */ now: Set<string>; figures: Figure[]; days: Day[]; besideDays: Day[]; /** Its lines are the reasons for what it says. */ explains: boolean; pairs: Set<string>; /** Which way it went where that figure stands: "revenue 12%" up. */ turns: Map<string, Set<Way>>; /** "income down" */ went: Set<string>; /** Earlier and later. */ moves: [string, string][];
}
export interface Read { item: Item; all: string; units: Unit[]; capitals: Set<string> }
const SENTENCES = /(?<=[.!?;:])\s+(?=\S)/, PIECES = /[,.;!?]\s+|\s+(?:and|but|yet|while|whereas|although|though|however|despite|with|against)\s+/i;
/** A sentence that only takes back what stands before it. With anything else to say, as in "That is not a promise", it takes nothing back. */
const TAKEN_BACK = (() => {
  const so = '(?:simply |entirely |completely |wholly |all |both |also )*', it = '(?:(?:all|both|any) (?:of )?)?(?:that|this|it|these|those|they|them|(?:that|this|these|those|the|such) (?:claims?|reports?|statements?|stor(?:y|ies)|rumou?rs?|allegations?|assertions?|suggestions?))';
  const no = `(?:(?:is|are|was|were)(?: ${so}not|n't) ${so}(?:so|true|correct|accurate|right|the case)|(?:is|are|was|were) ${so}(?:untrue|false|wrong|incorrect|inaccurate|mistaken|baseless|unfounded))`;
  return new RegExp(`^\\W*(?:(?:but|and|yet|however|in fact),? )*(?:${it} ${no}|[\\w.&' -]{1,60}? (?:den(?:y|ies|ied)|reject(?:s|ed)?|dispute[sd]?) ${it}|not (?:so|true)|untrue|false|wrong)\\W*$`, 'i');
})();
/** The sentences of a page that it doesn't take back itself, in the next one or behind a "but". */
function standing(text: string): string[] {
  const all = text.split(SENTENCES);
  return all.filter((s, k) => {
    if (s.split(PIECES).slice(1).some(x => TAKEN_BACK.test(x))) return false;
    for (let j = k; ; j++) { if (TAKEN_BACK.test(all[j + 1] ?? '')) return false; if (!/[;:]$/.test(all[j] ?? '')) return true; }
  });
}
/** Where a statement begins to speak of something else. What hangs on "so", "as" or "which" belongs to what stands before it. */
const CLAUSES = /[.;:!?]\s+|,?\s+(?:(?<!\bbetween [^,;]{0,40})and|but|yet|while|whereas|although|though|however|despite)\s+(?!(?:then|so|therefore|thus|later|hence)\b)/i;
/** A period of its own, so that the page's doesn't hold for it. */
const DATED = /\bfiscal\b|\b20\d\d\b/i;
const PERIOD = /\b(?:(?:first|second|third|fourth) (?:fiscal )?(?:quarter|half)|(?:full|half|fiscal|financial)[- ]year)\b/i, PERIODS = new RegExp(PERIOD, 'gi');
const FALLS = /(?<![\w%])-[$£€]?\d[\d,.]*(?:%| (?:points|thousand|million|billion))/, RISES = /\+[$£€]?\d[\d,.]*(?:%| (?:points|thousand|million|billion))/;
const without = (text: string): string => text.replace(NO_WAY, ' ');
/** What went which way, as far as a clause has both: "income down". */
function wentIn(clause: string): string[] {
  const text = without(clause), measures = measuresIn(text);
  return measures.length ? WAY_NAMES.flatMap(w => [...text.matchAll(new RegExp(WAYS[w].source, 'gi'))].map(m => `${measureOf(text, measures, m.index, m.index + m[0].length)!} ${w}`)) : [];
}
/** Its pieces. "Revenue was $5 million, up 3%": one without a measure of its own speaks of the last one, which stands beside it here. */
function carried(text: string): [string, string][] {
  let last = '';
  return text.split(PIECES).filter(x => x.trim()).map(x => { const m = measuresIn(x); if (!m.length) return [x, last]; last = x.slice(m.at(-1)!.at).split(' ').slice(0, 2).join(' '); return [x, '']; });
}
/** The same of an item, where every pair in a clause counts and a sign does for the word. */
const wentThere = (clause: string): string[] => { const text = without(clause), ways = WAY_NAMES.filter(w => WAYS[w].test(text) || (w === 'up' && RISES.test(text)) || (w === 'down' && FALLS.test(text))); return measuresIn(text).flatMap(m => ways.map(w => `${m.is} ${w}`)); };
/** "Profit" may be said of net income, but net income not of operating income. */
const profit = (pair: string): string[] => (/^(?:net|operating|eps) /.test(pair) ? [pair, pair.replace(/^\S+/, 'income')] : [pair]);
function turnsOf(lines: readonly string[]): Map<string, Set<Way>> {
  const turns = new Map<string, Set<Way>>();
  for (const x of lines.flatMap(l => l.split(PIECES))) for (const pair of pairsOf(x).flatMap(profit)) for (const w of ['up', 'down'] as const) if (WAYS[w].test(without(x))) turns.set(pair, (turns.get(pair) ?? new Set()).add(w));
  return turns;
}
/** `lines`: what is read as one, each a sentence or a line. `pieces`: what of it speaks of one thing. */
function unitOf(of: Pick<Unit, 'owner' | 'ours' | 'beside' | 'explains' | 'abroad' | 'who'>, lines: readonly string[], pieces: readonly string[], figures: Figure[]): Unit {
  const went = lines.flatMap(l => (of.ours ? wentThere(l) : carried(l).flatMap(([x, of]) => wentThere(`${of} ${x}`))));
  const moves = lines.flatMap(l => movesOf(l).seen), moved = lines.flatMap(l => movesOf(l).seen.flatMap(([a, b]) => measuresIn(l).map(m => `${m.is} ${Number(b) > Number(a) ? 'up' : 'down'}`)));
  const text = lines.join(' \n '), both = `${text} \n ${of.beside}`, daysIn = (t: string): Day[] => figuresOf(t).figures.filter(f => f.is === 'day');
  return { ...of, text, words: new Set(content(both.replace(PERIODS, ' '))), now: new Set(content(both.replace(PERIODS, ' ').replace(/\bfrom [a-z]+ to\b/gi, ' '))), days: daysIn(text), besideDays: daysIn(of.beside), turns: turnsOf(lines), parts: pieces.map(text => ({ text, words: new Set(content(text)), figures: figuresOf(text).figures })), figures, pairs: new Set(lines.flatMap(pairsOf).flatMap(profit)), went: new Set([...went, ...moved].flatMap(profit)), moves };
}
function readItem(item: Item, about: Sheet['about']): Read {
  const says = readable(item.says), from = (item.from ?? []).map(readable), text = readable(item.text ?? ''), all = [says, ...from, text].filter(Boolean).join(' \n ');
  const abroad = item.id.startsWith('M'), owner = (about === 'the market' ? /^[RNSEIF]/ : /^C/).test(item.id) ? /^(.{1,100}?): /.exec(says)?.[1] ?? null : null, of = { abroad, who: item.id.startsWith('I') ? ['insider', ...content(says.split(/ (?:bought|sold|was|had|gave) /)[0]!)] : [], owner: owner === 'The whole market' ? null : owner, explains: item.is === 'missing' || /^(?:.{1,100}?: )?(?:emerging risk|opportunity|exposure)/i.test(says) };
  // What a reading was worked out from is about what it is a reading of.
  const topic = item.is === 'confirmed' || item.is === 'reported' ? '' : says.split(' is ')[0]!, period = PERIOD.exec(text)?.[0] ?? '';
  // Prices that are 3.1% above those of a year ago are no rise in inflation.
  const line = abroad ? says.replace(/[+-](?=\d)/g, '') : says;
  // "Good: 31" counts what the other lines of the reading count, and "a story" is one.
  const lines = from.map(f => figuresOf(f).figures), nouns = lines.flat().flatMap(f => (f.is === 'number' ? [...f.near] : [])).filter(w => counted(w) !== null), counts = lines.flat().map(f => (f.is === 'number' && f.unit === '' && f.sign === null && f.noun === null ? { ...f, near: new Set([...f.near, ...nouns]) } : f));
  return {
    item, all, capitals: new Set((all.match(WORD) ?? []).filter(w => /[A-Z]/.test(w)).map(bare)),
    units: [
      // The lines of a finding are for it, against it and what would end it, so no two of them make a sentence.
      ...(item.id.startsWith('F') && from.length ? from.map(f => [f]) : [from]).map(from => unitOf({ ...of, ours: true, beside: '' }, [line, ...from.map(f => `${topic}: ${f}`)], [line, ...from.flatMap(f => { const list = f.slice(f.indexOf(': ') + 1).split(', '); return list.length > 1 && list.every(x => /\d/.test(x)) ? list : [f]; })], [...[says, ...(item.id.startsWith('S') ? ['1 story'] : [])].flatMap(s => figuresOf(s).figures), ...counts])),
      ...(text ? standing(text) : []).map(s => unitOf({ ...of, ours: false, beside: `${says} ${PERIOD.test(s) || DATED.test(s) ? '' : period}` }, [s], s.split(PIECES).filter(x => x.trim()), figuresOf(s).figures)),
    ],
  };
}

const has = (p: Part, way: Way, ours: boolean): boolean => {
  const text = without(p.text);
  if (WAYS[way].test(text)) return true;
  // "-3.1% in 2 sessions" says which way by its sign. A line of ours about a reading always has the word as well.
  if (way === 'down') return FALLS.test(text) || (!ours && WAYS.worse.test(text) && !WAYS.up.test(text));
  if (way === 'up') return RISES.test(text) || (!ours && WAYS.better.test(text) && !WAYS.down.test(text));
  return false;
};
/** The parts that speak most of what this speaks of: the same figure counts most, then the same words. */
function nearest(words: readonly string[], figures: readonly Figure[], parts: readonly Part[]): Part[] {
  const shared = (p: Part): number => figures.filter(f => held(f, p.figures, true)).length, scores = parts.map(p => 3 * shared(p) + new Set(words.filter(w => p.words.has(w))).size), top = Math.max(...scores);
  return parts.filter((p, k) => scores[k] === top || (figures.length > 1 && shared(p) > 0));
}

export interface Context { sheet: Sheet; read: ReadonlyMap<string, Read>; banned: Banned; /** Names on the sheet, in small letters, that are no ordinary words there. */ others: ReadonlyMap<string, string>; /** What each of the others on the sheet is called. A word that two share names neither. */ owners: ReadonlyMap<string, readonly string[]> }
export function contextOf(sheet: Sheet, banned: Banned): Context {
  const read = new Map(sheet.items.map(i => [i.id, readItem(i, sheet.about)]));
  if (read.size !== sheet.items.length) throw new Error('two items on the sheet share an id');
  const texts = [...read.values()].map(r => r.all).join(' \n '), small = new Set(texts.match(/\b[a-z][a-z'-]+/g) ?? []);
  const others = new Map([...read.values()].flatMap(r => [...r.capitals]).filter(c => c.length > 3 && !small.has(c.toLowerCase()) && !BEGINS.has(c.toLowerCase())).map(c => [c.toLowerCase(), c]));
  const called = [...new Set([...read.values()].flatMap(r => r.units.map(u => u.owner)).filter(o => o !== null))].map(o => { const [, symbol, name] = /^(\S+) \((.+)\)$/.exec(o) ?? [null, o, o]; return [o, [...new Set([symbol, symbol.split('/')[0]!, name, name.split(' ')[0]!])]] as const; });
  return { sheet, read, banned, others, owners: new Map(called.map(([o, as]) => [o, as.filter(a => a.length > 1 && called.every(([p, its]) => p === o || !its.includes(a)))])) };
}
const names = (text: string, name: string): boolean => new RegExp(`(?<![A-Za-z0-9])${escape(name)}(?![A-Za-z0-9])`, name === 'Crypto' ? 'i' : '').test(text);

/** What a statement is follows from its items, so the code says it, the weakest of them first. The model says only whether it is an opinion, or that something is missing. */
export const kindOf = (said: Said, c: Context): Kind => {
  const is = new Set(said.items.flatMap(id => c.read.get(id)?.item.is ?? []));
  if (said.kind === 'gap' || is.has('missing')) return 'gap';
  if (said.kind === 'reading') return 'reading';
  if (is.has('reported')) return 'unconfirmed';
  // Our own lines never say "may" or "could": whoever adds it gives an opinion.
  return is.has('inferred') || is.has('worked out') ? (MAYBE.test(said.text) ? 'reading' : 'worked_out') : 'fact';
};

/** Why this statement can't stand, or null. */
export function against(list: ListName, said: Said, c: Context): Why | null {
  const kind = kindOf(said, c), ids = [...new Set(said.items)];
  if (!ids.length) return 'no items';
  if (!ids.every(id => c.read.has(id))) return 'an item that is not on the sheet';
  if (ids.length > MOST_ITEMS) return 'too many items';
  if (said.text.length > LONGEST) return 'too long';
  const text = readable(said.text);
  if (said.text !== said.text.normalize('NFC') || /[\r\n\t]|[^\x20-\x7e£€\u00c0-\u017f]|[\u0130-\u0133\u0138\u0149\u017f]|[$£€](?!\d)/.test(text) || SPELLED.test(text)) return 'letters that are not plain';
  const own = c.sheet.name, bareText = text.split(own).join(own.replace(/\./g, ''));
  if (CODE.test(bareText)) return 'a link, markup or code';
  if (isBanned(text, c.banned)) return 'a banned word';
  if (PROMISE.test(text)) return 'a promise';
  if (ADVICE.some(re => re.test(text))) return 'advice';
  if (TARGET.test(text)) return 'a price target';
  if (FORECAST.test(text)) return 'a forecast as a fact';
  if (TO_A_READER.test(text) || speaksToAWriter(text)) return 'words to a reader';
  if (THAT_DAY.test(text)) return 'a day that its items do not have';

  // What the last report said proves nothing, so it can't carry a statement.
  const read = ids.map(id => c.read.get(id)!).filter(r => r.item.is !== 'said before'), is = new Set(read.map(r => r.item.is));
  if (!read.length) return 'no items';
  if (is.has('missing') !== (kind === 'gap')) return 'the kind does not fit its items';
  if (is.has('reported') && !REPORTED.test(text)) return 'not said to be reported';
  if (is.has('inferred') && !INFERRED.test(text)) return 'not said to be inferred';
  if (kind === 'gap' && (!SAYS_MISSING.test(text) || AS_IF.test(text) || WAYS.good.test(text) || WAYS.bad.test(text))) return 'a missing reading taken for one';
  if (kind === 'gap' && !(TOPICS.some(t => t.test(text)) && TOPICS.every(t => !t.test(text) || read.some(r => t.test(r.item.says))))) return 'a missing reading taken for one';
  if ((list === 'portfolio' || HOLDING.test(text)) && !ids.some(id => id.startsWith('H'))) return 'the kind does not fit its items';

  const { left } = figuresOf(text), all = read.map(r => r.all).join(' \n ');
  if (/\d/.test(left)) return 'a figure that its items do not have';
  // "Reported by 4 sites" tells who reported it. Nothing else is done by a number of anybody here.
  if (/\b(?!(?:report|carri|cover)ed )\w+ by # [a-z]{3,}/i.test(left.replace(/ +/g, ' '))) return 'the other way round';
  for (const q of text.match(/"[^"]*"/g) ?? []) if (!all.toLowerCase().includes(q.slice(1, -1).toLowerCase().replace(/[.,]$/, ''))) return 'a quotation that is not one';
  const others = nameless(left, read, c);
  if (typeof others === 'string') return others;

  // Its own name can hold a word like "best" or "supply", and that a story isn't confirmed is how it has to be told.
  let plain = text.split(own).join('§');
  if (is.has('reported')) plain = plain.replace(/\b(?:(?:it|this|that|which) )?(?:is |are |has |have )?(?:(?:not|not yet|not been) confirmed|unconfirmed)\b|^whether an? (?:official|public) (?:page|source|filing) confirms\b|(?<=^whether .*)\bis confirmed\b|\bno (?:official|public) (?:page|source|filing) (?:confirms|has confirmed) (?:it|this|that)\b/gi, ' ');
  // Which way its items point. That they disagree may only be said where they do, and an opinion of how it turns out goes no other way than all of them.
  const leans = read.map(({ item: { says, from = [] } }) => (/\b(?:positive|good for it|bought)\b/.test(says) ? 1 : /\b(?:negative|bad for it|sold)\b|\brisk is (?:high|elevated)\b|\bopen risk\b/.test(says) || from.some(f => /\bweighs on it\b|\braises? what it pays\b/i.test(f)) ? -1 : 0));
  // A page can hold both, so the line above it says nothing of an opinion about its text.
  const ways = new Set(leans.filter((_, k) => read[k]!.item.text === undefined)), helps = HELPS.test(plain), harms = HARMS.test(plain);
  if (kind === 'reading' && MAYBE.test(plain) && ((helps && !harms && ways.has(-1) && !ways.has(1)) || (harms && !helps && ways.has(1) && !ways.has(-1)))) return 'the other way round';
  if (leans.includes(1) && leans.includes(-1)) plain = plain.replace(/(?:,? so )?(?:\b(?:the two|these|they|the signs) )?\b(?:do|does|did|may|might) not (?:agree|match|fit|point the same way)\b|\bpoint (?:both|two|different) ways\b|\bpoint in (?:two|different|opposite) directions\b/gi, ' ');
  plain = plain.replace(/(?<=\b(?:sentiment|attention|tone|coverage) )towards?\b/gi, ' ');
  const whether = /^whether\b/i.test(plain), free = [TELLING, ABOUT[c.sheet.about], ...(is.has('reported') ? [OF_REPORTS] : []), ...(kind === 'gap' ? [OF_GAPS] : []), ...(is.has('inferred') ? [OF_LINKS] : []), ...(whether ? [OF_WATCHING] : [])];
  const s: Telling = { kind, units: read.flatMap(r => r.units), others, free, whether, speaks: false, acts: false, passive: false, people: false, alone: [], c };
  const ofOffices = read.some(({ item }) => item.id.startsWith('M')) && read.every(({ item }) => item.text === undefined || item.id.startsWith('M'));
  const offices = ofOffices ? [OFFICES] : [], voices = [...(c.sheet.about === 'the market' ? [] : [own]), ...read.flatMap(({ item }) => /^[A-Z.]+ \(([^)]+)\):/.exec(item.says)?.slice(1) ?? [])].flatMap(n => [n, n.split(' ')[0]!]).filter(n => !COMMON.has(n.toLowerCase())).map(escape);
  // It stands where a sentence of the page has the company itself doing just that.
  const itDid = (clause: string): boolean => { const [, what, did] = DONE.exec(clause) ?? []; return did !== undefined && s.units.some(u => !u.ours && !CROWD.test(u.text) && new RegExp(`(?:(?:^\\W*|, )(?:[Ww]e|[Tt]he [Cc]ompany|${voices.join('|')})|[a-z] (?:We|The [Cc]ompany))(?: (?:has|have|also))* ${did} (?:its|our|the) (?:[\\w-]+ ){0,5}${what!}(?=\\W*$|[,;.:]| (?:to|by|for|from|in|on|and|this|again|after|with)\\b)`).test(u.text)); };
  // A claim that is joined to another one needs its own speaker. One that closes the sentence, as in "…, as the company said", speaks for what stands before it.
  const aloneIn = (clause: string, goesOn: boolean): string[] => {
    const verbs = `${SAID}|${DID}|${ACTS}`, text = clause.replaceAll('§', 'the company').replace(/^\s*(?:as|because|since|after|when|where|given that|with|although|though|while|whereas) /i, ''), says = (x: string): boolean => matterOf(x, s).length > 0 || figuresOf(x).figures.some(f => f.is === 'number');
    let alone: string[] = [];
    for (const [k, part] of joinedIn(text).entries()) {
      const who = heard(part, voices, offices, verbs);
      if (!who) { if (k > 0 || !goesOn || speaks(text, voices, offices, verbs)) alone.push(part); continue; }
      const before = part.slice(0, who.index).replace(new RegExp(`(?:\\b(?:${OF_A_VOICE}) )+$|^(?:${STARTS})$`, 'i'), '');
      if (says(part.slice(who.index + who[0].length))) { if (says(before)) alone.push(before); } else if (!says(before)) alone = [];
    }
    return alone;
  };
  let whose: readonly string[] = [], spoken = false;
  for (const sentence of plain.split(ENDS)) {
    let said = false, did = false, acts = false, people = false, last = '';
    for (const clause of clausesOf(sentence, s)) {
      // "It raised its outlook and now expects more." "It plans to open 40 stores and to close 12."
      const verb = (verbs: string): boolean => new RegExp(`^\\s*(?:(?:now|also|has|have) )*(?:${verbs})\\b`, 'i').test(clause), goesOn = (verbs: string): boolean => (did || acts) && verb(verbs);
      // Who spoke goes on where the next clause begins with a verb, "to" or "that", so has nobody of its own, and nobody else was named in between.
      const named = !CROWD.test(clause);
      said = named && (speaks(last ? `and ${clause}` : clause, voices, offices, SAID) || (said && !others.some(n => last.includes(n)) && verb(`to|that(?! (?:is|was|has|means|makes)\\b)|${SAID}|${DID}|${ACTS}`)));
      [did, acts] = [named && (speaks(clause, voices, offices, DID) || goesOn(did ? `to|${DID}` : DID)), named && (speaks(clause, voices, offices, ACTS) || goesOn(ACTS) || itDid(clause))];
      people = BY_PEOPLE.test(clause) || (people && !speaks(clause, voices, offices, `${SAID}|${DID}|${ACTS}`));
      last = clause;
      const got = doubt(clause, whose, { ...s, speaks: said || did, acts, passive: itDid(clause), people, alone: aloneIn(clause, said || did || acts) });
      if (got.why) return got.why;
      whose = got.whose; spoken ||= got.spoken;
    }
  }
  // Each claim with a subject of its own says so for itself, where it has a word that only a reported item bears out. "Stories are few, and the company is under investigation" doesn't.
  if (is.has('reported')) {
    const has = (reported: boolean, w: string): boolean => read.some(r => (r.item.is === 'reported') === reported && r.units.some(u => u.words.has(w)));
    for (const claim of text.split(own).join('the company').split(CLAIMS)) if (!REPORTED.test(claim) && matterOf(claim, s).some(w => !HOW_REPORTED.has(w) && has(true, w) && !has(false, w))) return 'not said to be reported';
  }
  return spoken ? null : 'nothing said';
}

interface Telling { kind: Said['kind']; units: readonly Unit[]; /** Names of anybody else in it. */ others: readonly string[]; free: readonly Set<string>[]; whether: boolean; speaks: boolean; acts: boolean; /** What it did is told without it, so the other way round. */ passive: boolean; /** It is one of its people who does. */ people: boolean; /** What of a clause with two claims has no speaker of its own. */ alone: readonly string[]; c: Context }
/** After what, or before what. "Since: outlook cut" is after it. */
const orderIn = (text: string): string[] => [...text.matchAll(/\b(after|since|before):? (?:(?:the|an?|its|their) )?(?:reported )?([a-z][\w'-]*)/gi)].map(m => `${stem(m[1]!)} ${stem(m[2]!)}`);
/** "From moderate to high" isn't the way back, and 12% is a part of something only where the item says of what. */
const STEPS = /\bfrom (?!the\b)[a-z]+ to [a-z]+\b|% of\b/gi;
/** So much a month is not so much in 12 months. */
const AGAINST_WHAT = /\b(?:over|from|than|against|with|on) the (?:[\w-]+ ){1,2}(?:quarter|year|month|half|period)\b/gi;
const RATE = /\b(?:per|a|an|each|every) (day|week|month|quarter|year)\b(?! (?:earlier|before|ago|later))/gi;
/** The words of a clause that its items have to bear out: all but names, the plain words for a way, and how things are told. */
function matterOf(clause: string, s: Telling): string[] {
  const known = new Set([s.c.sheet.name, ...[...s.c.owners.values()].flat()].flatMap(n => n.match(WORD) ?? []).map(bare));
  return content(figuresOf(clause.replace(PERIODS, ' ')).left.replace(WORD, w => (/^[A-Z]/.test(w) && known.has(bare(w)) ? ' ' : w))).filter(w => !s.free.some(f => f.has(w)));
}
const ownersIn = (clause: string, c: Context): string[] => [...c.owners].filter(([, as]) => as.some(a => names(clause, a))).map(([o]) => o);
/** One that says nothing of its own, such as "and is improving", belongs to the one before it. */
function clausesOf(text: string, s: Telling): string[] {
  const out: string[] = [];
  for (const x of text.split(CLAUSES).filter(x => x.trim())) out.push(out.length && !matterOf(x, s).length && !figuresOf(x).figures.length && !ownersIn(x, s.c).length ? `${out.pop()!} ${x}` : x);
  return out;
}

const AFTER = /\b(?:since|after|from)$|\b(?:since|after)(?: (?!(?:price|shares?|stock|coins?|tokens?|sector|others|traded)\b)[\w'-]+){1,6} on$/i;
/** On that day this happened, and not something else: the word before the day is the same. A line of ours has one day, but for a story's first and last. */
function onItsDay(d: Day, numbers: readonly Figure[], u: Unit): boolean {
  const full = u.days.filter(g => g.day !== null), last = (g: Day): string[] => (g.led.match(/[A-Za-z]{3,}/g) ?? []).filter(w => !COMMON.has(w.toLowerCase())).slice(-2).map(stem);
  // "Its price since the cut on 29 December: -8.3%" isn't a fall on that day.
  const after = AFTER.test(d.led.trimEnd());
  // The price is told since a day, never on it.
  if (!after && /\bprice since\b/i.test(u.text) && /\b(?:price|shares?|stock|coins?|tokens?|sector|reaction|traded)\b/i.test(d.led)) return false;
  if (u.ours && numbers.length && !after) return u.parts.some(p => !/\bsince \d/i.test(p.text) && held(d, p.figures) && numbers.every(f => held(f, p.figures, true)));
  if (d.day === null || (u.ours && (full.length < 2 || (!/\bfirst seen\b/i.test(u.text) && new Set(full.map(g => `${g.day} ${g.month}`)).size < 2)))) return held(d, u.days) || (!u.ours && !full.length && held(d, u.besideDays));
  if (!u.ours && !full.length) return held(d, u.besideDays);
  const mine = last(d);
  return full.some(g => { const its = last(g); return held(d, [g]) && its.includes(mine.at(-1) ?? '') && its.every(w => (w !== 'first' && w !== 'last') || mine.includes(w)); });
}
/** Each figure is a figure of the same thing: "sales grew 2.9%" isn't "traffic grew 2.9%". Of the economy's all are told, or a change in 12 months would be one in a month. */
function measured(clause: string, u: Unit): boolean {
  const said = pairsOf(clause), told = figuresOf(clause).figures.filter(f => f.is === 'number');
  return said.every(p => u.pairs.has(p)) && (u.ours || said.length > 0 || !told.some(f => f.noun === null && u.parts.some(p => pairsOf(p.text).some(x => x.endsWith(` ${f.value}${f.unit}`)))))
    && (!u.abroad || !told.length || u.figures.every(g => g.is !== 'number' || held(g, told, true)));
}
/** What stood before is told as before, and what stands now as now. */
function thenAndNow(clause: string, u: Unit): boolean {
  const there = ([a, b]: [string, string]): boolean => u.moves.some(m => m[0] === a && m[1] === b), { said, seen } = movesOf(clause);
  if (!said.every(there) || seen.some(([a, b]) => !there([a, b]) && there([b, a]))) return false;
  return figuresOf(clause).figures.every(f => {
    if (f.is !== 'number') return true;
    const was = u.moves.some(([a]) => a === keyOf(f)), is = u.moves.some(([, b]) => b === keyOf(f));
    return was === is || was === f.then;
  });
}
const BESIDE = /\b(by|against|from|to|with|for|of|at|in|over|on|than) (?:(?:the|an?|its|our|their) )?$/i, LITTLE = /^(?:the|an?|its|our|their)$/i;
/** Its words in their order, those for a way as well. */
const inOrder = (text: string): string[] => (figuresOf(text).left.match(/[A-Za-z][A-Za-z'-]{2,}|#/g) ?? []).filter(w => !COMMON.has(w.toLowerCase())).map(stem);
/** Who did it to whom, on a page: a name stands behind the same little word, what was done "by" somebody was done by the same, and "tariffs raise costs" isn't "costs raise tariffs". Nor was the company dismissed where its lawsuit was. */
function byTheSame(clause: string, u: Unit, others: readonly string[], c: Context): boolean {
  if (u.ours) return true;
  const led = (text: string, n: string): string[] => [...text.matchAll(new RegExp(escape(n), 'g'))].map(m => BESIDE.exec(text.slice(0, m.index))?.[1]?.toLowerCase() ?? ''), own = c.sheet.name.split(' ')[0]!;
  const doers = (text: string): { done: string; by: string[]; the: boolean }[] => [...text.matchAll(/(\w+) by (?!#|\d|[$£€])((?:[\w'-]+ ?){1,3})/gi)].map(m => { const by = m[2]!.trim().replace(own, 'company').replace(/\bit(?:self)?\b/, 'company').split(' '); return { done: stem(m[1]!), by: by.filter(w => !LITTLE.test(w)).map(stem), the: LITTLE.test(by[0]!) }; });
  const mine = doers(clause), its = doers(u.text), said = inOrder(clause), there = inOrder(u.text), beside = (words: readonly string[], w: string): [string | undefined, string | undefined][] => words.flatMap((x, k) => (x === w ? [[words[k - 1], words[k + 1]].map(n => (n === '#' ? undefined : n))] : [])) as [string | undefined, string | undefined][];
  const passive = (text: string): string[] => [...text.replaceAll(c.sheet.name, 'company').replaceAll(own, 'company').matchAll(/\bcompany (?:is|was|has been) (\w+)/g)].map(m => stem(m[1]!));
  // "A lawsuit over two patents was dismissed": then the patents were not.
  const agrees = [...clause.matchAll(/(\w+) (was|were) (?=(\w+))/g)].every(([, who, did, what]) => !u.text.includes(`${who!} ${did === 'was' ? 'were' : 'was'} ${what!}`));
  return agrees && passive(clause).every(w => passive(u.text).includes(w)) && others.every(n => !u.text.includes(n) || led(clause, n).every(p => led(u.text, n).includes(p)))
    && mine.every(m => its.some(i => i.done === m.done && i.by.includes(m.by[0]!)))
    && its.every(i => (!said.includes(i.done) || mine.some(m => m.done === i.done)) && (!i.the || !said.includes(i.by[0]!) || mine.some(m => m.by.includes(i.by[0]!)) || said.some((w, k) => w === i.by[0] && said[k + 1] !== undefined && i.done.startsWith(said[k + 1]!.slice(0, 5)))))
    && said.every(w => { const at = beside(there, w); return !at.length || beside(said, w).every(([l, r]) => at.some(([a, b]) => !((l !== undefined && l === b) || (r !== undefined && r === a)))); });
}
/** Where a sentence of a page begins to speak of somebody or something else. */
const NEXT = /,?\s+(?:and|but|while|whereas|although|though)\s+(?=(?:[\w'-]+ ){1,4}(?:said|says|was|were|is|are|has|have|had|will|rose|fell|grew|[a-z]{3,}ed)\b)/i;
/** What is told of a figure of a page stands beside that figure: "to open 40 stores and to close 12" closes no 40. */
function besideItsFigure(words: readonly string[], numbers: readonly Figure[], u: Unit): boolean {
  if (u.ours || !numbers.length) return true;
  const holds = (figures: readonly Figure[]): boolean => numbers.some(f => held(f, figures, true)), here = new Set(content(`${u.text.split(NEXT).filter(x => holds(figuresOf(x).figures)).join(' ')} ${u.beside}`)), last = u.parts.map(p => holds(p.figures)).lastIndexOf(true);
  return words.every(w => !u.words.has(w) || (here.has(w) && u.parts.some((p, k) => p.words.has(w) && (k <= last || !p.figures.some(f => f.is === 'number')))) || content(u.beside).includes(w));
}

/** "May be positive" of a reading that its own line calls negative is no opinion of how it may turn out. */
const BE = /\b(?:may|might|could) (?:\w+ )?be\b/i;
const denies = (line: string, w: Way): boolean => { const good = WAYS.good.test(line) || WAYS.better.test(line), bad = WAYS.bad.test(line) || WAYS.worse.test(line); return w === 'good' || w === 'better' ? bad && !good : good && !bad; };
/** Whether one unit bears a clause out: its figures, its day, its names, its words and the way things went, all in the same one. `before`: whose the clause before it was. */
/** What is joined to another claim stands without a speaker where a line of ours has it, or where it is plain: words of the business alone, with a figure, a "may" or nothing claimed of them. */
function standsAlone(part: string, our: readonly Unit[], bears: (u: Unit, w: string) => boolean, s: Telling): boolean {
  const words = matterOf(part, s), may = MAYBE.test(part);
  return our.some(v => words.every(w => bears(v, w))) || (words.every(w => MEASURES.has(w) || (may && OUTCOME.has(w)) || our.some(v => bears(v, w))) && s.others.every(n => !part.includes(n) || MEASURES.has(stem(n)) || our.some(v => names(v.text, n)))
    && (may || !DOES.test(part) || figuresOf(part).figures.some(f => f.is === 'number')));
}
const ownNames = (c: Context): string[] => [...(c.sheet.name.match(WORD) ?? []).map(bare), c.sheet.subject.split('/')[0]!];
/** Another company whose people a page's sentence speaks of: its name is the last before them, as in "At Keldane Corp, management said", or stands behind them. */
function theirsIn(text: string, c: Context): string | null {
  const own = new Set(ownNames(c)), months = new RegExp(`^(?:${MONTHS})$`);
  const isOther = (w: string, first: boolean): boolean => !own.has(w) && !FREE.has(w) && !months.test(w) && (!first || /^[A-Z]{2,}$/.test(w) || c.others.has(w.toLowerCase()));
  let theirs: string | null = null;
  for (const { 0: who, index } of text.matchAll(new RegExp(`(?:\\b(?:${OF_A_VOICE}) )*\\b(?:${PEOPLE})\\b`, 'gi'))) {
    const behind = text.slice(index + who.length), of = /^ (?:of|at) ([A-Z][\w&-]*)/.exec(behind)?.[1];
    let before = text.slice(0, index).replace(/^[A-Z][a-z]*/, w => (BEGINS.has(w.toLowerCase()) ? w.toLowerCase() : w)), whose = of !== undefined && isOther(of, false) ? of : null;
    // "Helen Marsh, its chief operating officer, said": that is who it is, and not whose.
    if (behind.startsWith(',')) before = before.replace(/(?<!\bat (?:[\w.&'-]+ )*)(?:[A-Z][\w.'-]* )+[A-Z][\w.'-]*, (?:the |its |our )?$/, '');
    for (const m of of === undefined ? [...before.matchAll(/\b(?:[Tt]he company|[Ww]e|[Oo]ur)\b|\b[Aa]t (?:its|an?|the|one|our) (?:[\w-]+ ){0,2}(?:supplier|customer|rival|competitor|partner|parent)\b|[A-Z][\w&.-]*(?: [A-Z][\w&.-]*)*/g)].reverse() : []) {
      const words = m[0].split(' ').map(bare), led = before.slice(0, m.index), then = before.slice(m.index + m[0].length);
      if (/^(?:the company|we|our)$/i.test(m[0]) || words.some(w => own.has(w))) break;
      if (/^at /i.test(m[0])) { whose = m[0]; break; }
      // "In Europe" and "the Orbit line" are nobody, unless the people stand right behind the name.
      const apart = /\b(?:in|of|across|from|with|to)(?: the)? $/.test(led) || (/\b(?:the|its|our|an?) $/i.test(led) && /^ [a-z]/.test(then));
      whose = (!apart || /^(?:'s)? ?$/.test(then) ? words.find((w, k) => isOther(w, m.index === 0 && k === 0)) : undefined) ?? null;
      if (whose !== null) break;
    }
    if (whose === null) return null;
    theirs ??= whose;
  }
  return theirs;
}
/** A company by its name, and what may stand before one that a statement needn't name: "a lawsuit brought by", "more than at". */
const COMPANY = /((?:[A-Z][\w&'-]*,? (?:& )?)+)(?:Corp|Corporation|Inc|Incorporated|Ltd|Limited|plc|LLC|LLP|Group|Holdings|Co|AG|NV|SA|SE|CORP|CORPORATION|INC|LTD|PLC|GROUP|HOLDINGS|CO)\b/g;
const ASIDE = /\b(?:(?:brought|filed|made|signed) by|(?:than|unlike)(?: at)?)(?: the)? $/i;
/** Whether the piece of a page's sentence that says most of this is about another company, and the statement leaves it out. */
function leavesOut(words: readonly string[], text: string, s: Telling): boolean {
  const own = ownNames(s.c).map(w => w.toLowerCase()), named = s.others.join(' ').toLowerCase(), pieces = text.split(NEXT).map(x => ({ x, has: content(x).filter(w => words.includes(w)).length })), most = Math.max(...pieces.map(p => p.has));
  const sheets = [...s.c.owners.values()].flat().filter(n => n.length > 3).map(n => new RegExp(`\\b(${escape(n)})\\b`, 'g'));
  const isLeft = (x: string): boolean => [COMPANY, ...sheets].flatMap(r => [...x.matchAll(r)]).some(m => {
    const its = (m[1]!.match(WORD) ?? []).map(w => bare(w).toLowerCase()).filter(w => !BEGINS.has(w) && !own.includes(w));
    return its.length > 0 && !ASIDE.test(x.slice(0, m.index)) && !its.some(w => named.includes(w));
  });
  return pieces.filter(p => p.has === most).every(p => isLeft(p.x));
}
function doubt(clause: string, before: readonly string[], s: Telling): { why: Why | null; whose: readonly string[]; spoken: boolean } {
  const { figures } = figuresOf(clause), numbers = figures.filter(f => f.is === 'number'), words = matterOf(clause, s), named = ownersIn(clause, s.c), whose = named.length ? named : before, others = s.others.filter(n => clause.includes(n)), spoken = words.length + figures.length + named.length + others.length > 0;
  const open = s.whether || (MAYBE.test(clause) && (s.kind === 'reading' || s.kind === 'unconfirmed')), no = (why: Why | null): ReturnType<typeof doubt> => ({ why, whose, spoken });
  // An opinion about two things has its words from both. What it says of a figure, a day or a name still stands in one place.
  const then = /\b(?:from|was|were|had|been|before)\b/i.test(clause), bears = (u: Unit, w: string): boolean => { const its = then ? u.words : u.now; return its.has(w) || (w.length > 5 && [...its].some(x => x.startsWith(w.slice(0, -2)))) || (u.ours && OF_READINGS.has(w)); };
  const loose = !figures.length && !others.length && !PERIOD.test(clause);
  // "Awarded" isn't what "an award" says.
  const done = open ? [] : (figuresOf(clause).left.toLowerCase().match(/[a-z-]{3,}ed\b/g) ?? []).filter(w => words.includes(stem(w)));
  const ofItsOwn = new RegExp(`\\b(?:company|coin${s.c.sheet.about === 'the market' ? '' : `|${escape(s.c.sheet.name.split(' ')[0]!)}|${escape(s.c.sheet.subject.split('/')[0]!)}`})\\b`, 'i');
  const tests: [Why, (u: Unit) => boolean][] = [
    ['a figure that its items do not have', u => figures.every(f => f.is === 'day' || (held(f, u.figures) && !(f.is === 'number' && f.among !== null && !u.text.toLowerCase().includes(f.among.slice(0, 4)))))],
    ['a day that its items do not have', u => figures.every(f => f.is !== 'day' || onItsDay(f, numbers, u))],
    ['a name that its items do not have', u => (u.owner === null ? named.length > 0 || !before.length || !/\b(?:its|their|whose)\b/i.test(clause) : whose.includes(u.owner)) && !((u.abroad || /\bfear and greed\b/i.test(clause)) && ofItsOwn.test(clause)) && (!u.who.length || !(numbers.length || WAYS.bought.test(clause) || WAYS.sold.test(clause)) || words.some(w => u.who.includes(w))) && named.every(o => u.owner === o || s.c.owners.get(o)!.some(a => names(u.text, a))) && others.every(n => (numbers.length ? u.parts.some(p => p.text.includes(n) && (!u.ours || numbers.every(f => held(f, p.figures, true)))) : `${u.text} ${u.beside}`.includes(n)))],
    ['a word that only its items could bear out', u => [...(clause.match(PERIODS) ?? []), ...(clause.match(AGAINST_WHAT) ?? []), ...(clause.match(STEPS) ?? [])].every(p => `${u.text} ${u.beside}`.toLowerCase().includes(p.toLowerCase())) && (open || orderIn(clause).every(o => (o.startsWith('befor') && numbers.length ? u.parts.filter(p => numbers.some(f => held(f, p.figures, true))) : [u]).some(x => orderIn(x.text).includes(o)))) && [...clause.matchAll(RATE)].every(([, per]) => new RegExp(`\\b(?:per|a|an|each|every) (?:usual )?${per!}\\b`, 'i').test(u.text)) && done.every(w => `${u.text} ${u.beside}`.toLowerCase().includes(w) || (u.ours && OF_READINGS.has(stem(w)))) && (u.ours || !words.length || content(u.text).some(w => words.includes(w)) || open) && words.every(w => bears(u, w) || (open && (OUTCOME.has(w) || (loose && s.units.some(v => bears(v, w))))))],
    ['the other way round', u => measured(clause, u) && besideItsFigure(words, numbers, u) && thenAndNow(clause, u) && [...turnsOf([clause])].every(([p, ways]) => [...ways].every(w => u.turns.get(p)?.has(w) ?? true)) && (s.passive || byTheSame(clause, u, others, s.c))],
  ];
  let units = s.units;
  for (const [why, holds] of tests) {
    // An opinion stands on what speaks most of it, not on what says nothing against it.
    const most = open && words.length ? Math.max(...units.map(u => words.filter(w => bears(u, w)).length)) : 0;
    if (!units.some(u => holds(u) && words.filter(w => bears(u, w)).length >= most)) return no(why);
    units = units.filter(holds);
  }

  // Which way, piece by piece: "revenue rose and margins fell" has both, each of its own thing. That a reading is missing goes no way.
  const pieces = s.kind === 'gap' ? [] : carried(clause).map(([x, of]) => ({ ways: WAY_NAMES.filter(w => WAYS[w].test(without(x))), went: wentIn(`${of} ${x}`), words: matterOf(x, s), figures: figuresOf(x).figures })), went = pieces.flatMap(p => p.went);
  const isMove = (w: string | undefined): boolean => w === 'up' || w === 'down', not = NOT.test(clause), opposite = (p: string): string => { const [m, w] = p.split(' ') as [string, Way]; return `${m} ${OPPOSITE[w]}`; };
  if (went.some(p => isMove(p.split(' ')[1]) && units.some(u => !u.ours && !u.went.has(p) && u.went.has(opposite(p))))) return no('the other way round');
  if (open) units = [{ ...units[0]!, ours: units.every(u => u.ours), text: units.map(u => u.text).join(' \n '), parts: units.flatMap(u => u.parts), went: new Set(units.flatMap(u => [...u.went])) }];
  const why = units.map((u): Why | null => {
    const top = nearest(words, figures, u.parts);
    const goes = (p: (typeof pieces)[number], w: Way): boolean => { const pairs = isMove(w) ? p.went.filter(x => x.endsWith(` ${w}`)) : []; return pairs.length ? pairs.every(x => u.went.has(x)) : (p.words.length + p.figures.length ? nearest(p.words, p.figures, u.parts) : [...(u.ours ? u.parts.slice(0, 1) : []), ...top]).some(x => has(x, w, u.ours)); };
    if (!pieces.every(p => p.ways.every(w => (open && ['good', 'bad', 'better', 'worse'].includes(w) && !(u.ours && BE.test(clause) && denies(u.parts[0]!.text, w))) || goes(p, w)))) return 'the other way round';
    if (not ? !top.some(p => NOT.test(p.text)) : top.every(p => NOT.test(p.text))) return 'a not that is left out or added';
    if ([...clause.matchAll(BESIDE_WRONGLY)].some(([pair]) => !u.text.toLowerCase().includes(pair.toLowerCase()))) return 'a not that is left out or added';
    // What stands only where a "not" is, such as a lawsuit that was dismissed, isn't told without one.
    if (!not && words.some(w => { const at = (open ? s.units.flatMap(v => v.parts) : u.parts).filter(p => p.words.has(w)); return at.length > 0 && at.every(p => NOT.test(p.text)); })) return 'a not that is left out or added';
    if (CAUSED.test(clause) && !CAUSED.test(u.text) && !u.explains) return 'surer than its items';
    if (!u.ours && !s.speaks && [...clause.matchAll(PRAISE)].some(([w]) => !(open && HELPS.test(w)) && !u.beside.toLowerCase().includes(w.toLowerCase()))) return 'a claim without its speaker';
    const theirs = u.ours ? null : theirsIn(u.text, s.c);
    if (theirs !== null && (s.people || !clause.includes(theirs))) return 'a claim without its speaker';
    if (!u.ours && leavesOut(words, u.text, s)) return 'a name that is left out';
    // A page can say anything of itself and of others. So it is told as its words, with "may" as well, but for the plain figures of its business and for what a line of ours has too.
    const our = s.units.filter(v => v.ours), known = (w: string): boolean => MEASURES.has(w) || (open && OUTCOME.has(w)) || our.some(v => bears(v, w));
    const plainly = others.every(n => MEASURES.has(stem(n)) || our.some(v => names(v.text, n))) && (s.whether || s.acts || (words.every(known) && (open || numbers.length > 0)));
    if (!u.ours && !s.speaks && !plainly) return 'a claim without its speaker';
    if (!u.ours && !s.whether && !s.alone.every(x => standsAlone(x, our, bears, s))) return 'a claim without its speaker';
    if (open) return null;
    if (!u.ours && !OPEN.test(clause) && top.every(p => OPEN.test(p.text))) return 'surer than its items';
    if (THAN.test(clause) && !/\bthan\b/i.test(u.text)) return 'surer than its items';
    return null;
  });
  return no(why.includes(null) ? null : why[0]!);
}

/** The names in it that are somebody else's, or why one can't stand: each word with a capital has to be in the items, side by side as they write it. */
function nameless(left: string, read: readonly Read[], c: Context): Why | string[] {
  const own = new Set([...(c.sheet.name.match(WORD) ?? []).map(bare), c.sheet.subject.split('/')[0]!]), capitals = new Set(read.flatMap(r => [...r.capitals])), all = read.map(r => r.all).join(' \n ').replace(/\s+/g, ' '), found: string[] = [];
  for (const sentence of left.split(/(?<=[.!?:;])\s+|"/)) {
    const words = [...sentence.matchAll(WORD)].map(m => ({ w: bare(m[0]), at: m.index }));
    let run: string[] = [];
    const ends = (): boolean => {
      const together = run.join(' '), ok = run.length < 2 || all.includes(together) || c.sheet.name.replace(/[.,]/g, '').includes(together) || run.every(w => FREE.has(w) || own.has(w));
      if (run.some(w => !FREE.has(w) && !own.has(w))) found.push(together);
      run = [];
      return ok;
    };
    for (const [k, { w, at }] of words.entries()) {
      const last = words[k - 1], apart = last !== undefined && sentence.slice(last.at + last.w.length, at).trim() !== '';
      if (apart && !ends()) return 'a name that its items do not have';
      if (/[^ -~]/.test(w) && !all.includes(w)) return 'letters that are not plain';
      if (!/[A-Z]/.test(w)) {
        if (!ends()) return 'a name that its items do not have';
        const name = c.others.get(w);
        if (name !== undefined && !capitals.has(name) && !own.has(name)) return 'a name that its items do not have';
        continue;
      }
      const beginning = k === 0 && /^[A-Z][a-z'-]*$/.test(w), known = FREE.has(w) || own.has(w) || capitals.has(w);
      if (beginning && BEGINS.has(w.toLowerCase())) continue;
      // An ordinary word of the items that begins the sentence.
      if (beginning && new RegExp(`(?<![A-Za-z])${escape(w.toLowerCase())}(?![A-Za-z])`).test(all)) continue;
      if (!known) return 'a name that its items do not have';
      run.push(w);
    }
    if (!ends()) return 'a name that its items do not have';
  }
  return found;
}

export interface Checked { lists: AnalystAnswer; kept: number; dropped: { list: ListName; why: Why }[] }
export function checkEach(answer: AnalystAnswer, sheet: Sheet, banned: Banned): Checked {
  const c = contextOf(sheet, banned), out: Checked = { lists: Object.fromEntries(LISTS.map(l => [l, [] as Said[]])) as AnalystAnswer, kept: 0, dropped: [] }, before = new Set<string>();
  for (const list of LISTS) for (const said of answer[list]) {
    const key = squashed(said.text), why = out.lists[list].length >= MOST_IN_A_LIST ? 'too many in one list' : before.has(key) ? 'said twice' : against(list, said, c);
    if (why) { out.dropped.push({ list, why }); continue; }
    before.add(key);
    out.lists[list].push({ ...said, kind: kindOf(said, c), items: [...new Set(said.items)] });
    out.kept++;
  }
  return out;
}
/** The whole answer: refused when more than a third of it goes, or when nothing is left to begin with. `tell` hears what came of each statement either way. */
export function checkAnalyst(raw: string, sheet: Sheet, banned: Banned, tell: (c: Checked) => void = () => undefined): Validated<Checked> {
  const got = parseAnswer(raw, AnalystAnswer);
  if (!got.ok) return got;
  const checked = checkEach(got.answer, sheet, banned), all = checked.kept + checked.dropped.length;
  tell(checked);
  if (checked.dropped.length * 3 > all) return fail('the statements do not hold', `${checked.dropped.length} of ${all}: ${checked.dropped[0]!.why}`);
  if (!checked.lists.summary.length) return fail('the statements do not hold', 'no summary is left');
  return { ok: true, answer: checked };
}
