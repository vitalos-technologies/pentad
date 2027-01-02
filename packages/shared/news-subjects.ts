// Which part of the news page a headline belongs in (APP-305, ADR-040): by the words of the headline and the section that its own address names, and never by a model.
// What belongs in none, such as a film or a recipe, isn't on the front page; an outlet's own list has it all the same.
/** In the order of the page. */
export const SUBJECTS = ['markets', 'economy', 'companies', 'tech', 'crypto'] as const;
export type Subject = (typeof SUBJECTS)[number];

/** `plain`: one such word is enough. `hint`: it takes two, or one in a section for business. A subject further up wins when two have as much. */
const WORDS: Record<Subject, { plain: RegExp; hint?: RegExp }> = {
  crypto: { plain: /\b(?:bitcoins?|btc|ethereum|(?<!\b(?:the|diethyl) )ether|crypto(?!graph)\w*|stablecoins?|blockchains?|solana|dogecoin|xrp|alt ?coins?|meme ?coins?|defi|nfts?|tokeni[sz](?:ed|ation|ing|es?)|digital (?:assets?|currenc(?:y|ies)))\b/gi },
  economy: {
    plain: /\b(?:central banks?(?:ers?)?|federal reserve|the fed|fed(?='s?\b| (?:officials?|chair\w*|rates?|minutes|cuts?|holds?|raises?|signals?|keeps?|leaves?|policy|governor|president|meeting|sees|pick|nominee))|fomc|ecb|bank of (?:england|japan|canada|korea|china|mexico)|(?:in|de|stag)flation|(?:interest|mortgage|policy|lending|exchange) rates?|(?:holds?|cuts?|raises?|leaves?|keeps?) (?:\w+ ){0,2}rates?|rate (?:cuts?|hikes?|rises?|decisions?|setters?)|gdp|recession|jobless\w*|unemployment|jobs? (?:report|data|growth|market|figures|openings)|payrolls?|labou?r market|(?:minimum|real|average) wages?|wage growth|consumer (?:prices?|spending|confidence|sentiment)|cost[- ]of[- ]living|living standards|tariffs?|trade (?:wars?|deals?|talks|deficits?|surplus|balance|tensions|pacts?)|budget deficit|austerity|national debt|government (?:debt|borrowing|shutdown)|sovereign debt|debt ceiling|econom(?:y|ies|ists?)|economic(?:ally)?|housing market|(?:house|home) prices?|(?:home|retail) sales|factory (?:output|activity|orders)|industrial (?:output|production)|pmi|imf|world bank|oecd|wto|opec\+?|treasury secretary|finance minister|chancellor)\b/gi,
    hint: /\b(?:tax(?:es)?|hmrc|irs|business confidence|wages?|salar(?:y|ies)|exports?|imports?|sanctions?|budgets?|spending|borrowing|debts?|pensions?|benefits|household\w*|mortgages?|landlords?|manufacturing|supply chains?|growth|prices?|bills|trade|workers?|jobs|white house|parliament|congress|minister|government|shortages?)\b/gi,
  },
  markets: {
    plain: /\b(?:wall street|stock ?markets?|stocks(?! (?:up|of)\b)|stock trading|equities|(?:green |government |corporate |municipal )?bonds|bond (?:yields?|markets?|sales?)|gilts?|treasur(?:y yields?|ies)|yields|nasdaq|s&p|dow(?= (?:jones|futures|falls?|fell|rises?|rose|jumps?|slips?|slides?|drops?|gains?|climbs?|sinks?|soars?|surges?|tumbles?|plunges?|rall(?:y|ies)|hits?|nears?|eases?|edges?|steadies|retreats?|rebounds?|closes?|ends?)\b)|the dow|ftse|dax|hang seng|kospi|sensex|topix|stock (?:index(?:es)?|futures)|etfs?|hedge funds?|index funds?|sell-?offs?|(?:bull|bear) markets?|market (?:rally|rout|volatility|slump)|ipos?|(?:oil|gas|gold|silver|copper|wheat|coffee|cocoa|commodity|energy) (?:prices?|futures|rally)|brent|crude|commodit(?:y|ies)|(?:asian|european|us|uk|japan\w*|chinese|indian|global|world|tech|bank) (?:shares|stocks)|shares (?:close|open|end)(?:s|ed)? (?:higher|lower|up|down|flat|mixed)|(?:the|us|strong|weak\w*) dollar|(?:dollar|pound|euro|oil|gold|silver|copper)(?= (?:falls?|fell|rises?|rose|jumps?|slips?|slides?|drops?|gains?|climbs?|sinks?|soars?|surges?|tumbles?|plunges?|rall(?:y|ies)|hits?|nears?|eases?|edges?|steadies|retreats?|rebounds?)\b)|yen|sterling|yuan|renminbi|currenc(?:y|ies))\b/gi,
    hint: /\b(?:investors?|traders?|trading|markets?|shares|rall(?:y|ies|ied)|futures|funds?|dividends?|oil|gold|silver|dollar|euro|pound|portfolios?|valuations?|bets?|analysts?|listing)\b/gi,
  },
  tech: {
    plain: /\b(?:ai(?! wei)|a\.i\.|artificial intelligence|chat ?bots?|chatgpt|openai|anthropic|large language models?|chip ?makers?|semiconductors?|(?:ai|memory|computer) chips?|chip (?:plants?|factor(?:y|ies)|design\w*|stocks?|giants?|exports?|industry)|data[- ]?cent(?:er|re)s?|cloud computing|cyber ?(?:attacks?|security|crime)|hackers?|ransomware|data breach\w*|smartphones?|app stores?|robots?|robotics|robotaxis?|self-driving|driverless|humanoids?|quantum comput\w+|big tech|tech (?:giants?|companies|firms?|stocks?|sector|industry|workers?|billionaires?)|software)\b/gi,
    hint: /\b(?:tech(?:nology)?|chips?|apps?|cloud|devices?|satellites?|start-?ups?|batter(?:y|ies)|algorithms?|online|digital|internet|broadband|social media|platforms?|servers?|computing|hacked)\b/gi,
  },
  companies: {
    plain: /\b(?:ceos?|chief executives?|cfo|mergers?|merge|takeovers?|acquir(?:es?|ed|ing)|acquisitions?|buyouts?|(?:net|gross|annual|quarterly|pre-?tax|record|operating) (?:profits?|loss(?:es)?|income|sales)|profits?|earnings|revenues?|guidance|(?:first|second|third|fourth)[- ]quarter|q[1-4]|lay-?offs?|job cuts|cuts? [\d,]+ jobs|bankrupt\w*|insolven\w*|antitrust|competition watchdog|private equity|venture capital|share (?:price|sale|buyback)s?|shareholders?|stakes? in|carmakers?|automakers?|drug ?makers?|plane ?makers?|retailers?|supermarkets?|grocers?|airlines?|lenders?|insurers?|(?:\w+)?manufacturers?|dealmaking|[£$€]\d[\d,.]* ?(?:bn|billion|m|million|trillion|tn) (?:\w+ ){0,2}(?:deal|bid|takeover|order|contract|merger|offer|sale|investment))\b/gi,
    hint: /\b(?:compan(?:y|ies)|firms?|fined|business(?:es)?|chair(?:man|woman)|boss(?:es)?|board|deals?|bids?|sales|results|loss(?:es)?|plants?|factor(?:y|ies)|lawsuits?|sues?|sued|regulators?|recalls?|banks?|banking|makers?|builders?|suppliers?|orders?|contracts?|brands?|stores?|shops?|restaurants?|hotels?|unions?|strikes?|staff|employers?|industr(?:y|ies)|industrial|warehouses?|freight|shipping|ports?|dockworkers|shipyards?|rail\w*|energy|electric|utilit(?:y|ies)|rents?|invest(?:s|ed|ment|ments)?|founders?|billion|million|billionaires?|customers?|shoppers|consumers|franchis\w+|patents?|licen[cs]\w+|launch(?:es)?|buys?|sells?|to buy|expands?|closes?|closures?|aviation|mining|steel|pharma\w*|shares)\b|[£$€]\d[\d,.]* ?(?:bn|billion|m|million|tn|trillion)\b/gi,
  },
};
const ORDER: readonly Subject[] = ['crypto', 'economy', 'markets', 'tech', 'companies'];
/** What a section in an address says: "/business/economy/", "/technology/". */
const PLACES: readonly (readonly [RegExp, Subject])[] = [[/^(?:crypto\w*|digital-assets)$/, 'crypto'], [/^(?:economy|economics|economic-policy)$/, 'economy'], [/^(?:markets?|investing|dealbook|stocks|commodities|currencies|bonds)$/, 'markets'], [/^(?:tech|technology|ai|artificial-intelligence)$/, 'tech']];
const BUSINESS = /^(?:business|companies|business-\w+|finance|money)$/;
/** Sections of an outlet that are about something else, and words that are, unless the headline speaks of the business in it. */
const ELSEWHERE = /^(?:movies?|film|tv|television|media-and-tv|music|books?|arts?|artanddesign|theater|stage|culture|style|fashion|styles?|t-magazine|food|dining|cooking|recipes?|well|wellness|health-and-wellness|lifeandstyle|lifestyle|life-arts|life|travel|sports?|football|games|crosswords|obituaries|weddings|magazine|opinion|commentisfree|parenting|education|success|weather|science)$/;
const LEISURE = /\b(?:films?|movies?|box office|biopic|sequels?|sitcom|tv (?:show|series)|season finale|actors?|actress|singer|album|concerts?|celebrit\w+|royal family|prince(?:ss)?|duchess|fashion week|runway|couture|(?:fashion|interior) designers?|recipes?|diets?|dieting|weight[- ]loss|workouts?|skincare|wrinkles?|horoscopes?|wedding|marriage|dating|divorce|parenting|toddlers?|teenagers?|sleep|happiness|mindful\w*|meditation|hobb(?:y|ies)|novel|memoir|museum|paintings?|sculptures?|poets?|quarterback|touchdown|playoffs?|world cup|olympics?|goalkeeper|league|championship|murder\w*|stabb\w+|missing (?:man|woman|girl|boy)|dog|dogs|cats?|puppy|quiz|crossword|obituary|dies at|professors?|campus|classrooms?|kindergarten)\b/i;
const MONEY = /\b(?:profits?|earnings|revenues?|shares|shareholders?|takeover|merger|acqui\w+|bankrupt\w*|lay-?offs?|tariffs?|ipo|regulators?|antitrust|[£$€]\d[\d,.]* ?(?:bn|billion|tn|trillion))\b/i;

const sections = (address: string | null): string[] => (address !== null && URL.canParse(address) ? new URL(address).pathname.toLowerCase().split('/').slice(1, -1) : []);
const count = (text: string, words: RegExp | undefined): number => (words ? new Set(Array.from(text.matchAll(words), m => m[0].toLowerCase())).size : 0);
/** A word inside a plain one is no hint of its own, and hints alone never weigh as much as a plain word. */
const pointsOf = (text: string, { plain, hint }: { plain: RegExp; hint?: RegExp }): number => 4 * count(text, plain) + Math.min(3, 2 * count(text.replace(plain, ' | '), hint));

/** `url`: the story's. `site`: the page of the outlet whose feed it stood in, which may be a section for business. `stock`, `coin`: it names one that Pentad follows, or its outlet writes of coins alone. Null: none of these. */
export function subjectOf({ headline, url, site = null, stock = false, coin = false }: { headline: string; url: string | null; site?: string | null; stock?: boolean; coin?: boolean }): Subject | null {
  if (coin) return 'crypto';
  const own = sections(url), feed = sections(site && `${site.replace(/\/$/, '')}/`);
  if (!stock && (own.some(s => ELSEWHERE.test(s)) || (LEISURE.test(headline) && !MONEY.test(headline)))) return null;
  const points = new Map(ORDER.map(s => [s, pointsOf(headline, WORDS[s])]));
  const add = (s: Subject, n: number): void => { points.set(s, points.get(s)! + n); };
  for (const [place, s] of PLACES) { if (own.some(p => place.test(p))) add(s, 3); else if (feed.some(p => place.test(p))) add(s, 1); }
  // In a section for business one hint is enough, and of two subjects with as much it is the companies'.
  const business = [...own, ...feed].some(p => BUSINESS.test(p));
  if (business) add('companies', 1);
  if (stock) add('companies', 3);
  const best = ORDER.reduce((a, b) => (points.get(b)! > points.get(a)! ? b : a));
  return points.get(best)! >= (business ? 2 : 3) ? best : null;
}
