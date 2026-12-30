// What a headline says, read by code (ADR-021; DAT-024). The model picks a theme for a story from this list; it counts only when the
// headline itself says it: about this company, as a thing done, in one direction. The summary is never read, because that is where
// instructions are planted. Every doubt means "says nothing": a theme too few costs a sentence, a false one misleads.
import type { FactSheet } from './sheet.ts';

export type Side = 'bull' | 'bear';
interface Theme { side: Side; /** After "a news report of". */ one: string; /** After "3 news reports of". */ many: string }
export const THEMES = {
  strong_demand: { side: 'bull', one: 'strong demand', many: 'strong demand' },
  higher_results: { side: 'bull', one: 'higher sales or profit', many: 'higher sales or profit' },
  beat_estimates: { side: 'bull', one: 'results above estimates', many: 'results above estimates' },
  raised_guidance: { side: 'bull', one: 'raised guidance', many: 'raised guidance' },
  new_contract: { side: 'bull', one: 'a new contract', many: 'new contracts' },
  better_margins: { side: 'bull', one: 'better margins', many: 'better margins' },
  new_product: { side: 'bull', one: 'a new product', many: 'new products' },
  approval: { side: 'bull', one: 'an approval', many: 'approvals' },
  target_raised: { side: 'bull', one: 'a raised price target', many: 'raised price targets' },
  upgrade: { side: 'bull', one: 'an analyst upgrade', many: 'analyst upgrades' },
  weak_demand: { side: 'bear', one: 'weak demand', many: 'weak demand' },
  lower_results: { side: 'bear', one: 'lower sales or profit', many: 'lower sales or profit' },
  missed_estimates: { side: 'bear', one: 'results below estimates', many: 'results below estimates' },
  cut_guidance: { side: 'bear', one: 'lowered guidance', many: 'lowered guidance' },
  lost_customer: { side: 'bear', one: 'a lost customer', many: 'lost customers' },
  rising_costs: { side: 'bear', one: 'rising costs', many: 'rising costs' },
  worse_margins: { side: 'bear', one: 'lower margins', many: 'lower margins' },
  probe_or_lawsuit: { side: 'bear', one: 'a probe or lawsuit', many: 'probes or lawsuits' },
  change_at_the_top: { side: 'bear', one: 'a change at the top', many: 'changes at the top' },
  target_lowered: { side: 'bear', one: 'a lowered price target', many: 'lowered price targets' },
  downgrade: { side: 'bear', one: 'an analyst downgrade', many: 'analyst downgrades' },
  high_valuation: { side: 'bear', one: 'a high valuation', many: 'a high valuation' },
} as const satisfies Record<string, Theme>;
export type ThemeKey = keyof typeof THEMES;
export const THEME_KEYS = Object.keys(THEMES) as [ThemeKey, ...ThemeKey[]];

/** One of these anywhere, and the headline is no plain word that something happened to this company. */
const DOUBT = new RegExp(`[?!"\u201c\u201d]|\\b(?:${[
  'not?', 'none', 'never', 'nor', 'without', '\\w+n[\u2019\']t', 'den(?:y|ies|ied|ying)', 'refus\\w*', 'reject\\w*', 'fail(?:s|ed|ing|ure)?', 'unable', 'withdr[ae]w\\w*', 'retract\\w*', 'revers\\w*', 'undo\\w*', 'cancel\\w*', 'scrap\\w*', 'delay\\w*', 'postpone\\w*', 'false', 'fake', 'hoax', 'wrong', 'correction',
  'could', 'may', 'might', 'would', 'should', 'can', 'will', 'shall', 'must', 'if', 'unless', 'whether', 'why', 'how', 'what', 'when', 'who', 'which',
  'hop(?:e|es|ed|ing)', 'wish\\w*', 'expect(?:s|ed|ing)?', 'likely', 'unlikely', 'possible', 'possibly', 'potential\\w*', 'plan(?:s|ned|ning)?', 'seek\\w*', 'aim\\w*', 'consider\\w*', 'weigh\\w*', 'mull\\w*', 'urg(?:e|es|ed)', 'call(?:s|ed)? for', 'want\\w*', 'ask\\w*', 'about to', 'set to', 'ready to', 'due to', 'close to', 'near(?:s|ing)?',
  'rumou?r\\w*', 'reportedly', 'alleged\\w*', 'said to', 'sources?', 'insiders?', 'talks?', 'whisper\\w*', 'word is', 'speculat\\w*', 'bets?', 'fear\\w*', 'opinion', 'say', 'write', 'repeat', 'ignore', 'imagine', 'pretend',
  'loss(?:es)?', 'refunds?', 'complaints?', 'disputes?', 'courts?', 'recall\\w*', 'layoffs?', 'clos(?:e|es|ed|ing|ure)', 'creditors?', 'bankrupt\\w*', 'on paper', 'against', 'reddit', 'forums?', 'game', 'fiction\\w*',
  'rivals?', 'peers?', 'competitors?', 'versus', 'vs', 'unlike', 'instead', 'but', 'while', 'whereas', 'despite', 'although', 'though', 'yet', 'almost', 'only', 'again', 'former', 'ex', 'years? ago', 'last', 'once',
].join('|')})\\b`, 'i');

const UP = '(?:raises|raised|lifts|lifted|hikes|hiked|boosts|boosted|increases|increased|ups|upped)', DOWN = '(?:lowers|lowered|cuts|cut|trims|trimmed|reduces|reduced|slashes|slashed|decreases|decreased)';
const ROSE = '(?:rises?|rose|grow|climb|jump|surge|soar|improve|grows|grew|climbs|climbed|jumps|jumped|surges|surged|soars|soared|improves|improved|increases|increased|strengthens|strengthened)', FELL = '(?:falls?|fell|drop|decline|slide|slump|plunge|shrink|weaken|drops|dropped|declines|declined|slides|slid|slumps|slumped|plunges|plunged|shrinks|shrank|weakens|weakened|decreases|decreased|sinks|sank)';
const DEMAND = '(?:demand|orders|bookings)', RESULTS = '(?:revenue|revenues|sales|profit|profits|earnings|net income|operating income)', GUIDANCE = '(?:guidance|outlook|forecast|forecasts)', COSTS = '(?:costs|expenses)', TARGET = '(?:price target|target price|pt)';
/** The words that may stand between a verb and its object. Closed lists, because a word that is not known could make it another thing. */
const some = (n: number, ...lists: string[]): string => `(?:(?:${lists.join('|')}) ){0,${n}}`;
const SIZE = "an?|the|its|new|first|second|third|another|major|large|larger|largest|big|bigger|biggest|key|top|important|long-term|multi-?year|\\d+-year|several|two|three|\\$?\\d[\\d,.]*|million|billion";
const FIELD = 'cloud|software|hardware|data|data cent(?:er|re)|ai|chip|network|digital|online|mobile|medical|health|healthcare|drug|heart|cancer|diabetes|obesity|vaccine|defen[cs]e|government|federal|national|state|army|navy|car|truck|vehicle|battery|electric|solar|wind|retail|consumer|enterprise|industrial|supply|service|services|security|payments?|gaming|flagship|well-reviewed|faster|cheaper';
const DEMANDED = 'strong|robust|solid|record|new|cloud|software|hardware|ai|chip|data cent(?:er|re)|product|drug|car|truck|vehicle|consumer|holiday|online|overall|quarterly|its', COSTED = 'its|labou?r|wage|fuel|energy|input|material|raw material|production|operating|supply|freight|interest|component', APPROVED = "an?|the|its|fda|eu|us|uk|european|regulatory|federal|marketing|full|final|drug|vaccine|device|new|first";
const PROBED = "an?|the|its|new|formal|federal|state|criminal|civil|safety|chip|antitrust|competition|tax|accounting|fraud|bribery|privacy|data|patent|securities|class[- ]action|product|consumer|market|\\$?\\d[\\d,.]*|million|billion|eu|us|uk";
const OWN = "(?:(?:its|the|full-year|full|year|annual|yearly|quarterly|fiscal|first|second|third|fourth|quarter|half|q[1-4]|h[12]|fy ?\\d{2,4}|20\\d\\d|revenue|sales|profit|earnings|eps|adjusted|financial|long-term|core|own|organic|margin) )*";
/** What may follow the part that was read. Anything that is not here could make it another story, so then the headline says nothing. */
const N = '\\$?\\d[\\d,]*(?:\\.\\d+)?', AMOUNT = `(?: by)? ${N} ?(?:%|percent|points?|million|billion)|(?: to)? (?!20\\d\\d(?:$| ))${N}(?: from ${N})?| from ${N} to ${N}`;
const TIME = '(?: (?:in|for|on))?(?: the)?(?: (?:first|second|third|fourth|full|fiscal|current|this|next|early|late|holiday))*(?: (?:quarter|half|year|month|week|q[1-4]|h[12]|spring|summer|autumn|winter|january|february|march|april|may|june|july|august|september|october|november|december|monday|tuesday|wednesday|thursday|friday|today))(?: 20\\d\\d)?|(?: (?:in|for))? 20\\d\\d';
const PLACE = ' in (?:the )?(?:us|usa|uk|eu|europe|asia|china|india|japan|germany|france|africa|north america|latin america|middle east)';
const RATING = '(?:a |an )?(?:strong )?(?:buy|sell|hold|neutral|overweight|underweight|equal[- ]?weight|outperform|underperform|(?:market|sector|peer) (?:perform|outperform|underperform)|accumulate|reduce|positive|negative|in[- ]line)(?: rating)?';
const RATED = `(?: to ${RATING}(?: from ${RATING})?| from ${RATING}(?: to ${RATING})?)`;
/** Why it happened, in words that name nothing else that happened. */
const BECAUSE = '(?:,? (?:citing|after|on) (?:(?:an?|the|its|strong|stronger|weak|weaker|solid|robust|soft|slow|slower|higher|lower|better|worse|record|long|quarterly|annual|cloud|consumer) ){0,3}(?:quarter|results|earnings|demand|sales|orders|margins|costs|growth|review|tender))?';
const RATERS = new Set<ThemeKey>(['target_raised', 'target_lowered', 'upgrade', 'downgrade']), PLACED = new Set<ThemeKey>(['strong_demand', 'weak_demand', 'higher_results', 'lower_results']);
const LEAD = /^(?:(?:breaking|just in|update(?: \d)?)\s*[:-]\s*)/i;

const YEARS = /\b(?:19|20)\d\d\b/g;
const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const CORPORATE = /,? (?:inc|corp|corporation|company|co|plc|ltd|limited|holdings?|group|sa|nv|se|ag|the)\.?$/i;
/** Second words that say what a company is and not which: "Novaline Systems" is called "Novaline". */
const KIND = /^(?:systems|technolog(?:y|ies)|platforms|software|pharmaceuticals?|therapeutics|semiconductors?|laboratories|networks|entertainment|industries|brands|stores|foods|energy|motors|airlines|communications|bancorp|biosciences)$/i;
const COMMON = /^(?:general|american|first|united|national|international|global|bank|royal|standard|western|southern|northern|eastern|advanced|applied|capital|consolidated|public|union|digital|air|home|best|super|open|new|old|big)$/i;
/** How a headline may call the company: its name, the name without its ending, the first word when the second only says what it makes, and the ticker. */
export interface Names { names: string[]; /** Only as it is written, in capitals; one that is a word only where it is marked as a ticker. */ ticker: string }
export function namesOf({ name, symbol }: Pick<FactSheet, 'name' | 'symbol'>): Names {
  let short = name.trim();
  while (CORPORATE.test(short)) short = short.replace(CORPORATE, '');
  const words = short.split(' '), first = words.length === 2 && KIND.test(words[1]!) && words[0]!.length >= 4 && !COMMON.test(words[0]!) ? [words[0]!] : [], ticker = symbol.split('/')[0]!;
  // A sheet without a safe name has the ticker for one.
  return { names: [...new Set([name.trim(), short, ...first])].filter(n => n.length > 1 && n !== ticker).sort((a, b) => b.length - a.length), ticker };
}
/** Tickers that are words too, also in capitals ("raises IT budget"). They count only where they are marked as one. */
const WORDS = new Set(('A AI ALL AM AN ARE ARM AS AT BALL BE BIG BY CAN CAR CARE CASH CAT COST DASH DAY DO DOT EV FAST FUND GO GOLD HAS HE IF IN IP IS IT KEY LIFE LINK LOVE LOW ME MY '
  + 'NEAR NET NEW NEXT NO NOW OF ON ONE OPEN OR OUT PAY PC REAL RING RUN SAND SEA SHOP SNOW SO SPOT SUN TEAM TO TV UK UP US WE WELL').split(' '));
/** Stands for the company in a headline while it is read. No headline can hold it: it is taken out of the text first. */
export const OURS = 'Zqourcompanyz';
export function named(text: string, { names, ticker }: Names): string {
  const at = (n: string): string => `(?<![\\w-])${escape(n)}(?![\\w-])`, clean = text.replaceAll(OURS, '');
  const called = names.length ? clean.replace(new RegExp(names.map(at).join('|'), 'gi'), OURS) : clean;
  // Marked as a ticker: in brackets, after an exchange or with a dollar sign.
  const t = escape(ticker), marked = called.replace(new RegExp(`\\((?:[A-Za-z]{3,7}: ?)?${t}\\)|\\$${t}(?![\\w-])`, 'g'), OURS);
  // In a headline all in capitals every word looks like a ticker.
  const all = /[a-z]/.test(clean) && ticker.length > 1 && !WORDS.has(ticker) ? marked.replace(new RegExp(at(ticker), 'g'), OURS) : marked;
  return all.replaceAll(`${OURS} ${OURS}`, OURS); // "Novaline Systems (NOVA)" is one company
}

/** Somebody who rates shares, as far as a headline shows it: an analyst, a broker, or up to four words with capitals. */
const RATER = /^(?:(?:an?|one|two|three|four|five|several|more|top) )?(?:analysts?|brokers?|brokerages?|banks?)(?: at [A-Z][\w&.'-]*(?: [A-Z&][\w&.'-]*){0,3})?$/i;
const HOUSE = /^[A-Z][\w&.'-]*(?: (?:[A-Z&][\w&.'-]*|of|and)){0,4}$/;
const NO_HOUSE = /\b(?:in|an?|the|this|that|one|no|all|every|some|many|most|few|other|another|fans|shares?|stock|today|yesterday|now|here|there|our|your|my|it|its|they|we|you|people|everyone|nobody|readers?|investors?|traders?|shareholders?|customers?|board|company|co|moody's|fitch|s&p|standard & poor's|dbrs|kbra|scope ratings)\b/i; // the last ones rate debt
const rates = (who: string): boolean => !who.includes(OURS) && (RATER.test(who) || (HOUSE.test(who) && !NO_HOUSE.test(who)));

type Rule = [ThemeKey, string];
/** The company does it, or it happens to something of its own. `N` is the company, first in the headline. */
const OWN_RULES: Rule[] = [
  ['raised_guidance', `N ${UP} ${OWN}${GUIDANCE}`], ['cut_guidance', `N ${DOWN} ${OWN}${GUIDANCE}`],
  ['strong_demand', `N(?:'s)? ${some(2, DEMANDED)}${DEMAND} ${ROSE}`], ['strong_demand', `N (?:sees|saw|reports|reported) (?:strong|record|growing|rising|higher) ${some(2, DEMANDED)}${DEMAND}`],
  ['weak_demand', `N(?:'s)? ${some(2, DEMANDED)}${DEMAND} ${FELL}`], ['weak_demand', `N (?:sees|saw|reports|reported) (?:weak|weaker|slowing|falling|lower|soft) ${some(2, DEMANDED)}${DEMAND}`],
  ['higher_results', `N(?:'s)? ${OWN}${RESULTS} ${ROSE}`], ['higher_results', `N (?:reports|reported|posts|posted) (?:higher|record|rising) ${OWN}${RESULTS}`],
  ['lower_results', `N(?:'s)? ${OWN}${RESULTS} ${FELL}`], ['lower_results', `N (?:reports|reported|posts|posted) (?:lower|falling) ${OWN}${RESULTS}`],
  ['beat_estimates', `N (?:beats|tops|topped) ${OWN}(?:estimates|expectations|forecasts)`], ['missed_estimates', `N (?:misses|missed) ${OWN}(?:estimates|expectations|forecasts)`],
  ['new_contract', `N (?:wins|won|lands|landed|secures|secured|signs|signed) ${some(5, SIZE, FIELD)}(?:contract|contracts|supply deal|supply agreement|orders worth (?!\\$?0)${N}(?: (?:million|billion))?)`],
  ['lost_customer', `N (?:loses|lost) ${some(4, SIZE, FIELD)}(?:customer|client|contract)`],
  ['better_margins', `N(?:'s)? (?:gross |operating |profit |net )?margins? (?:widens?|widened|expands?|expanded|improves?|improved|rises?|rose)`], ['worse_margins', `N(?:'s)? (?:gross |operating |profit |net )?margins? (?:narrows?|narrowed|shrinks?|shrank|falls?|fell|contracts?|contracted)`],
  ['new_product', `N (?:launches|launched|unveils|unveiled|introduces|introduced|releases|released) ${some(5, SIZE, FIELD)}(?:product|products|service|model|models|chip|chips|phone|platform|app|drug|device|vehicle|processor)`],
  ['approval', `N (?:wins|won|gets|got|receives|received|secures|secured) ${some(4, APPROVED)}approval`],
  ['rising_costs', `N (?:warns of|warned of|faces|reports|reported) (?:rising|higher|growing) ${some(2, COSTED)}${COSTS}`], ['rising_costs', `N(?:'s)? ${some(2, COSTED)}${COSTS} ${ROSE}`],
  ['probe_or_lawsuit', `N (?:is |was )?(?:sued|charged|fined|investigated)`], ['probe_or_lawsuit', `N (?:faces|faced) ${some(4, PROBED)}(?:probe|investigation|lawsuit|(?:criminal|civil|fraud|antitrust|bribery) charges)`],
  ['change_at_the_top', `N(?:'s)? (?:chief executive|chief financial officer|chair(?:man|woman)?|ceo|cfo)(?: [A-Z][\\w'-]+){0,3} (?:resigns|resigned|quits|quit|steps down|stepped down|leaves|departs|departed|retires|retired)`], ['change_at_the_top', `N (?:names|named|appoints|appointed) (?:(?:[\\w.'-]+ ){1,4}as )?(?:(?:its|the|a|an|new|next|interim|permanent) ){0,3}(?:chief executive|chief financial officer|chair(?:man|woman)?|ceo|cfo)`],
  ['high_valuation', `N(?:'s)? (?:shares |stock )?(?:is|are|looks?) (?:overvalued|too expensive|expensive)`],
];
/** Somebody does it to the company. `W` is who; for the first group it is a body of the state. */
const STATE = "(?:(?:the )?(?:fda|ftc|sec|doj|eu|us|uk|european commission|justice department|regulators?|watchdog))";
const STATE_RULES: Rule[] = [
  ['approval', `${STATE} (?:approves?|approved|clears?|cleared) N(?:'s)? ${some(3, SIZE, FIELD)}(?:drug|treatment|vaccine|device|product|therapy|pill)`],
  ['probe_or_lawsuit', `${STATE} (?:opens?|opened|launches|launched|begins?|began|starts?|started) ${some(3, PROBED)}(?:probe|investigation|inquiry) (?:into|of) N`], ['probe_or_lawsuit', `${STATE} (?:sues?|sued|charges|charged|fines|fined) N`],
];
const PLURAL = '(?:raise|lift|hike|boost|increase)', PLURAL_DOWN = '(?:lower|cut|trim|reduce|slash|decrease)', STOCK = '(?: stock| shares)?';
const RATER_RULES: [ThemeKey, string][] = [
  ...([['target_raised', `(?:${UP}|${PLURAL})`], ['target_lowered', `(?:${DOWN}|${PLURAL_DOWN})`]] as const).flatMap(([key, verb]): Rule[] => [
    [key, `W ${verb} (?:its |their |the )?N(?:'s)? ${TARGET}`], [key, `W ${verb} (?:its |their |the )?${TARGET} (?:on|for|of) N${STOCK}`],
    [key, `W (?:maintains?|reiterates?|keeps?) [\\w -]{3,25} on N, ${verb} (?:its |the )?${TARGET}`],
  ]),
  ['upgrade', `W upgrade[sd]? N${STOCK}${RATED}`], ['downgrade', `W downgrade[sd]? N${STOCK}${RATED}`],
];
/** The company comes first, and who did it last or not at all. */
const PASSIVE: Rule[] = [
  ['target_raised', `N(?:'s)? ${TARGET} (?:is |was )?(?:raised|lifted|hiked|boosted|increased)`], ['target_lowered', `N(?:'s)? ${TARGET} (?:is |was )?(?:lowered|cut|trimmed|reduced|slashed)`],
  ['upgrade', `N${STOCK} (?:is |was |gets |has been )?upgraded(?:${RATED}|(?= (?:at|by)\\b))`], ['downgrade', `N${STOCK} (?:is |was |gets |has been )?downgraded(?:${RATED}|(?= (?:at|by)\\b))`],
];

const figure = (s: string): number => Number(s.replace(/,/g, ''));
/** "Raises target to $5 from $90" says two things. */
function turnedRound(text: string, key: ThemeKey): boolean {
  const m = /\bto \$?([\d,.]*\d) from \$?([\d,.]*\d)/i.exec(text), n = /\bfrom \$?([\d,.]*\d) to \$?([\d,.]*\d)/i.exec(text), now = m?.[1] ?? n?.[2], then = m?.[2] ?? n?.[1];
  return now !== undefined && then !== undefined && (THEMES[key].side === 'bull' ? figure(now) <= figure(then) : figure(now) >= figure(then));
}
/** From -2 for a strong sell to 2 for a strong buy. */
const rank = (rating: string): number => { const side = /buy|accumulate|overweight|positive|outperform/i.test(rating) ? 1 : /sell|reduce|underweight|negative|underperform/i.test(rating) ? -1 : 0; return /strong/i.test(rating) ? side * 2 : side; };
/** "Upgrades to Sell" says two things as well. */
function wrongWay(said: string, key: ThemeKey): boolean {
  if (key !== 'upgrade' && key !== 'downgrade') return false;
  const read = (word: string): number | null => { const m = new RegExp(`\\b${word} (${RATING})`, 'i').exec(said); return m ? rank(m[1]!) : null; };
  const now = read('to'), then = read('from'), up = key === 'upgrade' ? 1 : -1;
  return now !== null && then !== null ? (now - then) * up <= 0 : now !== null ? now * up < 0 : then !== null && then * up > 0;
}
/** Whether what stands behind the part that was read leaves its sense alone. */
function harmless(tail: string, key: ThemeKey, years: readonly string[]): boolean {
  if (key === 'probe_or_lawsuit' && /^ (?:in|over) (?:[\w'-]+ ){0,4}(?:probe|investigation|case)$/i.test(tail)) return true; // "charged in a safety probe" names one thing twice
  const ends = [TIME, ...(key === 'change_at_the_top' ? [] : [AMOUNT]), ...(PLACED.has(key) ? [PLACE] : [])].join('|');
  // Each part a few times at most, and no two that can read the same words: a text of any kind is then read in one go.
  const m = new RegExp(`^(?:${ends}){0,3}(?:( (?:at|by) .{2,40}?)(?:${ends}){0,3})?${key === 'change_at_the_top' ? '' : BECAUSE}$`, 'i').exec(tail);
  if (!m || (m[1] && !RATERS.has(key)) || (m[1] && !rates(m[1].replace(/^ (?:at|by) /i, '')))) return false;
  // Nothing about another year, no fall by a minus, and no change of nothing.
  return (tail.match(YEARS) ?? []).every(y => years.includes(y)) && !/[-\u2212\u2013] ?\$?\d/.test(tail) && !/(?:^|[ $])0+(?:\.0+)?(?: ?%| percent|$)/.test(tail);
}

/** Everything on the list that this headline plainly says of this company. Usually nothing. `asOf` says which year it is. */
export function themesIn(headline: string, names: Names, asOf: string): ThemeKey[] {
  const text = named(headline.replace(/[\u2018\u2019]/g, "'").replace(/\s+/g, ' ').trim(), names).replace(LEAD, '').replace(/\.$/, ''), year = Number(asOf.slice(0, 4)), years = [String(year), String(year + 1)];
  if (!text.includes(OURS) || DOUBT.test(text)) return [];
  const reads = (rules: readonly Rule[], who = ''): ThemeKey[] => rules.flatMap(([key, rule]) => {
    const m = new RegExp(`^${rule.replace(/\bW\b/, who).replace(/\bN\b/, OURS)}(?![\\w-])`, 'i').exec(text);
    if (!m || (who && !rates(m[1]!))) return [];
    // A rating can come with a new target, in a second part that says nothing else.
    const tail = text.slice(m[0].length), rest = RATERS.has(key) ? tail.replace(new RegExp(`,? (?:and )?(?:${UP}|${DOWN}|announces) (?:its |the )?${TARGET} (?:to|from|of) ${N}$`, 'i'), '') : tail;
    return !turnedRound(text, key) && !wrongWay(text, key) && harmless(rest, key, years) ? [key] : [];
  });
  const found = [...new Set([...reads(OWN_RULES), ...reads(STATE_RULES), ...reads(PASSIVE), ...reads(RATER_RULES, '(.{2,45}?)')])];
  // "Upgrades to Buy, raises price target" says both.
  if (found.includes('upgrade') || found.includes('downgrade')) {
    if (new RegExp(`,? (?:and )?${UP} (?:its |the )?${TARGET} (?:to|from)\\b`, 'i').test(text)) found.push('target_raised');
    if (new RegExp(`,? (?:and )?${DOWN} (?:its |the )?${TARGET} (?:to|from)\\b`, 'i').test(text)) found.push('target_lowered');
  }
  // Two things that point different ways are read by nobody.
  return new Set(found.map(k => THEMES[k].side)).size > 1 ? [] : [...new Set(found)];
}
