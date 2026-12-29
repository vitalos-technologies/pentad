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
/** Every word that says something was done or moved. A second one outside the part that was read could turn it round, so there may be none. */
const ACTS = new RegExp(`\\b(?:${[UP, DOWN, ROSE, FELL, '(?:raise|lift|hike|boost|increase|lower|trim|reduce|slash|decrease|rise|grow|climb|jump|surge|soar|improve|fall|drop|decline|slide|slump|plunge|shrink|weaken)s?', '(?:raising|lifting|boosting|increasing|lowering|cutting|trimming|reducing|rising|growing|falling|dropping|declining|improving)', '(?:up|down)grad\\w*',
  '(?:win|won|wins|winning|los(?:e|es|t|ing|s)|beat|beats|miss|misses|missed|tops|topped|launch\\w*|unveil\\w*|introduc\\w*|releas\\w*|approv\\w*|clear(?:s|ed)?|block(?:s|ed)?|ban(?:s|ned)?|sue[sd]?|charg\\w*|fin(?:es|ed)|prob(?:e|es|ed)|investigat\\w*|resign\\w*|quits?|leav\\w*|left|depart\\w*|retir\\w*|fir(?:es|ed)|names|named|appoint\\w*|halt\\w*|recall\\w*|warn\\w*|withhold\\w*|end(?:s|ed)|stop(?:s|ped)?|exit\\w*|keeps?|kept|maintain\\w*|reiterat\\w*|settl\\w*|dismiss\\w*|and|or)',
].join('|')})\\b`, 'i');
/** Up to five words between a verb and its object, none of which can change who did what. */
const between = (n: number): string => `(?:(?!(?:and|or|of|to|over|after|before|against|on|from|in|into|for|by|with|as|end|vote|fight|case|appeal|right|bid|review)\\b)[\\w$%&.'\u2019-]+ ){0,${n}}`;
const OWN = "(?:(?:its|the|full-year|full|year|annual|yearly|quarterly|fiscal|first|second|third|fourth|quarter|half|q[1-4]|h[12]|fy ?\\d{2,4}|20\\d\\d|revenue|sales|profit|earnings|eps|adjusted|financial|long-term|core|own|organic|margin) )*";
/** What may follow the part that was read: nothing, or where, when, by how much and why. */
const TAIL = /^(?: [\d.,]+ ?%)?(?: (?:to|from|by|on|at|after|as|following|amid|citing|for|in|with|over|into|of|around)\b.*|, citing\b.*)?$/i;
const LEAD = /^(?:(?:breaking|just in|update(?: \d)?)\s*[:-]\s*)/i;

const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const CORPORATE = /,? (?:inc|corp|corporation|company|co|plc|ltd|limited|holdings?|group|sa|nv|se|ag|the)\.?$/i;
/** Second words that say what a company is and not which: "Novaline Systems" is called "Novaline". */
const KIND = /^(?:systems|technolog(?:y|ies)|platforms|software|pharmaceuticals?|therapeutics|semiconductors?|laboratories|networks|entertainment|industries|brands|stores|foods|energy|motors|airlines|communications|bancorp|biosciences)$/i;
const COMMON = /^(?:general|american|first|united|national|international|global|bank|royal|standard|western|southern|northern|eastern|advanced|applied|capital|consolidated|public|union|digital|air|home|best|super|open|new|old|big)$/i;
/** How a headline may call the company: its name, the name without its ending, the first word when the second only says what it makes, and the ticker. */
export function namesOf({ name, symbol }: Pick<FactSheet, 'name' | 'symbol'>): string[] {
  let short = name.trim();
  while (CORPORATE.test(short)) short = short.replace(CORPORATE, '');
  const words = short.split(' '), first = words.length === 2 && KIND.test(words[1]!) && words[0]!.length >= 4 && !COMMON.test(words[0]!) ? [words[0]!] : [];
  return [...new Set([name.trim(), short, ...first, symbol.split('/')[0]!])].filter(n => n.length > 1).sort((a, b) => b.length - a.length);
}

/** Somebody who rates shares, as far as a headline shows it: an analyst, a broker, or up to four words with capitals. */
const RATER = /^(?:(?:an?|one|two|three|four|five|several|more|top) )?(?:analysts?|brokers?|brokerages?|banks?)(?: at [A-Z][\w&.'-]*(?: [A-Z&][\w&.'-]*){0,3})?$/i;
const HOUSE = /^[A-Z][\w&.'-]*(?: (?:[A-Z&][\w&.'-]*|of|and)){0,4}$/;
const NO_HOUSE = /\b(?:in|an?|the|this|that|one|no|all|every|some|many|most|few|other|another|fans|shares?|stock|today|yesterday|now|here|there|our|your|my|it|its|they|we|you|people|everyone|nobody|readers?|investors?|traders?|shareholders?|customers?|board|company|co)\b/i;
const rates = (who: string, own: RegExp): boolean => !own.test(who) && (RATER.test(who) || (HOUSE.test(who) && !NO_HOUSE.test(who)));

type Rule = [ThemeKey, string];
/** The company does it, or it happens to something of its own. `N` is the company, first in the headline. */
const OWN_RULES: Rule[] = [
  ['raised_guidance', `N ${UP} ${OWN}${GUIDANCE}`], ['cut_guidance', `N ${DOWN} ${OWN}${GUIDANCE}`],
  ['strong_demand', `N(?:'s)? ${between(2)}${DEMAND} ${ROSE}`], ['strong_demand', `N (?:sees|saw|reports|reported) (?:strong|record|growing|rising|higher) ${between(2)}${DEMAND}`],
  ['weak_demand', `N(?:'s)? ${between(2)}${DEMAND} ${FELL}`], ['weak_demand', `N (?:sees|saw|reports|reported) (?:weak|weaker|slowing|falling|lower|soft) ${between(2)}${DEMAND}`],
  ['higher_results', `N(?:'s)? ${OWN}${RESULTS} ${ROSE}`], ['higher_results', `N (?:reports|reported|posts|posted) (?:higher|record|rising) ${OWN}${RESULTS}`],
  ['lower_results', `N(?:'s)? ${OWN}${RESULTS} ${FELL}`], ['lower_results', `N (?:reports|reported|posts|posted) (?:lower|falling) ${OWN}${RESULTS}`],
  ['beat_estimates', `N (?:beats|tops|topped) ${OWN}(?:estimates|expectations|forecasts)`], ['missed_estimates', `N (?:misses|missed) ${OWN}(?:estimates|expectations|forecasts)`],
  ['new_contract', `N (?:wins|won|lands|landed|secures|secured|signs|signed) ${between(5)}(?:contract|contracts|order|supply deal|supply agreement)`],
  ['lost_customer', `N (?:loses|lost) ${between(5)}(?:customer|client|contract)`],
  ['better_margins', `N(?:'s)? (?:gross |operating |profit |net )?margins? (?:widens?|widened|expands?|expanded|improves?|improved|rises?|rose)`], ['worse_margins', `N(?:'s)? (?:gross |operating |profit |net )?margins? (?:narrows?|narrowed|shrinks?|shrank|falls?|fell|contracts?|contracted)`],
  ['new_product', `N (?:launches|launched|unveils|unveiled|introduces|introduced|releases|released) ${between(5)}(?:product|products|service|model|models|chip|chips|phone|platform|app|drug|device|vehicle|processor)`],
  ['approval', `N (?:wins|won|gets|got|receives|received|secures|secured) ${between(5)}approval`],
  ['rising_costs', `N (?:warns of|warned of|faces|reports|reported) (?:rising|higher|growing) ${between(2)}${COSTS}`], ['rising_costs', `N(?:'s)? ${between(1)}${COSTS} ${ROSE}`],
  ['probe_or_lawsuit', `N (?:is |was )?(?:sued|charged|fined|investigated)`], ['probe_or_lawsuit', `N (?:faces|faced) ${between(4)}(?:probe|investigation|lawsuit|charges)`],
  ['change_at_the_top', `N(?:'s)? (?:chief executive|chief financial officer|chair(?:man|woman)?|ceo|cfo)(?: [A-Z][\\w'-]+){0,3} (?:resigns|resigned|quits|quit|steps down|stepped down|leaves|departs|departed|retires|retired)`], ['change_at_the_top', `N (?:names|named|appoints|appointed) ${between(4)}(?:chief executive|chief financial officer|chair(?:man|woman)?|ceo|cfo)`],
  ['high_valuation', `N(?:'s)? (?:shares |stock )?(?:is|are|looks?) (?:overvalued|too expensive|expensive)`],
];
/** Somebody does it to the company. `W` is who; for the first group it is a body of the state. */
const STATE = "(?:(?:the )?(?:fda|ftc|sec|doj|eu|us|uk|european commission|justice department|regulators?|watchdog))";
const STATE_RULES: Rule[] = [
  ['approval', `${STATE} (?:approves?|approved|clears?|cleared) N(?:'s)? ${between(3)}(?:drug|treatment|vaccine|device|product|therapy|pill)`],
  ['probe_or_lawsuit', `${STATE} (?:opens?|opened|launches|launched|begins?|began|starts?|started) ${between(3)}(?:probe|investigation|inquiry) (?:into|of) N`], ['probe_or_lawsuit', `${STATE} (?:sues?|sued|charges|charged|fines|fined) N`],
];
const PLURAL = '(?:raise|lift|hike|boost|increase)', PLURAL_DOWN = '(?:lower|cut|trim|reduce|slash|decrease)', STOCK = '(?: stock| shares)?';
const RATER_RULES: [ThemeKey, string][] = [
  ...([['target_raised', `(?:${UP}|${PLURAL})`], ['target_lowered', `(?:${DOWN}|${PLURAL_DOWN})`]] as const).flatMap(([key, verb]): Rule[] => [
    [key, `W ${verb} (?:its |their |the )?N(?:'s)? ${TARGET}`], [key, `W ${verb} (?:its |their |the )?${TARGET} (?:on|for|of) N${STOCK}`],
    [key, `W (?:maintains?|reiterates?|keeps?) [\\w -]{3,25} on N, ${verb} (?:its |the )?${TARGET}`],
  ]),
  ['upgrade', `W upgrade[sd]? N${STOCK}(?= (?:to|from)\\b|$)`], ['downgrade', `W downgrade[sd]? N${STOCK}(?= (?:to|from)\\b|$)`],
];
/** The company comes first, and who did it last or not at all. */
const PASSIVE: Rule[] = [
  ['target_raised', `N(?:'s)? ${TARGET} (?:is |was )?(?:raised|lifted|hiked|boosted|increased)`], ['target_lowered', `N(?:'s)? ${TARGET} (?:is |was )?(?:lowered|cut|trimmed|reduced|slashed)`],
  ['upgrade', `N${STOCK} (?:is |was |gets |has been )?upgraded(?= (?:to|from|at|by)\\b|$)`], ['downgrade', `N${STOCK} (?:is |was |gets |has been )?downgraded(?= (?:to|from|at|by)\\b|$)`],
];

/** The words of a headline that can turn its meaning round, in order: two headlines that differ in one of these are two stories. */
export const turnsOf = (headline: string): string => [...headline.toLowerCase().replace(/[\u2018\u2019]/g, "'").matchAll(new RegExp(`${DOUBT.source}|${ACTS.source}`, 'gi'))].map(m => m[0]).join(' ');

const figure = (s: string): number => Number(s.replace(/,/g, ''));
/** "Raises target to $5 from $90" says two things. */
function turnedRound(text: string, key: ThemeKey): boolean {
  const m = /\bto \$?([\d,.]*\d) from \$?([\d,.]*\d)/i.exec(text), n = /\bfrom \$?([\d,.]*\d) to \$?([\d,.]*\d)/i.exec(text), now = m?.[1] ?? n?.[2], then = m?.[2] ?? n?.[1];
  return now !== undefined && then !== undefined && (THEMES[key].side === 'bull' ? figure(now) <= figure(then) : figure(now) >= figure(then));
}
/** Guidance "for" anything but a time is somebody else's, or about something else. */
const FOR_A_TIME = /^ for (?:the |this |next |its |all )?(?:full |fiscal |second |first |third |fourth |current |rest |whole )*(?:year|quarter|half|q[1-4]|fy|h[12]|20\d\d|spring|summer|autumn|winter)\b/i;

/** Everything on the list that this headline plainly says of this company. Usually nothing. */
export function themesIn(headline: string, names: readonly string[]): ThemeKey[] {
  const text = headline.replace(/[\u2018\u2019]/g, "'").replace(/\s+/g, ' ').trim().replace(LEAD, '').replace(/\.$/, '');
  if (DOUBT.test(text)) return [];
  const N = `(?:${names.map(escape).join('|')})`, own = new RegExp(`(?<![\\w-])${N}(?![\\w-])`, 'i');
  const reads = (rules: readonly Rule[], who = ''): ThemeKey[] => rules.flatMap(([key, rule]) => {
    const m = new RegExp(`^${rule.replace(/\bW\b/, who).replace(/\bN\b/, N)}(?![\\w-])`, 'i').exec(text);
    if (!m || (who && !rates(m[1]!, own))) return [];
    // An upgrade or a rating can come with a new target, in a second part that says nothing else.
    const tail = text.slice(m[0].length), rest = tail.replace(new RegExp(`,? (?:and )?(?:${UP}|${DOWN}|announces) (?:its |the )?${TARGET} (?:to|from|of) \\$?[\\d.,]+$`, 'i'), '');
    // "Charged in a safety probe" names one thing twice.
    const others = key === 'probe_or_lawsuit' ? rest.replace(/\b(?:probe|investigation|case|lawsuit)\b/i, '') : rest;
    if (turnedRound(text, key) || (/guidance/.test(key) && /^ for\b/i.test(rest) && !FOR_A_TIME.test(rest))) return [];
    return TAIL.test(rest) && !ACTS.test(others) && !/[;:]/.test(rest) ? [key] : [];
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
