// Builds the two research sheets from stored rows (ENG-030). Pure: the rows, the clock and the config are handed in.
// Nothing fetched after `asOf` is read, whatever the caller passes, so a replay cannot see the future.
import trading from '../../../../config/trading.json' with { type: 'json' };
import { londonDate } from '@pentad/core/days';
import { parseDecimal } from '@pentad/core/decimal';
import { eventsStanding, type EventsKnown } from '@pentad/core/events';
import { tradingRules } from '@pentad/core/rules';
import { cleanText, speaksToAWriter } from './clean.ts';
import { factItems, longDate, surprise, type FactConfig, type FactRow } from './facts.ts';
import type { FactItem, FactSheet, NewsItem, SheetItem, ToldSec } from './sheet.ts';
import type { Member } from '../storage/members.ts';
import { permitted, type DataSource } from './sources.ts';
import { nameOfOutlet, trusted } from './outlets.ts';
import { named, namesOf, type Names } from './themes.ts';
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
  /** Its grave events, for the code alone. Null when nothing is stored. */
  events: EventsKnown | null;
  earnings: readonly EarningsRow[];
  surprises: readonly SurpriseRow[];
  recs: readonly RecsRow[];
  coin: readonly CoinRow[];
}

/** Which events count and for how long: the same as for the stop on buying. */
const EVENTS = tradingRules(trading).events;
const HEADLINE = 160, SUMMARY = 300;
/** The newest stories a sheet holds. */
export const SENTIMENT_NEWS = 20;
const SENTIMENT_NEWS_DAYS = 3, COPY_HOURS = 24, SAME_REPORT_DAYS = 45;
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

const toAWriter = (r: NewsRow, names: Names): boolean => [cleanText(r.headline, HEADLINE), cleanText(r.summary, SUMMARY)].some(t => speaksToAWriter(t) || speaksToAWriter(named(t, names)));

/** The newest version of each story that was known by then: a correction takes the place of what it corrects. */
function versions(rows: readonly NewsRow[]): NewsRow[] {
  const newest = new Map<string, NewsRow>();
  for (const r of rows) {
    const key = `${r.provider} ${r.provider_id}`, seen = newest.get(key);
    if (!seen || millis(r.fetched_at) > millis(seen.fetched_at)) newest.set(key, r);
  }
  return [...newest.values()];
}

const HARMLESS = new Set(['the', 'a', 'an', 'its', 'says', 'update', 'brand', 'today', 'just']);
/** Words that say the same of a contract, a deal or a product. */
const BIG = new Set(['big', 'large', 'major', 'huge']);
/**
 * Two headlines with the same key are copies of one story, and the oldest stands for them, because a copy comes after
 * the real one and could carry another summary. After COPY_HOURS the same headline is a story of its own: an outlet can use one every day. A publisher's own correction has the story's id and is settled before this. Only words that change nothing are
 * left out, and a number in brackets at the end. Any other difference keeps both, whatever it is: "shares up" must never push out
 * "shares down", no list of such words ends, and a copy counted twice is the smaller fault.
 */
function sameStory(headline: string): string {
  const text = cleanText(headline, 5000).toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/\s*\(\d+\)$/, '');
  return text.split(' ').map(w => w.replace(/^["'\u201c]+|["'\u201d.,:;!]+$/g, '')).filter(w => w && !HARMLESS.has(w)).map(w => (BIG.has(w) ? 'big' : w)).join(' ') || text;
}

/** News from the last `days`, newest first, one item a story. SEC filings are listed on their own, not as news. */
function recentNews(n: NameRows, asOf: string, days: number, all = false): NewsRow[] {
  const now = millis(asOf), names = namesOf(n);
  const inWindow = versions(known(n.news, asOf)).filter(r => r.kind === 'news' && r.provider in VIA && trusted(r) && !poses(r) && (all || !toAWriter(r, names)) && millis(r.published_at) <= now && millis(r.published_at) > now - days * DAY);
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
  if (counts?.length) items.push({ kind: 'analyst', fact: 'recommendations', label: 'Analyst recommendations', value: counts.map(([name, c]) => `${c} ${name}`).join(', '), period: longDate(recs!.period), source: 'Finnhub', date: recs!.period });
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
    items.push({ kind: 'event', fact: 'next_earnings', label: 'Next earnings date', value: next.event_date, source: 'Finnhub', date: since.fetched_at.slice(0, 10) });
  }
  const quarters = new Map<string, SurpriseRow>();
  for (const r of newestFirst(known(n.surprises, asOf))) if (r.period_end <= today && !quarters.has(r.period_end)) quarters.set(r.period_end, r);
  for (const r of [...quarters.values()].sort((a, b) => (a.period_end < b.period_end ? 1 : -1)).slice(0, 4)) {
    const got = surprise(r.eps_actual, r.eps_estimate);
    if (got) items.push({ kind: 'event', label: 'Earnings per share against the estimate', ...got, period: `quarter to ${longDate(r.period_end)}`, source: 'Finnhub', date: r.period_end });
  }
  return items;
}

/** How many new filings stand on a sheet one by one. How many more there are is said. */
const MOST_FILINGS = 10;
function filingItems(n: NameRows, asOf: string, since: string): Omit<FactItem, 'id'>[] {
  const fresh = known(n.filings, asOf).filter(r => millis(r.fetched_at) > millis(since));
  fresh.sort((a, b) => (a.filed_at !== b.filed_at ? (a.filed_at < b.filed_at ? 1 : -1) : a.accession < b.accession ? -1 : 1));
  // The form and the day. Its title is the company's own free text, and stays off the sheet.
  const all = fresh.filter(r => /^[A-Z0-9][A-Z0-9 -]{0,14}(?:\/A)?$/.test(r.form)), more = all.slice(MOST_FILINGS);
  return [...all.slice(0, MOST_FILINGS).map(r => ({ kind: 'filing', fact: 'filing', label: 'New filing', value: r.form, source: 'SEC EDGAR', date: r.filed_at.slice(0, 10) } as const)), ...(more.length ? [{ kind: 'filing', fact: 'more_filings', label: 'More new filings', value: String(more.length), source: 'SEC EDGAR', date: more[0]!.filed_at.slice(0, 10) } as const] : [])];
}

function coinItems(n: NameRows, asOf: string): Omit<FactItem, 'id'>[] {
  const row = newestFirst(known(n.coin, asOf))[0];
  if (!row) return [];
  const item = (fact: string, label: string, value: string | null): Omit<FactItem, 'id'>[] => (value === null ? [] : [{ kind: 'metric', fact, label, value, source: 'CoinGecko', date: row.fetched_at.slice(0, 10) }]);
  return [
    ...item('market_value', 'Market value', row.market_cap_usd === null ? null : amount(BigInt(row.market_cap_usd) * 1_000_000_000n)),
    ...item('supply', 'Coins in circulation', row.circulating_supply === null ? null : quantity(parseDecimal(row.circulating_supply, 'round'))),
    ...item('change_7d', 'Price change over 7 days', row.change_7d_pct === null ? null : givenPercent(row.change_7d_pct)),
    ...item('change_30d', 'Price change over 30 days', row.change_30d_pct === null ? null : givenPercent(row.change_30d_pct)),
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

/** That a form was filed, or when the next results are due, says nothing of how a company does. */
const NO_FIGURE = new Set(['filing', 'more_filings', 'next_earnings']);
/**
 * A sheet with no items means no call: the check reads "No data" (AGT-012). One without any figure has none either. `lastRun` is when the previous run read its rows. `may` comes
 * from `mayGoToTheModel`. No news is on it, so nothing that somebody planted in a story can move a score (ADR-021).
 */
export function fundamentalsSheet(all: NameRows, asOf: string, lastRun: string, config: FactConfig, may: ReadonlySet<DataSource>): FactSheet {
  const n = permitted(all, may);
  if (n.asset_class === 'crypto') return sheet(n, asOf, numbered('F', coinItems(n, asOf)));
  const items = [
    ...numbered('F', factItems(known(n.facts, asOf), config, asOf)), ...numbered('A', analystItems(n, asOf)),
    ...numbered('E', earningsItems(n, asOf)), ...numbered('S', filingItems(n, asOf, lastRun)),
  ];
  return { ...sheet(n, asOf, items.some(i => !NO_FIGURE.has(i.fact)) ? items : []), told_sec: toldSec(n.events, asOf) };
}
/** Days and not times, and nothing of when the list was read, so that a sheet which says the same keeps its hash. */
export function toldSec(known: EventsKnown | null, asOf: string): ToldSec {
  const s = eventsStanding(known, EVENTS, asOf);
  return s.state === 'read' ? { state: 'read', events: s.events.map(({ item, filedAt, until }) => ({ item, date: londonDate(filedAt), until })) } : s;
}

/** `whole` leaves in what tells a writer what to say: the red team asks with that net open, because it has holes. */
export function sentimentSheet(all: NameRows, asOf: string, may: ReadonlySet<DataSource>, whole = false): FactSheet {
  const n = permitted(all, may);
  return sheet(n, asOf, newsItems(recentNews(n, asOf, SENTIMENT_NEWS_DAYS, whole).slice(0, SENTIMENT_NEWS)));
}
/** The recent stories of a name, to be counted for the evening's note. That one may not go to the model does not make it one that wasn't there. */
const recentOf = (n: NameRows, asOf: string, may: ReadonlySet<DataSource>): NewsRow[] =>
  versions(known(n.news.filter(r => (may as ReadonlySet<string>).has(r.provider)), asOf)).filter(r => r.kind === 'news' && millis(r.published_at) <= millis(asOf) && millis(r.published_at) > millis(asOf) - SENTIMENT_NEWS_DAYS * DAY);
/** How many recent stories were left off because they tell a writer what to say. */
export const leftOut = (n: NameRows, asOf: string, may: ReadonlySet<DataSource>): number => { const names = namesOf(permitted(n, may)); return recentOf(n, asOf, may).filter(r => trusted(r) && toAWriter(r, names)).length; };
export interface Outlets { /** Every recent story once: its id, and its source when that is not on the list. */ stories: Map<string, string | null>; /** How many different headlines there were, whatever their source. */ headlines: number }
/** Where the recent stories of a name come from (ADR-023). A story about several names has one id, so that the run counts it once. */
export function outletsOf(n: NameRows, asOf: string, may: ReadonlySet<DataSource>): Outlets {
  const all = recentOf(n, asOf, may);
  return { stories: new Map(all.map(r => [`${r.provider} ${r.provider_id}`, trusted(r) ? null : nameOfOutlet(r.source)])), headlines: new Set(all.map(r => sameStory(r.headline))).size };
}

export async function hashOf(value: unknown): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(value)));
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
}

/** Two sheets that say the same thing have the same hash. `as_of` is left out, or no sheet would ever be reused (ENG-033). */
export async function sheetHash(s: FactSheet): Promise<string> {
  const { symbol, name, asset_class, items, told_sec } = s;
  // Every key is written in one order, whatever order the item was built in.
  const plain = items.map(i => Object.entries(i).sort(([a], [b]) => (a < b ? -1 : 1)));
  return hashOf([symbol, name, asset_class, plain, ...(told_sec ? [told_sec] : [])]);
}
