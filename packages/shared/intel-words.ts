// What the Intelligence Engine finds, in words (docs/36-intelligence.md): for the app's screens, the alerts and the lines the Worker writes.
import type { AssetIntelligence, EventType, FeedItem, IntelAlerts, IntelSources, Reading, ReadingName, SectorRow, Statement } from './schemas/index.ts';

type Level = IntelAlerts['kinds'][number]['level'];
type AlertKind = IntelAlerts['kinds'][number]['kind'];

export const READING_WORDS: Record<ReadingName, string> = {
  overall: 'Overall reading', news: 'News sentiment', momentum: 'News momentum', insiders: 'Insider confidence', events: 'Event outlook', reaction: 'Market reaction',
  sector: 'Sector sentiment', macro: 'Economic exposure', risk: 'Emerging risk', opportunity: 'Opportunity', confidence: 'Evidence',
};
/** Behind the "i" of each, in everyday words: what it is, how to read it and what it leaves open (docs/36 section 4). `overall` and `confidence` stand together under the "i" of the overall reading. */
export const READING_HELP: Record<ReadingName, string> = {
  overall: 'It is the average of four things: the news, what the people who run the company did with its shares, company events such as a takeover, and how its sector is doing, which counts half. One that has nothing to say is left out. Left out as well are the company’s own results, a bankruptcy, doubtful accounts and a delisting: Fundamentals and the rules against a buy look at those, and bad ones raise the risk.',
  news: 'Whether the news of the last three days is good or bad for it. Pentad looks at what each story is about and at its tone, against how this stock or coin is usually written about. New stories count more, and so do those that many independent sites carry.',
  momentum: 'How much is being written about it. “2.0× usual” means twice as many stories in the last 24 hours as on a usual day of the 30 before. A lot of news is not the same as good news.',
  insiders: 'Insiders are the people who run the company or own a large part of it. This is what they did with its shares in the last 90 days. Buying is a good sign. Selling counts only when several of them sell, or one sells a large part, because people sell for many reasons. Shares they were given, options, tax, gifts and sales planned beforehand don’t count.',
  events: 'What happened at the company in the last 30 days, such as results, a takeover or a lawsuit, and whether it was good or bad. Big events count more than small ones, and each counts for less as time passes.',
  reaction: 'How the price took the newest event: its move since then, beside that of the other shares in its sector. A plus means that it did better than they did. This is only for you to see and doesn’t count in the overall reading.',
  sector: 'How good or bad the news and events are for others of its kind, such as the other energy companies or the other coins. Pentad takes the one in the middle, so that a single one can’t pull the figure far.',
  macro: 'How much companies or coins of this kind depend on big economic figures, such as interest rates or inflation, that are due soon or have just come out. “High” means that they matter a lot here. Pentad works this out itself from the kind: nobody has said it about this one.',
  risk: 'Warning signs that are there right now, such as an investigation or several directors selling. The more there are, and the more serious they are, the higher the level.',
  opportunity: 'Good signs that are there right now, together with what speaks against them. Each sign has points, and the figure adds them up. Beside a high risk it is held down. It is not the chance that the price goes up.',
  confidence: 'How much the number rests on. Many sources, fresh ones, that agree with each other give a high figure. With a low figure, take the number lightly. It is not the chance that the reading is right.',
};
/** What the overall reading is and how to read its number. The ends of "good" and "poor" are those of its levels (readings.ts). */
export const OVERALL_HELP = {
  what: 'One number that says whether what is reported about it is good or bad. \u2212100 is as bad as it gets, +100 is as good as it gets, and 0 is the middle.',
  market: 'One number that says whether what is reported about the stocks as a whole is good or bad. \u2212100 is as bad as it gets, +100 is as good as it gets, and 0 is the middle.',
  read: 'From +20 on the reports are good, from +50 very good. From \u221220 down they are poor, from \u221250 very poor. A number in between, such as +5, points neither way.',
  made: 'Each stock with enough news or company events has such a number of its own. This is the one in the middle: half of them are higher, half are lower.',
  limit: 'It doesn’t look at the price, and it can’t tell you what the price does next.',
} as const;
/** How each is written: with a sign, as times the usual, in a word, or of a hundred. */
const SCALES: Record<ReadingName, 'signed' | 'times' | 'word' | 'hundred'> = {
  overall: 'signed', news: 'signed', insiders: 'signed', events: 'signed', reaction: 'signed', sector: 'signed', momentum: 'times', macro: 'word', risk: 'word', opportunity: 'hundred', confidence: 'hundred',
};
export const LEVEL_WORDS: Record<Level, string> = { low: 'Low', moderate: 'Moderate', elevated: 'Elevated', high: 'High', critical: 'Critical' };
export const DIRECTION_WORDS: Record<NonNullable<SectorRow['direction']>, string> = { improving: 'Improving', stable: 'Stable', deteriorating: 'Worsening', mixed: 'Mixed' };
/** More news is not better news, so its direction has words of its own. */
const MOMENTUM_WORDS: typeof DIRECTION_WORDS = { improving: 'Rising', stable: 'Steady', deteriorating: 'Falling', mixed: 'Mixed' };
export const directionText = ({ reading, direction }: Pick<Reading, 'reading' | 'direction'>): string | null => (direction === null ? null : (reading === 'momentum' ? MOMENTUM_WORDS : DIRECTION_WORDS)[direction]);
/** How old the newest evidence is. */
export const FRESHNESS_WORDS: Record<Reading['freshness'], string> = { live: 'Under 1 h', recent: 'Under 24 h', ageing: '1 to 3 days', stale: 'Over 3 days', unavailable: 'None' };

export const NO_READING = 'No reading';
export const isSigned = (reading: ReadingName): boolean => SCALES[reading] === 'signed';
/** "+58", "\u221247", "0": a reading that points up or down. */
export const signed = (value: number): string => { const n = Math.round(value); return `${n > 0 ? '+' : n < 0 ? '\u2212' : ''}${Math.abs(n)}`; };
/** A reading as it is written, or "No reading". Nothing takes the place of one that is missing (INT-031). */
export function readingText({ reading, value, level }: Pick<Reading, 'reading' | 'value' | 'level'>): string {
  const scale = SCALES[reading];
  if (scale === 'word') return level === null ? NO_READING : (Object.hasOwn(LEVEL_WORDS, level) ? LEVEL_WORDS[level as Level] : level);
  if (value === null) return NO_READING;
  return scale === 'signed' ? signed(value) : scale === 'times' ? `${value.toFixed(1)}\u00d7 usual` : `${Math.round(value)} of 100`;
}

export const EVENT_WORDS: Record<EventType, string> = {
  earnings: 'Results', guidance_up: 'Forecast raised', guidance_down: 'Forecast cut', profit_warning: 'Profit warning', dividend: 'Dividend', dividend_cut: 'Dividend cut', buyback: 'Share buyback', share_issue: 'New shares issued',
  deal: 'Takeover or merger', contract: 'Contract', launch: 'Product launch', appointment: 'New appointment', departure: 'Departure', investigation: 'Investigation', lawsuit: 'Lawsuit', bankruptcy: 'Bankruptcy',
  restructuring: 'Restructuring', layoffs: 'Job cuts', supply: 'Supply trouble', cyber: 'Cyber attack', accounting: 'Accounting problem', delisting: 'Delisting', approval: 'Approval', recall: 'Recall',
  upgrade: 'Network upgrade', hack: 'Hack', unlock: 'Token unlock', other: 'Other event',
};
export const STATEMENT_WORDS: Record<Statement['kind'], string> = { fact: 'Fact', worked_out: 'Worked out', reading: 'Opinion', unconfirmed: 'Unconfirmed', gap: 'Not known' };
export const INSIDER_WORDS: Record<AssetIntelligence['insiders'][number]['kind'], string> = { buy: 'Bought', sale: 'Sold', award: 'Award', option: 'Option used', tax: 'Sold for tax', gift: 'Gift', private: 'Private trade', other: 'Other' };
export const CONNECTION_WORDS: Record<AssetIntelligence['connected'][number]['how'], string> = { competitor: 'Competitor', supplier: 'Supplier', customer: 'Customer', same_sector: 'Same sector' };
export const FEED_WORDS: Record<FeedItem['kind'], string> = { story: 'News', event: 'Company event', insider: 'Insider trade', reading: 'Reading', risk: 'Risk', opportunity: 'Opportunity', macro: 'Economy', report: 'Report' };
export const SOURCE_WORDS: Record<IntelSources['sources'][number]['state'], string> = { ok: 'Working', late: 'Late', down: 'Down', off: 'Off', evening: 'Evening' };
/** One of the News page's own sources, the last time it was asked. */
export const HEADLINE_WORDS: Record<IntelSources['headlines'][number]['state'], string> = { ok: 'Working', refused: 'Refused', unreadable: 'Sent no news', silent: 'No answer', not_asked: 'Not asked yet' };
/** Whether what a source gives may be put before the analyst (INT-010). */
export const AI_WORDS: Record<IntelSources['sources'][number]['ai'], string> = { yes: 'Yes', figures: 'Figures only', no: 'No' };

export const ALERT_WORDS: Record<AlertKind, string> = {
  sentiment: 'Sentiment turns', news: 'Unusual news', insiders: 'Insider trades', events: 'Company events', portfolio_risk: 'Risk to a holding', sector: 'Sector turns', earnings: 'Results are near',
  regulation: 'Regulators', opportunity: 'New opportunity', disagreement: 'Signs disagree', thesis: 'What spoke for it is gone', source: 'A source is down',
};
export const ALERT_NAMES: Record<IntelAlerts['kinds'][number]['names'], string> = { held: 'What I own', pinned: 'Watchlist', all: 'All stocks' };
