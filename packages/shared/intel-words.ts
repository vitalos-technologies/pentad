// What the Intelligence Engine finds, in words (docs/36-intelligence.md): for the app's screens, the alerts and the lines the Worker writes.
import type { AssetIntelligence, EventType, FeedItem, IntelAlerts, IntelSources, Reading, ReadingName, SectorRow, Statement } from './schemas/index.ts';

type Level = IntelAlerts['kinds'][number]['level'];
type AlertKind = IntelAlerts['kinds'][number]['kind'];

export const READING_WORDS: Record<ReadingName, string> = {
  overall: 'Overall reading', news: 'News sentiment', momentum: 'News momentum', insiders: 'Insider confidence', events: 'Event outlook', reaction: 'Market reaction',
  sector: 'Sector sentiment', macro: 'Economic exposure', risk: 'Emerging risk', opportunity: 'Opportunity', confidence: 'Evidence',
};
/** Behind the "i" of each: what it is worked out from (docs/36 section 4). */
export const READING_HELP: Record<ReadingName, string> = {
  overall: 'News, insiders, company events and, at half weight, the sector. From \u2212100 to +100. What has no reading is left out, not counted as zero.',
  news: 'Which way each story points, by its kind and tone, against what is usual for this stock or coin. Newer stories and more independent sites weigh more.',
  momentum: 'Stories in 24 hours against a usual day of the 30 before.',
  insiders: 'What directors and officers bought and sold on the open market in 90 days. Awards, options, tax, gifts and planned sales count for nothing.',
  events: 'Company events of the last 30 days, by weight. Each fades with time.',
  reaction: 'The move since the newest event against the sector\u2019s. It is shown beside the overall reading and is no part of it.',
  sector: 'The middle of what the sector\u2019s stocks have for news and events.',
  macro: 'How much the sector depends on the economic figures that are due or have just come. Inferred, not said by anybody.',
  risk: 'Named triggers that are on now.',
  opportunity: 'Named triggers that are on now, with what speaks against them. The figure adds up those triggers. It is not a probability.',
  confidence: 'How much evidence there is, how fresh it is and how far it agrees. It is not a probability.',
};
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
