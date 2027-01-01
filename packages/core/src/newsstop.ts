// The news brake: no new buy of a name for some days after a headline about it speaks of something grave (ADR-023, "The news brake").
// Plain code and a closed list of words; no model reads a headline for it. It can only keep a buy from being made: nothing here buys or
// sells, and a name without a headline has no reason to wait. A name whose own news did not all come this evening is another matter: then it
// is not bought (services/worker/src/pipeline/newsbrake.ts). A wrong stop costs one missed buy, so where a headline is open to both, it stops.
import { londonDate } from './days.ts';
import { ukDay } from './format.ts';
import { utcMillis } from './indicators.ts';

export type NewsTopic = 'bankruptcy' | 'accounts' | 'fraud' | 'delisting' | 'halt' | 'recall' | 'probe';
export interface NewsStopRules { /** London days for which a headline stands, the day it was published being the first. */ days: Readonly<Record<NewsTopic, number>> }
export interface Headline { text: string; publishedAt: string }

/** What the Owner reads after "speaks of". The code knows the word in the headline and not what happened. */
const WORDS: Readonly<Record<NewsTopic, string>> = {
  bankruptcy: 'a bankruptcy', accounts: 'doubts about its accounts', fraud: 'fraud', delisting: 'a delisting', halt: 'a halt in trading', recall: 'a recall', probe: 'an investigation or charges',
};
export const NEWS_TOPICS = Object.keys(WORDS) as NewsTopic[];

const HOLDERS = '(?:class action|shareholders?|investors?|stockholders?)';
/** Law firms looking for clients. They send hundreds a day, about nearly everybody, and tell nothing that happened. */
const LAWYERS = new RegExp([
  `\\b${HOLDERS} (?:\\S+ )?(?:alert|notice|update|deadline|reminder)\\b`, `\\b${HOLDERS}\\b.{0,60}\\b(?:reminds?|reminder|deadline|encourage[sd]?|contact|opportunity|inquire|with (?:\\w+ )?losses|who (?:lost|suffered))\\b`,
  `\\b(?:alert|reminds?|reminder|deadline|encourages?)\\b.{0,60}\\b${HOLDERS}\\b`, `\\bon behalf of (?:\\S+ ){0,2}${HOLDERS}\\b`,
  '\\b(?:law (?:offices?|firm|group)|llp|p\\.c\\.)(?![\\p{L}\\p{N}]).{0,60}\\b(?:investigat\\w+|reminds?|announces?|encourages?|files?|probes?|explains|outlines)\\b', '\\bsued for securities fraud\\b(?!.{0,20} by (?:the )?(?:sec|doj|justice department|prosecutors?|regulators?|attorney general)\\b)',
].join('|'), 'iu');
/** An office that did something, told under a law firm's kind of heading, and no firm beside it. */
const OFFICIAL = /\b(?:sec|doj|ftc|justice department|prosecutors?|regulators?|attorney general) (?:charges|charged|sues|sued|indicts|indicted|accuses|accused) (?!against|over|and|that)/i, FIRM = /\b(?:llp|p\.c\.|law|class action|losses|deadline|reminds?|encourages?|on behalf of)(?![\p{L}\p{N}])/iu;

/** Up to so many words, none of which begins another part of the sentence: "drops after a probe" is not "drops the probe". */
const words = (n: number): string => `(?:(?!(?:after|amid|as|at|because|before|by|despite|down|due|following|for|from|higher|in|lower|on|over|since|to|under|up|when|while|with)\\b)(?:[^\\s\\d,;:]+|\\d+-\\w+) ){0,${n}}`;
const MATTER = '(?:probe|investigation|inquiry|case|lawsuit|suit|charges|claims|complaint|verdict|conviction|halt|suspension|recall)';
/** The matter itself is over, or went the company's way. It is asked of each part of a headline by itself. */
const OVER = new RegExp([
  '\\b(?:emerg(?:es?|ed|ing)|exits?|exited) (?:\\w+ ){0,2}(?:chapter|bankruptcy|receivership|insolvency)\\b(?! court)', '\\bavoid(?:s|ed)? (?:\\w+ ){0,3}(?:chapter|bankruptcy|delisting|recall|charges|probe|trial)\\b',
  `\\b(?:ends?|ended|closes?|closed|drops?|dropped|lifts?|lifted|withdraws?|withdrew|dismiss(?:es|ed)|toss(?:es|ed)|throws? out|threw out|overturn(?:s|ed)) ${words(5)}${MATTER}\\b`,
  `\\b${MATTER} (?:(?:against|into|of|over|with) (?:[^\\s,;:]+ ){1,4})?(?:(?:is|was|are|were|has been|have been) )?(?:dismissed|thrown out|tossed|overturned|dropped|closed|ended|lifted)\\b`,
  '\\b(?:defeats?|defeated) (?:[^\\s,;:]+ ){0,5}(?:case|lawsuit|suit|claims|charges)\\b', '\\b(?:cleared|acquitted) (?:of|in)\\b', '\\bclears? (?:[^\\s,;:]+ ){1,4}(?:of|after)\\b', '\\b(?:found|ruled) not guilty\\b', '\\bwalks? (?:free )?from (?:[^\\s,;:]+ ){0,5}(?:case|charges?|probe|lawsuit)\\b',
].join('|'), 'i');
/** Somebody wants it over, or didn't get that: "loses bid to have the charges dropped". */
const NOT_OVER = /\b(?:los(?:es?|t|ing)|fail(?:s|ed)?|unable|refus(?:es?|ed)|reject(?:s|ed)?|den(?:y|ies|ied)|seeks?|sought|asks?|asked|wants?|tries|tried|urges?)\b.{0,60}\b(?:dismiss(?:ed)?|drop(?:ped)?|toss(?:ed)?|overturn(?:ed)?|throw out|thrown out|lift(?:ed)?|closed?|end(?:ed)?|cleared|avoid)\b|\b(?:overturn(?:s|ed)|revers(?:es|ed)|vacate[sd]) (?:[^\s,;:]+ ){0,2}(?:ruling|decision|dismissal|acquittal|order)\b/i;

/** What a company writes off is a charge too, and what it asks its customers for. */
const CHARGE = '(?<!\\b(?:restructuring|impairment|one-time|pre-?tax|after-tax|write-?down|write-?off|severance|goodwill|non-?cash|special|inventory|warranty|merger|related|service|delivery|interest|tax) )charge[sd]?(?! ahead)';
const ACTS = `(?:investigat(?:es?|ed|ing|ions?)|inquir(?:y|ies)|raid(?:s|ed)?|sue[sd]?|suing|lawsuit|indict(?:s|ed|ments?)?|${CHARGE})`;
const BODIES = '(?:sec|doj|justice department|prosecutors?|regulators?|ftc|fda|nhtsa|attorney general|watchdogs?|authorities|police|lawmakers?|senators?|senate|congress|european commission|grand jury|cartel office|competition (?:authority|commission)|antitrust (?:office|authority|agency))';
/** Short words that mean more than the official: nothing but a plain word of office may stand between them and what is done. */
const SHORT = '(?:u\\.?s\\.?|eu|ag|feds?|federal|china|chinese)';
const FRAUD = 'fraud(?:ulent)?', FRAUD_SAID = `(?:${CHARGE}|accus\\w+|alleg\\w+|sued|sues|suing|lawsuit|probe[sd]?|investigat(?:es?|ed|ing|ions?)|scheme|guilty|convict\\w+|indict\\w*|settle\\w*|scandal|claims?|case against|trial|faces|facing)`;
/** In this order: the first that fits names the headline. `not` is the same word where it means something else. */
const LIST: readonly { topic: NewsTopic; when: readonly RegExp[]; not?: RegExp }[] = [
  {
    topic: 'bankruptcy', when: [/\bchapter (?:7|11)\b|\bbankrupt(?:cy)?\b|\binsolven(?:t|cy)\b|\breceivership\b|\bcreditors?'? protection\b|\bprotection from (?:its )?creditors\b|\bgo(?:es|ing)? bust\b|\b(?:enters?|entered|(?:falls?|collapses?|collapsed|goes|placed|put) in(?:to)?|calls? in) administration\b(?! (?:software|market|costs?|tools?))|\bmiss(?:es|ed) (?:[^\s,;:]+ ){0,2}(?:interest|debt|bond|coupon) payments?\b|\b(?:be|been|being|is|was) wound up\b|\bwinding[- ]up (?:petition|order)\b|\bdefault(?:s|ed) on (?:[^\s,;:]+ ){0,3}(?:debts?|bonds?|loans?|notes|payments?|interest)\b/i],
    not: /\bbankrupt (?:\w+ )?(?:rivals?|competitors?|suppliers?|customers?|partners?|retailers?|chains?|peers?|tenants?)\b|\b(?:buys?|buying|acquires?|acquiring)\b.{0,60}\bbankrupt(?:cy)?\b/i,
  },
  { topic: 'accounts', when: [/\brestat(?:es?|ed|ing|ements?)\b.{0,40}\b(?:results|financ\w+|earnings|accounts|revenue)\b|\baccounting (?:probe|investigation|irregularit\w+|scandal|errors?|fraud|problems?|issues?)\b|\bauditors?\b.{0,40}\b(?:resign(?:s|ed)?|quits?)\b|\b(?:no longer|not) be relied\b|\bmaterial weakness(?:es)?\b|\bnon[- ]?reliance\b|\bcook(?:s|ed|ing)? (?:its|the) books\b|\b(?:over|mis)stat(?:e[sd]?|ing|ements?) (?:of )?(?:\w+ ){0,2}(?:revenues?|profits?|earnings|results|sales|income)\b|\bgoing[- ]concern\b|\bsubstantial doubt about\b|\b(?:delay(?:s|ed)|postpone[sd]) (?:\w+ ){0,2}(?:annual|quarterly) (?:report|filing|results)\b/i] },
  { topic: 'fraud', when: [new RegExp(`\\b${FRAUD}\\b.{0,60}\\b${FRAUD_SAID}\\b|\\b${FRAUD_SAID}\\b.{0,60}\\b${FRAUD}\\b`, 'i')], not: /\b(?:anti|counter)[- ]?fraud\b|\bfraud (?:detection|prevention|protections?|tools?|team|alerts?|solutions?)\b/i },
  { topic: 'delisting', when: [/\bdelist\w*|\bremov(?:es?|ed|ing|al)\b.{0,40}\bfrom (?:its )?listing\b|\bnon-?compliance (?:notice|letter)\b/i], not: /\bvoluntar\w+/i },
  {
    topic: 'halt', when: [/\btrading (?:in|of) (?:[^\s,;:]+ ){1,5}(?:halted|suspended)\b|\b(?:trading|shares?|stock) (?:(?:is|are|was|were|has been|have been|remains?|briefly|temporarily) ){0,2}(?:halted|suspended)\b|\b(?:halt(?:s|ed)?|suspends?|suspended) (?:\S+ ){0,2}trading\b|\btrading (?:halt|suspension)\b|\bhalted\b.{0,20}\b(?:news pending|circuit breaker|volatility)\b/i],
    not: /\btrading (?:platform|app|desk|unit)\b|\bresumes? trading\b|\btrading (?:resumes?|resumed)\b/i,
  },
  { topic: 'recall', when: [/\brecall(?:s|ed|ing)?\b/i], not: /\b(?:total|windows) recall\b|\brecall (?:vote|election|petition|effort)\b|\b(?:don't|didn't|can't|cannot|not) recall\b|\brecalls? early days\b|\brecalls? (?:how|when|the (?:day|moment|time)|his|her|being|(?:an? )(?:[\w-]+ )?(?:time|day|moment|childhood|conversation|meeting|story|era|night|visit|trip|life|year|decade)\b|(?:\w+ )?(?:workers|staff|employees)\b(?!'))/i },
  {
    topic: 'probe', when: [
      /\bprob(?:e|es|ed|ing)\b|\bindict(?:ed|ments?)\b|\bplea(?:ds?|ded) guilty\b|(?<!\b(?:ex-|former ))\b(?:ceo|cfo|chief executive|chief financial officer|chair(?:man|woman)?|founder|president|executives?)\b.{0,30}\barrested\b|\boffices? (?:are |were )?(?:raided|searched by (?:police|prosecutors|investigators|authorities))\b|\b(?:search|raid)(?:es|ed|s)? (?:[^\s,;:]+ ){0,3}(?:offices?|headquarters)\b|\b(?:accus|charg|investigat|prob)\w+ .{0,30}\b(?:bribery|corruption|embezzlement|money laundering|insider trading)\b|\bsubpoena\w*|(?<!\bclinical )\binvestigat(?:ion|ed|ing)\b.{0,12}\b(?:into|over|of)\b|\bcriminal (?:investigation|charges?)\b|\b(?:under|faces?|facing) (?:\w+ ){0,3}investigation\b/i,
      new RegExp(`\\b${BODIES} (?:(?!(?:as|after|amid|while|despite|before)\\b)[^\\s,;:]+ ){0,7}${ACTS}\\b`, 'i'),
      new RegExp(`\\b${SHORT} (?:(?:government|agency|officials?|judge|commission) )?(?:(?:files?|brings?|opens?|widens?|expands?|antitrust|criminal|civil) ){0,3}${ACTS}\\b`, 'i'),
      new RegExp(`\\b(?:investigated|sued|charged|indicted|raided) (?:[^\\s,;:]+ ){0,3}by (?:[^\\s,;:]+ ){0,3}(?:${BODIES}|${SHORT})(?![\\p{L}\\p{N}])`, 'iu'),
    ],
    not: /\bspace probe\b|\bprobe cards?\b|\b(?:outage|customers? charged|charges? customers?)\b/i,
  },
];

/** Asks what has happened and says it while asking: "Why is it falling after …?" Every other question reports nothing. */
const ASKS_WHY = /^(?:why|what(?:'s| is) (?:going on|happening|behind|driving))\b/i;
/** Where the part before a question ends. */
const STOP = /: |[.!;] (?=\p{Lu})|, | [-\u2013\u2014] /gu;
/** What is asked or supposed is not told: "If it files for bankruptcy, what then?" */
const SUPPOSES = /^(?:if|is|are|was|were|will|would|could|can|should|do|does|did|has|have|who|which|what|how|when|where|why)\b/i;
function toldIn(t: string): string {
  if (!t.endsWith('?') || ASKS_WHY.test(t)) return t;
  const told = t.slice(0, [...t.matchAll(STOP)].at(-1)?.index ?? 0);
  return SUPPOSES.test(told) ? '' : told;
}

const topicIn = (t: string): NewsTopic | null => LIST.find(r => r.when.some(w => w.test(t)) && !r.not?.test(t))?.topic ?? null;
const isOver = (part: string): boolean => OVER.test(part) && !NOT_OVER.test(part);
/** Where one thing that is told ends and the next begins. */
const PARTS = /([,;:!] | [-\u2013\u2014/] |\. | \(| (?:and|but|as|while|after|amid|with) )/i;
/** The headline without the parts that say a matter is over: "Judge dismisses the lawsuit; auditor resigns" still tells of the auditor. Two parts stay one unless the second has something grave of its own: "Case against A and B dismissed". */
function withoutWhatIsOver(t: string): string {
  const [first = '', ...rest] = t.split(PARTS), parts = [{ before: '', text: first }];
  for (let k = 0; k < rest.length; k += 2) {
    const before = rest[k]!, text = rest[k + 1]!;
    if (topicIn(text) === null && !isOver(text)) parts.at(-1)!.text += before + text; else parts.push({ before, text });
  }
  return parts.map(p => p.before + (isOver(p.text) ? '' : p.text)).join('');
}

/** What grave thing a headline speaks of, or null. */
export function topicOf(headline: string): NewsTopic | null {
  const t = toldIn(headline.normalize('NFKC').replace(/[\u2018\u2019]/g, "'").trim());
  return LAWYERS.test(t) && (!OFFICIAL.test(t) || FIRM.test(t)) ? null : topicIn(withoutWhatIsOver(t));
}

/** Starts as the stop after a word to the SEC does, so that no model ever reads it (`isEventReason`). */
const reasonOf = (topic: NewsTopic, h: Headline, until: string, now: string): string => `No buy before ${ukDay(`${until}T12:00:00Z`, now)}: a headline of ${ukDay(h.publishedAt, now)} speaks of ${WORDS[topic]}.`;

/** Null for a time nobody can read: that one story is left out, and the others and all other names go on. */
const standsUntil = (publishedAt: string, days: number, at: number): string | null => {
  try { return utcMillis(publishedAt) <= at ? new Date(Date.parse(londonDate(publishedAt)) + days * 86_400_000).toISOString().slice(0, 10) : null; } catch { return null; }
};

/** Why this name may not be bought now, or null. `headlines` are those about it that were known by `now`; the one that stands longest counts. */
export function newsStop(headlines: readonly Headline[], rules: NewsStopRules, now: string): string | null {
  const today = londonDate(now), at = utcMillis(now), standing = headlines.flatMap(h => {
    const topic = topicOf(h.text), until = topic === null ? null : standsUntil(h.publishedAt, rules.days[topic], at);
    return topic !== null && until !== null && until > today ? [{ topic, h, until }] : [];
  }).sort((a, b) => (a.until > b.until ? -1 : a.until < b.until ? 1 : 0));
  return standing[0] ? reasonOf(standing[0].topic, standing[0].h, standing[0].until, now) : null;
}
