// The Intelligence Engine's rows as they are stored (docs/36-intelligence.md, migration 0027), and the few sums every reading shares.
// Pure: the time is handed in, and what came after it is never read (INT-030).
import type { AssetClass } from '../indicators.ts';

export type Sign = -1 | 0 | 1;
export interface StoryRow { id: string; symbol: string; eventType: string | null; direction: Sign | null; articles: number; sites: number; bestStanding: number; tone: number | null; firstSeen: string; lastSeen: string; updatedAt: string }
/** One hour of one name. `stories`: those first seen in it. `files`: how many of GDELT's four were read; an hour with none has no row. */
export interface CountRow { symbol: string; hour: string; stories: number; articles: number; toneSum: number; files: number }
export interface InsiderRow { id: string; symbol: string; accession: string; personKey: string; role: string; kind: string; planned: 0 | 1 | null; qty: string; price: string | null; valueCents: number | null; heldAfter: string | null; tradedOn: string; filedAt: string; fetchedAt: string }
export interface EventRow { id: string; symbol: string; type: string; direction: Sign; weight: number; lastsDays: number; confidence: number; standing: 'confirmed' | 'reported'; announcedAt: string; fetchedAt: string }
/** The days that are `due` come as whole answers of a source: only those of its newest answer still stand. */
export interface MacroRow { id: string; series: string; source: string; value: string | null; title: string; state: 'due' | 'out' | 'news'; at: string; fetchedAt: string }
export interface MoodRow { id: string; name: string; day: string; value: number; label: string; fetchedAt: string }
/** A whole day's bar. `closedAt`: from when its close is the last word, UTC. */
export interface DayBar { day: string; open: bigint; high: bigint; low: bigint; close: bigint; volume: number; closedAt: string; fetchedAt: string }

/** All that is stored about one name, oldest first or in any order. */
export interface NameFacts { symbol: string; assetClass: AssetClass; sector: string; stories: readonly StoryRow[]; counts: readonly CountRow[]; insiders: readonly InsiderRow[]; events: readonly EventRow[]; /** Oldest first, one a day. */ bars: readonly DayBar[] }

export type Direction = 'improving' | 'stable' | 'deteriorating' | 'mixed';
export type Freshness = 'live' | 'recent' | 'ageing' | 'stale' | 'unavailable';
export interface Part { label: string; value: string }
export interface Evidence { kind: 'story' | 'event' | 'insider' | 'macro' | 'mood' | 'reading' | 'bar'; id: string }
export type ReadingName = 'news' | 'momentum' | 'insiders' | 'events' | 'reaction' | 'sector' | 'macro' | 'risk' | 'opportunity' | 'overall' | 'confidence';
/** `value` null: too little evidence, and `why` says what is missing. It is never zero and nobody may take it for zero (INT-031). */
export interface Reading { reading: ReadingName; value: number | null; level: string | null; direction: Direction | null; freshness: Freshness; why: string | null; parts: Part[]; evidence: Evidence[] }

/** What a reading was a day and three days before. Undefined where nothing was stored. */
export interface Before { day1?: number | null | undefined; day3?: number | null | undefined }

/** config/intelligence.json, as far as the sums read it. */
export interface IntelRules {
  stories: { too_old_hours: number; standing_weight: readonly number[]; half_life_hours: number; min_stories: number };
  momentum: { baseline_days: number; min_days: number; unusual_times: number; min_stories: number };
  insiders: { days: number; large_value_usd: number; routine_years: number };
  events: { days: number };
  sector: { min_members: number };
  overall: { news: number; insiders: number; events: number; sector: number };
  direction: { days: number; moved_by: number };
  freshness_hours: { live: number; recent: number; ageing: number };
}

export const HOUR = 3_600_000, DAY = 24 * HOUR;
export const hoursBetween = (from: string, to: string): number => (Date.parse(to) - Date.parse(from)) / HOUR;
/** Whole days, so that what fades by the day says the same all day long. */
export const daysBetween = (from: string, to: string): number => Math.floor((Date.parse(to) - Date.parse(from)) / DAY);
export const clamp = (v: number, most = 1): number => Math.max(-most, Math.min(most, v));
/** A whole number without a negative zero. */
export const whole = (v: number): number => Math.round(v) || 0;
export const sum = (all: readonly number[]): number => all.reduce((a, b) => a + b, 0);
export function median(all: readonly number[]): number | null {
  if (!all.length) return null;
  const s = [...all].sort((a, b) => a - b), k = s.length >> 1;
  return s.length % 2 ? s[k]! : (s[k - 1]! + s[k]!) / 2;
}
export const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
export const signed = (v: number): string => (v > 0 ? `+${v}` : v < 0 ? `\u2212${-v}` : '0');
/** "a, b and c" */
export const listed = (all: readonly string[]): string => (all.length < 2 ? all.join('') : `${all.slice(0, -1).join(', ')} and ${all.at(-1)!}`);

/** By the newest evidence. One from after `asOf` was dropped before it gets here. */
export function freshnessOf(newest: string | null, asOf: string, r: IntelRules): Freshness {
  if (newest === null) return 'unavailable';
  const h = hoursBetween(newest, asOf), f = r.freshness_hours;
  return h < f.live ? 'live' : h < f.recent ? 'recent' : h < f.ageing ? 'ageing' : 'stale';
}
export const newestOf = (times: readonly string[]): string | null => times.reduce<string | null>((a, b) => (a === null || b > a ? b : a), null);

/** Against the reading three days before. Null where either is missing: nothing is compared with a reading there wasn't. */
export function directionOf(now: number | null, before: Before, r: IntelRules, more: 'better' | 'worse' = 'better'): Direction | null {
  if (now === null || before.day3 == null) return null;
  const moved = (now - before.day3) * (more === 'better' ? 1 : -1);
  return moved >= r.direction.moved_by ? 'improving' : moved <= -r.direction.moved_by ? 'deteriorating' : 'stable';
}
export const noReading = (reading: ReadingName, why: string, parts: Part[] = [], evidence: Evidence[] = [], freshness: Freshness = 'unavailable'): Reading => ({ reading, value: null, level: null, direction: null, freshness, why, parts, evidence });

/** What a kind of event is, in the Owner's words, and which kinds are the same matter told from the other side. */
export const KINDS: Readonly<Record<string, { words: string; matter?: string }>> = {
  earnings: { words: 'Results' }, guidance_up: { words: 'Outlook raised', matter: 'outlook' }, guidance_down: { words: 'Outlook cut', matter: 'outlook' }, profit_warning: { words: 'Profit warning', matter: 'outlook' },
  dividend: { words: 'Dividend' }, dividend_cut: { words: 'Dividend cut', matter: 'dividend' }, buyback: { words: 'Share buyback' }, share_issue: { words: 'New shares sold' }, deal: { words: 'Takeover or merger' },
  contract: { words: 'Contract' }, launch: { words: 'Launch' }, appointment: { words: 'New leader' }, departure: { words: 'A leader leaves' }, investigation: { words: 'Investigation' }, lawsuit: { words: 'Lawsuit' },
  bankruptcy: { words: 'Bankruptcy' }, restructuring: { words: 'Restructuring' }, layoffs: { words: 'Job cuts' }, supply: { words: 'Supply trouble' }, cyber: { words: 'Cyber attack' }, accounting: { words: 'Accounts in question' },
  delisting: { words: 'Possible delisting' }, approval: { words: "Regulator's decision" }, recall: { words: 'Recall' }, upgrade: { words: 'Network upgrade' }, hack: { words: 'Hack' }, unlock: { words: 'Coins released' }, other: { words: 'Other news' },
};
export const wordsOf = (kind: string): string => KINDS[kind]?.words ?? 'Other news';
export const matterOf = (kind: string): string => KINDS[kind]?.matter ?? kind;
/**
 * Counted by Fundamentals already: a company's results (revenue, margins, earnings a share), and the three grave filings that stop a buy
 * (bankruptcy, accounts that can't be relied on, delisting; ADR-024). They are shown, they raise the risk, and they are no part of `overall` (INT-032).
 */
export const FUNDAMENTALS_COUNTS: readonly string[] = ['earnings', 'bankruptcy', 'accounting', 'delisting'];

/** What was known at `asOf`: every row that came later is dropped. A story is written over, so one that was touched later says more than was known. */
export function asKnown(n: NameFacts, asOf: string): NameFacts {
  const by = <T extends { fetchedAt: string }>(rows: readonly T[], at: (row: T) => string): T[] => rows.filter(x => x.fetchedAt <= asOf && at(x) <= asOf);
  return {
    ...n, stories: n.stories.filter(s => s.updatedAt <= asOf && s.lastSeen <= asOf), counts: n.counts.filter(c => Date.parse(c.hour) + HOUR <= Date.parse(asOf)),
    insiders: by(n.insiders, i => i.filedAt), events: by(n.events, e => e.announcedAt), bars: by(n.bars, b => b.closedAt),
  };
}
