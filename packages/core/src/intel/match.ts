// Which names of the pool a story is about (docs/36-intelligence.md section 3). The headline is read here and not kept.
import { addPhrase, findAll, lineOf, plain, withoutOutlet, type Found, type Line, type Phrases } from './text.ts';

export interface Entity {
  symbol: string; /** 'stock' or 'coin'. */ kind: string; name: string; industry: string; ambiguous: boolean; strict: boolean; street: boolean; voice: boolean; platform: boolean;
  legal: string[]; names: string[]; unclear: string[]; former: string[]; tickers: string[]; products: string[]; subsidiaries: string[]; people: string[];
  competitors: string[]; suppliers: string[]; customers: string[]; beside: string[]; never: string[];
}
export interface Entities { beside: { stock: string[]; coin: string[] }; names: Entity[] }
export interface StoryRow { title: string; url: string; site: string; organisations: string[]; themes: string[] }
export interface Match { symbol: string; confidence: number; state: 'counts' | 'aside'; why: string }

type Kind = 'ticker' | 'legal' | 'name' | 'former' | 'product' | 'subsidiary' | 'person' | 'unclear';
interface Form { entity: number; kind: Kind }
interface Known { entity: Entity; beside: Phrases<null>; never: Phrases<null>; legal: Set<string> }
interface Ready { forms: Phrases<Form>; known: Known[]; shared: { stock: Phrases<null>; coin: Phrases<null> }; bySymbol: Map<string, number> }

const BASE: Record<Kind, number> = { ticker: 97, legal: 95, name: 90, former: 84, product: 85, subsidiary: 85, person: 82, unclear: 40 };
const SAYS: Record<Exclude<Kind, 'unclear'>, string> = { ticker: 'its ticker is in the title', legal: 'its full name is in the title', name: 'its name is in the title', former: 'its former name is in the title', product: 'its product', subsidiary: 'a part of it', person: 'a person in charge' };

const phrases = (list: readonly string[]): Phrases<null> => { const p: Phrases<null> = new Map(); for (const t of list) addPhrase(p, t, null); return p; };
const orgKey = (s: string): string => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const cache = new WeakMap<Entities, Ready>();
function ready(entities: Entities): Ready {
  const had = cache.get(entities);
  if (had !== undefined) return had;
  const forms: Phrases<Form> = new Map();
  const bySymbol = new Map<string, number>();
  const known = entities.names.map((entity, i) => {
    for (const t of entity.tickers) bySymbol.set(t, i);
    const kinds: [Kind, string[]][] = [['legal', entity.legal], ['name', entity.names], ['former', entity.former], ['product', entity.products], ['subsidiary', entity.subsidiaries], ['person', entity.people], ['unclear', entity.unclear]];
    const taken = new Set<string>();
    for (const [kind, list] of kinds) for (const text of list) {
      if (taken.has(text)) continue;
      taken.add(text);
      addPhrase(forms, text, { entity: i, kind }, kind === 'unclear' || text.includes(' ') || /^[A-Z&.]{2,6}$/.test(text) ? 'all' : 'first');
    }
    return { entity, beside: phrases(entity.beside), never: phrases(entity.never), legal: new Set([...entity.legal, ...entity.names].map(orgKey)) };
  });
  const made = { forms, known, shared: { stock: phrases(entities.beside.stock), coin: phrases(entities.beside.coin) }, bySymbol };
  cache.set(entities, made);
  return made;
}

/** "(NASDAQ: AAPL)", "NYSE:T", "$NVDA". A bare ticker says too little: NOW, COST and ALL are words. */
const TICKERS = /(?:\b(?:NASDAQ|Nasdaq|NasdaqG[SM]|NYSE|NYSEARCA|TSX|LON|ASX)\s?:\s?([A-Z]{1,5}(?:[.-][A-Z])?)\b)|(?:\$([A-Z]{2,5}(?:\.[A-Z])?)\b(?![\d,.]))/g;

// What stands right before or after a name and makes it a mere mention: "the next Nvidia", "Nvidia-backed", "former Google engineer", "outside McDonald's".
const BEFORE = /(?:\b(?:former(?: [\w&]+ and)?|as an?|ex|formerly|unlike|isn't|not|it's not|than(?: \w+ (?:and|or))?|beyond|past|besides|forget|the next|via|outside|outside of|near|nearby|behind|inside|at an?|in an?|at the|sold at|found at|bought at|sold by|backed by|copy of|instead of|alternatives? to|ditch|ditched|ditching|leaves|left|wannabe|presented by|sponsored by|courtesy of|answer to|(?:it|is|this|be|become) the new|led by|(?:outperforms|surpasses)(?: \w+){0,3} giant|(?:appoints|hires|poaches|taps)(?: ex)?|rivals?|competitor|challenger|challenge|challenges|my|his|her|your|old)[ -](?:the |a |an |its |local |old |new |favou?rite )?)$/i;
const AFTER = /^["”]?-esq|^(?:'s?)? ?-?(?:craze|wave|era|optimi[sz]ation|backed|owned|linked|style|like|based|funded|branded|sponsored|themed|supplier|suppliers|supply chain partner|rival|rivals|competitor|competitors|challenger|killer|alternative|alternatives|alum|alums|alumni|alumnus|heir|heiress|heirs|founder|co[- ]founder|cofounder|co-founders|founders|(?:\w+ )?veteran|vet|play\??$|parking lot|car park|billionaire|dupe|dupes|lookalike|lookalikes|clone|clones|star|stars|actor|actress|influencer|user group)\b/i;
/** A hall, a ground, a race or a prize that a company paid to put its name on. */
const VENUE = /^(?:'s)? (?:Stadium|Arena|Field|Park|Bowl|Open(?=$|[,:.]| (?:golf|tennis|champion|tournament|final|leaderboard|title|round|prize|20\d\d|in [A-Z]))|Classic|Cup|Championships?|Invitational|Heritage|Masters|Marathon|Theatre|Theater|Amphitheat(?:er|re)|Pavilion|Coliseum|Dome|Ballpark|Gardens?|Tower|Plaza|Hall|Foundation|Series(?! (?:[XS]\b|\d))|League|Trophy|Prize|Scholars?|Scholarships?|Speedway|500|400|300|200|Grand Prix|Auditorium|Concert|Rink|Fieldhouse|Racing|Chicago Marathon|Music Festival|Sugar Bowl|Center(?! (?:of|for))|Centre(?! (?:of|for)))\b/;
/** Words that only look like a crime or an accident. */
const HARMLESS = /\b(?:kill switch(?:es)?|fire (?:tv|stick|tablet|sale|hd)|under fire|cyber[ -]?attacks?|(?:grand|identity|data|credential|chip|ip) theft(?: auto)?|kills? off|shot (?:in the arm|on)|heart attack|(?:dies|died|dead|death|passes away) at (?:age )?\d+|death (?:cross|stranding)|crash test\w*|market crash|stock crash|driver (?:assist\w*|app|update)|hacker attack)\b/gi;
const LOCAL = /\b(?:shootings?|shot|shots fired|stab(?:bed|bing|s)?|murder(?:ed|s)?|killed|killing|dead|die[sd]?|death|robb(?:ed|er|ers|ery|eries)|rob|thefts?|thie(?:f|ves)|stolen|steal(?:s|ing)?|stole|shoplift\w*|arrest(?:ed|s)?|police|cops?|crime stoppers|sheriff|deput(?:y|ies)(?! (?:pm|prime|minister|ceo|director|chief|governor|mayor|head|general|president|editor|chair))|suspects?|charged|jailed|jail|sentenced|prison|guilty|pleads?|fire|blaze|crash(?:es|ed)?|collision|collides?|hit-and-run|injur(?:ed|es|ies|y)|hospitali[sz]ed|assault(?:ed|s)?|attack(?:ed|er)?|fight|brawl|gunman|gunfire|gunpoint|knifepoint|kidnap\w*|abduct\w*|burglar\w*|vandal\w*|(?:goes|went|reported|still) missing|missing (?:man|woman|teen\w*|girl|boy|person|child|children|hiker|\d+)|overdose|homicide|manslaughter|rape|raped|naked|drunk|DUI|scammed|scammers?|fraudsters?|evacuat\w*|bomb|hostage|smash-and-grab|carjack\w*|convicted|heist|looters?|body found|driver|passenger|trooper|(?:man|woman|teen|teenager|father|mother|dad|mom|couple|boy|girl)\b[^.]{0,40}\b(?:accused|allegedly)|bus|motorcyclist|pedestrian|pileup|rollover|derail\w*)\b/i;
const COMPANY = /\b(?:lawsuits?|sues?|sued|suing|class[- ]action|settle(?:s|d|ment)?|recalls?|recalled|recalling|probes?|NHTSA|autopilot|self-driving|FSD|defects?|regulators?|antitrust|shareholders?|investors?|shares|stocks?|CEO|chief executive|FTC|DOJ|Justice Department|federal judge|jury|ruling|appeals court|layoffs|lays off|outage|data breach|hack(?:ed|ers?|s)?|cyberattack|strike|union|safety regulators|NTSB|FAA|billion|cyber[ -]attack|rolls out|contract|executive|new (?:tool|feature)|removes|bans)\b/i;
/** Prices cut, coupons and gift lists: they sell a product and say nothing about the company. */
const OFFER = /\b\d{1,2}% off\b|[$£€]\s?\d[\d,.]*\s?(?:off|discount)\b|\bfor (?:just|only|under) [$£€]|\b(?:coupons?|promo codes?|discount codes?|gift guide|gift ideas|stocking stuffers?|(?:best|top|early|today's|last-minute|live) [\w' ]{0,40}deals?|deals? (?:live|of the day|under|this week|today|still live)|(?:black friday|cyber monday|prime day|boxing day|holiday|christmas|after-christmas|clearance|new year's?) (?:[\w'-]+ ){0,3}(?:deals?|sales?|savings|discounts?)|lowest price|all-time low price|record[- ]low price|price drops? to|drops to [$£]|now [$£]\d+|save (?:up to )?[$£]\d+|slash(?:es|ed)? (?:the )?price|on sale (?:for|at|now|right now)|bundle deal|(?:national|world) [\w' ]+ day\b.*\b(?:deals?|free|freebies)|free shipping|gets? (?:a )?(?:huge |massive |big |rs[. ]?[\d,]+ )?(?:discount|price cut)|discounted|half[- ]price|cheapest price|great deal|as low as [$£€]|in stock at|where to buy)\b/i;
const ADVERT = /\b(?:for sale|to let$|(?<!an? )buy (?:now|online)(?!,? pay|\s*\?)|price in (?:nigeria|ghana|kenya|india|pakistan|bangladesh)|swap|unlocked|call or whatsapp|\[ref|brand new|uk used|contact us|customer (?:care|service) number|toll[- ]free|helpline|phone number|journal jobs|vacanc(?:y|ies)|now hiring|walk-in interview|job description|\(remote\b|form 8(?:\.\d|-k)|dealing disclosure|total voting rights|coupon code|redeem codes?|max codes|auction\b.*\blots?\b)/i;
/** Shop talk of the company itself: "records a rise in Black Friday sales" is no offer. */
const TRADE = /\b(?:stocks?|shares|investors?|per ?cent|revenue|retailers|spending|record[- ](?:breaking|high)|sales (?:rise|rose|fall|fell|jump|up|down|hit|top|grow|grew)|records|earnings|analysts?)\b/i;
/** A bank's or a rating house's word on markets and on others: news about them, not about the house. */
const SPEAKS = /\b(?:sees|seen|forecasts?|predicts?|prediction|expects?|expected|upgrades?|upgraded|downgrades?|downgraded|initiates?|reiterates?|resets?|affirms|overweight|underweight|outperform|(?:buy|sell|issuer|credit|equity) ratings?|ratings?|price targets?|target price|\$[\d,.]+ target|cuts target|top picks?|strategists?|economists?|analysts?|outlook|credit opinion|PMI|rate (?:hikes?|cuts?)|Fed|RBI|S&P 500|GDP|inflation|stocks to|top 20\d\d|says (?!it|its|he|she|they)|says$|experts|survey|: 20\d\d|softened on|stock picks?|attractive stocks|top [\w ]{0,12}trades?|charts on|dates to gauge|economy|households|retirees|labou?r market|jobs data)\b/i;
/** Said by a house: "..., BofA says", "...: BMO", "according to Capital One data"; or its verdict right behind its name: "Goldman expects carmakers' profits to rise". */
const SAID_BY = /(?::|, says?|\baccording to|\bper) $/i, SAID_END = /^(?:'s)?(?:(?: \w+){0,3} (?:chiefs?|CEO|analysts?|economists?|strategists?|data|research|report|survey|study))?(?: \([^)]*\))?$/i, SAYS_END = /^(?:'s)?(?: \w+){0,2} (?:says|said|warns|finds|reports)(?: \([^)]*\))?$/i;
const VERDICT = /^(?:'s)?(?: (?:analysts?|economists?|strategists?|traders?|AM|Research|Securities|Global Research|Asset Management))? (?:is seeing|sees|expects|predicts|forecasts|projects|maps|recommends|likes|favou?rs|prefers|upgrades|downgrades|initiates|reiterates|maintains|has softened|turns (?:bullish|bearish|cautious|positive|negative)|(?:sets|raises|cuts|lifts|lowers|trims|hikes|boosts) .{0,40}\b(?:target|rating|forecasts? for|estimates? for))\b(?!.*\b(?:its|net interest income|trading revenue|banking fees)\b)/i;
const OWN_NEWS = /\b(?:dividend|profits?|earnings|net (?:interest )?income|results|CEO|chief executive|chairman|layoffs|lays off|job cuts|jobs|staff|bankers?|office|hires?|appoints?|names new|acqui\w+|merger|takeover|fined?|penalty|censure|charges|lawsuit|sue[sd]?|settle\w*|buyback|customers?|clients|branch(?:es)?|outage|its own|launch(?:es|ed)?|stake|shares (?:fall|rise|drop|jump|slip|gain|hit|slide|surge|climb|tumble)|better buy|vs\.)\b/i;
/** Where something can be seen or played is no news of whose place it is. */
const SHOWN_ON = /\b(?:on|for|to|via|(?<!\b(?:collaborates|partners|teams up|partnership|deal|pact) )with|across|reaching|hits|hit|leaving) (?:the )?$/i;
const GUIDE = /\b(?:how to watch|where to (?:watch|stream)|what to (?:watch|stream)|what's new (?:on|to)|new (?:on|movies|shows)|streaming guide|must-watch|(?:best|top) (?:movies|shows|series|films|games))\b/i;
/** A show, a game or a song of someone else's. */
const SHOW = /\b(?:documentar(?:y|ies)|docuseries|seasons? \d+|new season|final season|episodes?|movies?|films?|series|sitcom|thriller|rom-?com|drama|trailers?|teaser|premieres?|finale|cast|starring|reboot|sequel|soundtrack|songs?|singles?|albums?|playlists?|podcasts?|concerts?|specials?|encore|rpg|jrpg|shooter|remaster(?:ed)?|remake|dlc|gameplay|gta|co-op|early access|open[- ]world|roguelike|games?|playthrough|walkthrough|patch notes|update \d|entertainment|reunion|renewed|cancell?ed|host|hosts|anchor|streaming (?:date|now|on)|search(?:es|ed)?|trending)\b/i;
/** A person's own tale of a thing bought, driven or stayed in. */
const PERSONAL = /^(?:"?(?:I|I'm|I've|My|We|We've|Our|He|She)\b|(?:After|When) (?:\w+ )?(?:my|his|her|their)\b|(?:Man|Woman|Couple|Family|Mom|Dad|Teen|Cat|Dog|Student|Graduate|Tourist|Shopper|Guest)\b)/i;
/** Pages that are no story, and a match somebody else won. */
const NO_STORY = /^(?:GitHub - \S+\/|(?:Tags?|Category|Topic|Archives?|Author): )|\b(?:beats?|defeat(?:s|ed)?|edged?)\b.{0,60}\b\d{1,3}\s?[-–½']\s?\d{1,3}\b(?! (?:per|%))/i;
/** The home life of somebody in charge, and a car of long ago. */
const FAMILY = /\b(?:kids?|child|children|baby|wife|husband|girlfriend|boyfriend|daughter|son|wedding|birthday|mansion|yacht|net worth|dating)\b/i, OLD_CAR = /\b(?:rare|classic|vintage|restomod|restored|barn find|19[3-9]\d)\b/i;
/** Round-ups touch many names and are about none of them. */
const ROUNDUP = /\b(?:biggest moves|movers|stocks? to watch|hot stocks|(?:midday|we) need to know|roth ira|analyst calls|upgrades and downgrades|what's up with|deals? round-?up|M&A (?:news|deals)|week trending|market wrap|the buzz|top gainers|gainers and losers|13F|weekly recap|week in review|catalyst watch|morning brief\w*|news roundup)\b/i;
/** "Alice shares her story" is no share of a company. */
const TELLS = /^shares? (?:(?:a|an|the|her|his|their|its|my|our|new|first|how|why|what|when|where|top|key|more|some|heart\w*|emotional|sweet|rare|photos?|videos?|story|stories|details|tips|advice|update|message|insights?|memories|goodbye|plans?|thoughts|vision|images?|footage|lessons|experiences?|secrets?|recipes?|look|glimpse|tribute|concerns?|views?|ideas?)\b)/i;

export function matchRow(row: StoryRow, entities: Entities): Match[] {
  const r = ready(entities);
  const line = lineOf(withoutOutlet(plain(row.title), row.site));
  let found = findAll(line, r.forms);
  const tickers = line.text.includes(':') || line.text.includes('$') ? [...line.text.matchAll(TICKERS)].flatMap(m => r.bySymbol.get((m[1] ?? m[2])!.replace('-', '.')) ?? []) : [];
  if (found.length === 0 && tickers.length === 0) return [];
  found = found.filter(f => !found.some(o => o.at <= f.at && o.end >= f.end && o.end - o.at > f.end - f.at));
  const about = new Map<number, Weight & { at: number }>();
  for (const f of found) {
    const got = weigh(f, line, row, r);
    const best = about.get(f.phrase.of.entity);
    if (got !== null && (best === undefined || got.score > best.score)) about.set(f.phrase.of.entity, { ...got, at: f.at });
  }
  for (const t of tickers) about.set(t, { score: BASE.ticker, why: SAYS.ticker, at: 0 });
  // Four names or more make a list, and so do two "and others": it is about the first at most.
  const several = about.size >= 4 || about.size >= 2 && /\b(?:and|&) (?:others?|more)\b/i.test(line.text) ? Math.min(...[...about.values()].map(a => a.at)) : null;
  const all: Weight = NO_STORY.test(line.text) ? { score: 60, why: 'no story about a company' } : ADVERT.test(line.text) ? { score: 60, why: 'an advert' } : OFFER.test(line.text) && !TRADE.test(line.text) ? { score: 65, why: 'a shopping offer' } : ROUNDUP.test(line.text) ? { score: 70, why: 'one of a list of names' } : { score: 100, why: '' };
  return [...about].flatMap(([i, a]) => {
    let { score, why } = a;
    if (all.score < score) ({ score, why } = all);
    if (several !== null && (a.at !== several || several > 0) && score > 70) { score = 70; why = 'one of a list of names'; }
    return score < 50 ? [] : [{ symbol: r.known[i]!.entity.symbol, confidence: score, state: score >= 80 ? 'counts' as const : 'aside' as const, why }];
  });
}

interface Weight { score: number; why: string }
function weigh(f: Found<Form>, line: Line, row: StoryRow, r: Ready): Weight | null {
  const { kind, entity } = f.phrase.of;
  const k = r.known[entity]!;
  if (kind !== 'legal' && findAll(line, k.never).length > 0) return null;
  const after = line.text.slice(f.end);
  const before = line.text.slice(0, f.at);
  if (VENUE.test(after) || /[\d.,$£€]$/.test(before) && /^\d/.test(f.phrase.text)) return null;
  if (/^[A-Z]{3}$/.test(f.phrase.text) && (/\d\s?(?:million|billion|thousand|mln|bln|[kmb])?\s?$/i.test(before) || /^\s?\d[\d,.]*[- ]?(?:million|billion|thousand|mln|bln|[kmb]\b)/i.test(after))) return null; // a currency: "AMD 5 million"
  let got: Weight;
  if (kind !== 'unclear' && kind !== 'person') got = { score: BASE[kind], why: kind === 'product' || kind === 'subsidiary' ? `${SAYS[kind]}: ${f.phrase.text}` : SAYS[kind] };
  else {
    const outside = (b: Found<null>): boolean => (b.end <= f.at || b.at >= f.end) && !(b.phrase.low.startsWith('share') && TELLS.test(line.text.slice(b.at)));
    const own = findAll(line, k.beside).find(outside);
    const shared = own ?? (k.entity.strict ? undefined : findAll(line, k.entity.kind === 'coin' ? r.shared.coin : r.shared.stock).find(outside));
    if (shared !== undefined) got = { score: own === undefined ? 82 : 86, why: `${kind === 'person' ? SAYS.person : 'its name'} beside "${shared.phrase.text}"` };
    else if (kind === 'person') return { score: 65, why: SAYS.person };
    else return row.organisations.some(o => k.legal.has(orgKey(o))) ? { score: 60, why: 'its name could also be a word' } : null;
  }
  if (BEFORE.test(before) || AFTER.test(after)) return { score: 70, why: 'only mentioned' };
  if (k.entity.platform && (GUIDE.test(line.text) || (kind === 'product' || kind === 'subsidiary' ? SHOWN_ON.test(before) || (f.at > 0 || after.startsWith("'s")) && SHOW.test(line.text) && !COMPANY.test(line.text) : /\b(?:on|to|leave|leaves|hits|via) $/i.test(before) && SHOW.test(line.text)))) return { score: 70, why: 'only where it is shown' };
  if (k.entity.street && LOCAL.test(line.text.replace(HARMLESS, ' ')) && !COMPANY.test(line.text)) return { score: 65, why: 'a local incident' };
  if ((k.entity.street || k.entity.platform || kind === 'product') && PERSONAL.test(line.text) && !COMPANY.test(line.text) && !/\bbuying\b/i.test(line.text)) return { score: 65, why: 'a personal story' };
  if (k.entity.platform && /\($/.test(before) && after.startsWith(')')) return { score: 70, why: 'only where it is shown' };
  if (kind === 'person' && FAMILY.test(line.text)) return { score: 65, why: 'a personal story' };
  if (k.entity.industry === 'Automotive' && kind !== 'ticker' && OLD_CAR.test(line.text) && !COMPANY.test(line.text)) return { score: 65, why: 'a car of long ago' };
  if (k.entity.voice && /\b(?:at|in|the) $/i.test(before) && /\bconference\b/i.test(after)) return { score: 70, why: 'only mentioned' };
  if (kind === 'product' && /\b(?:recipes?|mousse|trifle|cocktails?)\b/i.test(line.text)) return { score: 65, why: 'a recipe' };
  if (SAID_BY.test(before) && SAID_END.test(after) && (k.entity.voice || /(?:to|per) $/i.test(before)) || k.entity.voice && (SAYS_END.test(after) || VERDICT.test(after) || SPEAKS.test(line.text) && !OWN_NEWS.test(line.text))) return { score: 70, why: 'it speaks of others' };
  return got;
}
