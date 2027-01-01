// The lines of the Intelligence screens, written by code from the rows (docs/36-intelligence.md). A story's own headline never exists here,
// and a person's name stands in no line: only in the timeline of insider trades, which is the SEC's public record.
import { formatDecimal, parseDecimal } from '@pentad/core/decimal';
import { money, ukClock, ukDay } from '@pentad/core/format';
import settings from '../../../../config/intelligence.json';
import type { EventType, FeedItem, IntelAlerts, ReadingName } from '@pentad/shared/schemas';
import { EVENT_WORDS, LEVEL_WORDS, READING_WORDS, readingText } from '@pentad/shared/intel-words';
import { nameOfSource } from './source-states.ts';

/** Null: a kind of event nobody could name. */
export const eventWord = (type: string | null): string | null => (type === null || type === 'other' ? null : Object.hasOwn(EVENT_WORDS, type) ? EVENT_WORDS[type as EventType] : null);
export const ROLE: Record<string, string> = { ceo: 'Chief executive', cfo: 'Chief financial officer', officer: 'Senior manager', director: 'Director', owner: 'Large shareholder', other: 'Insider' };
const OUR_OWN = 'Pentad';
/** What a reading is held against. */
export const DAYS_AGO = `${['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven'][settings.direction.days] ?? settings.direction.days} days ago`;
export type RiskLevel = IntelAlerts['kinds'][number]['level'];

export const small = (text: string): string => (/^[A-Z][a-z ]/.test(text) ? text.charAt(0).toLowerCase() + text.slice(1) : text);
/** "$1.2 million". */
export function about(cents: number): string {
  const c = BigInt(cents);
  for (const [unit, word] of [[100_000_000_000n, 'billion'], [100_000_000n, 'million']] as const) if (c >= unit) { const tenths = (c * 10n + unit / 2n) / unit; return `$${tenths / 10n}${tenths % 10n ? `.${tenths % 10n}` : ''} ${word}`; }
  return money(c, true);
}
const count = (units: bigint): string => { const [whole, part] = formatDecimal(units).split('.') as [string, string?]; return `${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}${part ? `.${part}` : ''}`; };
/** A stored time as the answers give it. SEC dates some things by the day alone. */
export const stamp = (at: string): string => (at.length === 10 ? `${at}T00:00:00.000Z` : new Date(at).toISOString());
/** The page to open. Many addresses in the files still begin with http; the app links to nothing that isn't encrypted, so it asks the same page that way. */
export const link = (url: string): string | null => { const safe = url.replace(/^http:/i, 'https:'); return /^https:\/\//i.test(safe) && URL.canParse(safe) ? safe : null; };
const toneOf = (direction: number | null): FeedItem['tone'] => (direction === 1 ? 'good' : direction === -1 ? 'bad' : 'neither');

export interface StoryRow { id: string; symbol: string; type: string | null; direction: number | null; articles: number; sites: number; url: string; site: string; first: string; at: string }
export interface EventRow { id: string; symbol: string; type: string; direction: number; weight: number; lasts: number; confidence: number; standing: 'confirmed' | 'reported'; source: string; url: string; detail: string | null; at: string }
export interface InsiderRow { id: string; symbol: string; accession: string; personKey: string; person: string; role: string; kind: 'buy' | 'sale' | 'award' | 'option' | 'tax' | 'gift' | 'private' | 'other'; planned: number | null; qty: string; cents: number | null; heldAfter: string | null; tradedOn: string; at: string; url: string }
export interface FindingRow { id: string; kind: 'risk' | 'opportunity'; subject: string; level: string; strength: number; body: string; at: string; changedAt: string }
export interface MacroRow { id: string; series: string; period: string; value: string | null; unit: string | null; title: string; state: 'due' | 'out' | 'news'; source: string; url: string; at: string; /** JSON: the value and unit that came out before this one. */ before: string | null }
export interface ReadingRow { id: string; subject: string; reading: ReadingName; value: number | null; level: string | null; direction: 'improving' | 'stable' | 'deteriorating' | 'mixed' | null; freshness: 'live' | 'recent' | 'ageing' | 'stale' | 'unavailable'; why: string | null; parts: string; evidence: string; at: string }

export const storyLine = (s: Pick<StoryRow, 'type' | 'sites' | 'site'>): string => {
  const what = eventWord(s.type);
  return s.sites > 1 ? `${what ? `${what} reported` : 'A story'} on ${s.sites} sites, first by ${s.site}` : `${what ? `${what} reported by` : 'A story on'} ${s.site}`;
};
export const storyItem = (s: StoryRow): FeedItem => ({
  id: s.id, kind: 'story', symbol: s.symbol, line: storyLine(s), more: s.articles > 1 ? `${s.articles} articles, first seen ${ukDay(s.first)}, ${ukClock(s.first)} UK` : null, tone: toneOf(s.direction), source: s.site, url: link(s.url), at: stamp(s.at), inferred: false,
});

export const eventLine = (e: Pick<EventRow, 'type' | 'standing' | 'source'>): string => {
  const what = eventWord(e.type);
  if (e.source === 'sec') return what ? `New SEC filing: ${small(what)}` : 'New SEC filing';
  return `${what ?? 'Something'} ${e.standing === 'confirmed' ? 'announced' : 'reported'}`;
};
export const eventItem = (e: EventRow): FeedItem => ({ id: e.id, kind: 'event', symbol: e.symbol, line: eventLine(e), more: e.detail, tone: toneOf(e.direction), source: nameOfSource(e.source), url: link(e.url), at: stamp(e.at), inferred: false });

/** A trade: every line of one form about one person and one kind. `cents` is null when one of its lines had no price. */
export interface TradeRow { id: string; symbol: string; role: string; kind: 'buy' | 'sale'; planned: number | null; url: string; tradedOn: string; at: string; qtys: string; cents: number | null }
export const tradeLine = (t: Pick<TradeRow, 'role' | 'kind' | 'planned' | 'qtys' | 'cents'>): string => {
  const what = t.cents ? `shares worth ${about(t.cents)}` : `${count(t.qtys.split(' ').reduce((sum, qty) => sum + parseDecimal(qty), 0n))} shares`;
  return `${ROLE[t.role] ?? ROLE.other!} ${t.kind === 'buy' ? 'bought' : 'sold'} ${what} ${t.planned === 1 ? 'under a trading plan' : 'on the open market'}`;
};
export const tradeItem = (t: TradeRow): FeedItem => ({ id: t.id, kind: 'insider', symbol: t.symbol, line: tradeLine(t), more: `Traded on ${ukDay(stamp(t.tradedOn))}`, tone: t.planned === 1 ? 'neither' : t.kind === 'buy' ? 'good' : 'bad', source: nameOfSource('sec'), url: link(t.url), at: stamp(t.at), inferred: false });

export const macroValue = (value: string | null, unit: string | null): string | null => (value === null ? null : `${value}${unit === null ? '' : unit.startsWith('percent') ? `%${unit.slice(7)}` : ` ${unit}`}`);
const MONTH = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', month: 'long', year: 'numeric' });
/** "2026-11", "2026-12-23", or an office's own word such as "Q3 2026". */
const periodWords = (period: string): string => (/^\d{4}-\d\d$/.test(period) ? MONTH.format(new Date(`${period}-15`)) : /^\d{4}-\d\d-\d\d$/.test(period) ? ukDay(stamp(period)) : period);
export const macroItem = (m: Omit<MacroRow, 'before'>): FeedItem => ({ id: m.id, kind: 'macro', symbol: null, line: m.value === null ? m.title : `${m.title}: ${macroValue(m.value, m.unit)!}`, more: m.state === 'out' ? periodWords(m.period) : null, tone: 'neither', source: nameOfSource(m.source), url: link(m.url), at: stamp(m.at), inferred: false });
export const readingItem = (r: ReadingRow): FeedItem => ({ id: r.id, kind: 'reading', symbol: symbolOf(r.subject), line: `${READING_WORDS[r.reading]}: ${small(readingText(r))}`, more: r.why, tone: 'neither', source: OUR_OWN, url: null, at: stamp(r.at), inferred: false });
export const reportItem = (r: { id: string; subject: string; at: string; first: string | null }): FeedItem => ({ id: r.id, kind: 'report', symbol: symbolOf(r.subject), line: 'New analysis', more: r.first, tone: 'neither', source: OUR_OWN, url: null, at: stamp(r.at), inferred: true });
/** A finding is written over as it changes: the feed shows it where it opened, as it stands now. `first`: its heaviest trigger. */
export const findingItem = (f: FindingRow, first: string | null): FeedItem => ({ id: f.id, kind: f.kind, symbol: symbolOf(f.subject), line: `${f.kind === 'risk' ? `${LEVEL_WORDS[f.level as RiskLevel]} risk` : 'Opportunity'}${first ? `: ${small(first)}` : ''}`, more: null, tone: f.kind === 'risk' ? 'bad' : 'good', source: OUR_OWN, url: null, at: stamp(f.at), inferred: true });

/** A reading's subject is a symbol, 'sector:<name>', 'market' or 'crypto'. */
export const symbolOf = (subject: string): string | null => (subject === 'market' || subject === 'crypto' || subject.startsWith('sector:') ? null : subject);
export const subjectWords = (subject: string): string => (subject === 'market' ? 'The whole market' : subject === 'crypto' ? 'All coins' : `${subject.replace('sector:', '')} · Sector`);
