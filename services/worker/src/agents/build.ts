// Builds the two research sheets from stored rows (ENG-030). Pure: the rows, the clock and the config are handed in.
// Nothing fetched after `asOf` is read, whatever the caller passes, so a replay cannot see the future.
import { parseDecimal } from '@pentad/core/decimal';
import { ACTION_LABELS, analystActions, type AnalystAction } from './analyst-actions.ts';
import { cleanText } from './clean.ts';
import { factItems, longDate, surprise, type FactConfig, type FactRow } from './facts.ts';
import { FROM_HEADLINES, type FactItem, type FactSheet, type NewsItem, type SheetItem } from './sheet.ts';
import type { Member } from '../storage/members.ts';
import { permitted, type DataSource } from './sources.ts';
import { amount, givenPercent, quantity } from './values.ts';

export interface NewsRow {
  provider: string; /** The story's own id: a corrected story is a newer row with the same one. */ provider_id: string; kind: string; headline: string; summary: string | null; source: string | null;
  published_at: string; fetched_at: string;
}
export interface FilingRow { form: string; filed_at: string; title: string | null; accession: string; fetched_at: string }
export interface EarningsRow { event_date: string; eps_actual: string | null; fetched_at: string }
/** Reported against expected earnings per share, by the quarter they are for. */
export interface SurpriseRow { period_end: string; eps_actual: string; eps_estimate: string | null; fetched_at: string }
export interface RecsRow { period: string; strong_buy: number | null; buy: number | null; hold: number | null; sell: number | null; strong_sell: number | null; fetched_at: string }
export interface CoinRow { market_cap_usd: number | null; circulating_supply: string | null; change_7d_pct: string | null; change_30d_pct: string | null; fetched_at: string }

/** One name's rows, in any order, straight from the tables of the same names. */
export interface NameRows {
  symbol: string;
  name: string;
  name_source: Member['nameSource'];
  asset_class: 'us_equity' | 'crypto';
  news: readonly NewsRow[];
  facts: readonly FactRow[];
  filings: readonly FilingRow[];
  earnings: readonly EarningsRow[];
  surprises: readonly SurpriseRow[];
  recs: readonly RecsRow[];
  coin: readonly CoinRow[];
}

const HEADLINE = 160, SUMMARY = 300;
const FUNDAMENTALS_NEWS = 8, FUNDAMENTALS_NEWS_DAYS = 7, SENTIMENT_NEWS = 20, SENTIMENT_NEWS_DAYS = 3, ACTION_DAYS = 30, OUTLET_PLACES = 3, COPY_HOURS = 24, SAME_REPORT_DAYS = 45;
const DAY = 86_400_000;
const VIA: Record<string, string> = { alpaca: 'Alpaca', finnhub: 'Finnhub' };

const millis = (utc: string): number => {
  const ms = /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(utc) ? Date.parse(utc) : NaN;
  if (Number.isNaN(ms)) throw new RangeError(`not a UTC time: ${JSON.stringify(utc)}`);
  return ms;
};
const known = <T extends { fetched_at: string }>(rows: readonly T[], asOf: string): T[] => rows.filter(r => millis(r.fetched_at) <= millis(asOf));
const newestFirst = <T extends { fetched_at: string }>(rows: readonly T[]): T[] => [...rows].sort((a, b) => millis(b.fetched_at) - millis(a.fetched_at));

/** An outlet that calls itself one of our own sources could pass for it. Its stories are left out. */
const POSING = /\b(?:SEC|EDGAR|Finnhub|Alpaca|CoinGecko|Pentad)\b|headlines/i;
export const poses = (r: { source: string | null; provider: string }): boolean => { const source = cleanText(r.source, 40); return source !== VIA[r.provider] && POSING.test(source); };

/** The newest version of each story that was known by then: a correction takes the place of what it corrects. */
function versions(rows: readonly NewsRow[]): NewsRow[] {
  const newest = new Map<string, NewsRow>();
  for (const r of rows) {
    const key = `${r.provider} ${r.provider_id}`, seen = newest.get(key);
    if (!seen || millis(r.fetched_at) > millis(seen.fetched_at)) newest.set(key, r);
  }
  return [...newest.values()];
}

const HARMLESS = new Set(['the', 'a', 'an', 'says', 'update']);
/**
 * Two headlines with the same key are copies of one story, and the oldest stands for them, because a copy comes after
 * the real one and could carry another summary. After COPY_HOURS the same headline is a story of its own: an outlet can use one every day. A publisher's own correction has the story's id and is settled before this. Only words that change nothing are
 * left out, and a number in brackets at the end. Any other difference keeps both, above all a figure, a sign or a "not":
 * "cuts its outlook" must never push out "raises its outlook".
 */
function sameStory(headline: string): string {
  const text = cleanText(headline, 5000).toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/\s*\(\d+\)$/, '');
  return text.split(' ').map(w => w.replace(/^["'\u201c]+|["'\u201d.,:;!]+$/g, '')).filter(w => w && !HARMLESS.has(w)).join(' ') || text;
}

/** News from the last `days`, newest first, one item a story. SEC filings are listed on their own, not as news. */
function recentNews(rows: readonly NewsRow[], asOf: string, days: number): NewsRow[] {
  const now = millis(asOf);
  const inWindow = versions(known(rows, asOf)).filter(r => r.kind === 'news' && r.provider in VIA && !poses(r) && millis(r.published_at) <= now && millis(r.published_at) > now - days * DAY);
  const order = (r: NewsRow): string => `${r.provider === 'alpaca' ? 0 : 1}${r.headline}`;
  inWindow.sort((a, b) => millis(b.published_at) - millis(a.published_at) || (order(a) < order(b) ? -1 : 1));
  const oldest = new Map<string, number>(), stand = new Set<NewsRow>();
  for (const r of [...inWindow].sort((a, b) => millis(a.published_at) - millis(b.published_at))) {
    const key = sameStory(r.headline), at = millis(r.published_at), first = oldest.get(key);
    if (!key || (first !== undefined && at - first <= COPY_HOURS * 3_600_000)) continue;
    oldest.set(key, at);
    stand.add(r);
  }
  return inWindow.filter(r => stand.has(r));
}

/** The first `places` stories, but no outlet gets more than `each` while another outlet has one waiting. In the order given. */
function shared(rows: readonly NewsRow[], places: number, each: number): NewsRow[] {
  const taken = new Map<string, number>();
  const first = rows.filter(r => {
    const outlet = cleanText(r.source, 40).toLowerCase(), n = taken.get(outlet) ?? 0;
    taken.set(outlet, n + 1);
    return n < each;
  });
  const chosen = new Set([...first, ...rows.filter(r => !first.includes(r))].slice(0, places));
  return rows.filter(r => chosen.has(r));
}

const newsItems = (rows: readonly NewsRow[]): NewsItem[] => rows.map((r, i) => {
  const via = VIA[r.provider]!, source = cleanText(r.source, 40);
  return {
    id: `N${i + 1}`, kind: 'news', headline: cleanText(r.headline, HEADLINE), summary: cleanText(r.summary, SUMMARY),
    published: new Date(r.published_at).toISOString(), source: source && source !== via ? `${source} via ${via}` : via,
  };
});

function analystItems(n: NameRows, asOf: string): Omit<FactItem, 'id'>[] {
  const items: Omit<FactItem, 'id'>[] = [];
  const recs = newestFirst(known(n.recs, asOf)).sort((a, b) => (a.period < b.period ? 1 : a.period > b.period ? -1 : 0))[0];
  const counts = recs && ([['strong buy', recs.strong_buy], ['buy', recs.buy], ['hold', recs.hold], ['sell', recs.sell], ['strong sell', recs.strong_sell]] as const).filter(([, c]) => c !== null);
  if (counts?.length) items.push({ kind: 'analyst', label: 'Analyst recommendations', value: counts.map(([name, c]) => `${c} ${name}`).join(', '), period: longDate(recs!.period), source: 'Finnhub', date: recs!.period });

  const seen = new Map<AnalystAction, NewsRow[]>();
  for (const r of recentNews(n.news, asOf, ACTION_DAYS)) for (const a of analystActions(cleanText(r.headline, HEADLINE))) seen.set(a, [...(seen.get(a) ?? []), r]);
  for (const action of Object.keys(ACTION_LABELS) as AnalystAction[]) {
    const rows = seen.get(action);
    if (rows) items.push({ kind: 'analyst', label: `${ACTION_LABELS[action]} in the last ${ACTION_DAYS} days`, value: String(rows.length), source: FROM_HEADLINES, date: rows[0]!.published_at.slice(0, 10) });
  }
  return items;
}

function earningsItems(n: NameRows, asOf: string): Omit<FactItem, 'id'>[] {
  const rows = newestFirst(known(n.earnings, asOf));
  const today = asOf.slice(0, 10);
  const items: Omit<FactItem, 'id'>[] = [];
  // Rows are stored when they change, so the newest one wins when a company moves its date. A date well before it is
  // another quarter's and comes first.
  const ahead = rows.filter(r => r.eps_actual === null && r.event_date >= today);
  const next = [...ahead].sort((a, b) => (a.event_date < b.event_date ? -1 : 1)).find(r => r.event_date === ahead[0]!.event_date || Date.parse(ahead[0]!.event_date) - Date.parse(r.event_date) > SAME_REPORT_DAYS * DAY);
  if (next) {
    // Dated when it was first seen, so a daily refetch of the same date leaves the sheet, and its hash, alone.
    const since = ahead.filter(r => r.event_date === next.event_date).at(-1)!;
    items.push({ kind: 'event', label: 'Next earnings date', value: next.event_date, source: 'Finnhub', date: since.fetched_at.slice(0, 10) });
  }
  const quarters = new Map<string, SurpriseRow>();
  for (const r of newestFirst(known(n.surprises, asOf))) if (r.period_end <= today && !quarters.has(r.period_end)) quarters.set(r.period_end, r);
  for (const r of [...quarters.values()].sort((a, b) => (a.period_end < b.period_end ? 1 : -1)).slice(0, 4)) {
    const value = surprise(r.eps_actual, r.eps_estimate);
    if (value) items.push({ kind: 'event', label: 'Earnings per share against the estimate', value, period: `quarter to ${longDate(r.period_end)}`, source: 'Finnhub', date: r.period_end });
  }
  return items;
}

function filingItems(n: NameRows, asOf: string, since: string): Omit<FactItem, 'id'>[] {
  const fresh = known(n.filings, asOf).filter(r => millis(r.fetched_at) > millis(since));
  fresh.sort((a, b) => (a.filed_at !== b.filed_at ? (a.filed_at < b.filed_at ? 1 : -1) : a.accession < b.accession ? -1 : 1));
  return fresh.slice(0, 10).map(r => {
    const title = cleanText(r.title, HEADLINE);
    return { kind: 'filing', label: 'New filing', value: title && title !== r.form ? `${r.form}: ${title}` : r.form, source: 'SEC EDGAR', date: r.filed_at.slice(0, 10) };
  });
}

function coinItems(n: NameRows, asOf: string): Omit<FactItem, 'id'>[] {
  const row = newestFirst(known(n.coin, asOf))[0];
  if (!row) return [];
  const item = (label: string, value: string | null): Omit<FactItem, 'id'>[] => (value === null ? [] : [{ kind: 'metric', label, value, source: 'CoinGecko', date: row.fetched_at.slice(0, 10) }]);
  return [
    ...item('Market value', row.market_cap_usd === null ? null : amount(BigInt(row.market_cap_usd) * 1_000_000_000n)),
    ...item('Coins in circulation', row.circulating_supply === null ? null : quantity(parseDecimal(row.circulating_supply, 'round'))),
    ...item('Price change over 7 days', row.change_7d_pct === null ? null : givenPercent(row.change_7d_pct)),
    ...item('Price change over 30 days', row.change_30d_pct === null ? null : givenPercent(row.change_30d_pct)),
  ];
}

const numbered = (prefix: string, items: Omit<FactItem, 'id'>[]): FactItem[] => items.map((i, k) => ({ id: `${prefix}${k + 1}`, ...i }));
/**
 * A company's name is taken out of an answer before it is searched for links, so a name that could be one stays off the
 * sheet, and so does one that is too long or has an unusual sign. The ticker stands in. "Amazon.com, Inc." is a name: only
 * its first word may look like an address.
 */
function safeName(raw: string, symbol: string): string {
  const name = raw.normalize('NFKC').trim(), [, ...rest] = name.split(/\s+/);
  const safe = name && name.length <= 80 && name === cleanText(raw, 80) && /^[\p{Script=Latin}\p{N} .,&'\u2019()+!-]+$/u.test(name) && !/https?|www\./i.test(name) && !rest.some(w => /\p{L}{2,}\.\p{L}{2,}/u.test(w));
  return safe ? name : symbol.split('/')[0]!;
}
const sheet = (n: NameRows, asOf: string, items: SheetItem[]): FactSheet => ({ symbol: n.symbol, name: safeName(n.name, n.symbol), asset_class: n.asset_class, as_of: asOf, items });

/** A sheet with no items means no call: the check reads "No data" (AGT-012). `lastRun` is when the previous run read its rows. `may` comes from `mayGoToTheModel`. */
export function fundamentalsSheet(all: NameRows, asOf: string, lastRun: string, config: FactConfig, may: ReadonlySet<DataSource>): FactSheet {
  const n = permitted(all, may);
  const news = newsItems(shared(recentNews(n.news, asOf, FUNDAMENTALS_NEWS_DAYS), FUNDAMENTALS_NEWS, OUTLET_PLACES));
  if (n.asset_class === 'crypto') return sheet(n, asOf, [...numbered('F', coinItems(n, asOf)), ...news]);
  return sheet(n, asOf, [
    ...numbered('F', factItems(known(n.facts, asOf), config, asOf)), ...numbered('A', analystItems(n, asOf)),
    ...numbered('E', earningsItems(n, asOf)), ...numbered('S', filingItems(n, asOf, lastRun)), ...news,
  ]);
}

export function sentimentSheet(all: NameRows, asOf: string, may: ReadonlySet<DataSource>): FactSheet {
  const n = permitted(all, may);
  return sheet(n, asOf, newsItems(recentNews(n.news, asOf, SENTIMENT_NEWS_DAYS).slice(0, SENTIMENT_NEWS)));
}

export async function hashOf(value: unknown): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(value)));
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
}

/** Two sheets that say the same thing have the same hash. `as_of` is left out, or no sheet would ever be reused (ENG-033). */
export async function sheetHash(s: FactSheet): Promise<string> {
  const { symbol, name, asset_class, items } = s;
  // Every key is written in one order, whatever order the item was built in.
  const plain = items.map(i => Object.entries(i).sort(([a], [b]) => (a < b ? -1 : 1)));
  return hashOf([symbol, name, asset_class, plain]);
}
