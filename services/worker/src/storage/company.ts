// Filings, facts, events and coin figures: append-only, read as of a moment (DAT-003, DAT-022, DAT-031, DAT-040, DAT-043).
import type { CoinFigures, Earnings, EventForm, Fact, Filing, NewsItem, Recommendations, Release, Stored, Surprise } from '../providers/types.ts';
import { COINGECKO } from '@pentad/shared/credits';
import { mayGoToTheModel } from '../agents/sources.ts';
import type { Env } from '../env.ts';
import { instant } from './asof.ts';
import { ulid } from './ids.ts';
import { countLost, distinct, noteSlow, writeRows, type Written } from './write.ts';

/** `key` says which thing a row is about, `values` what is said about it: column name to the row's own field name. */
interface Table { name: string; key: Record<string, string>; values: Record<string, string>; /** The key can stand in the table once, whatever is said about it. */ once?: boolean }

const FILINGS: Table = { name: 'sec_filings', key: { accession: 'accession' }, values: { symbol: 'symbol', cik: 'cik', form: 'form', filed_at: 'filedAt', period: 'period', title: 'title', url: 'url', items: 'items' }, once: true };
const FACTS: Table = {
  name: 'company_facts', key: { symbol: 'symbol', fact_key: 'key', taxonomy: 'taxonomy', tag: 'tag', unit: 'unit', period_start: 'periodStart', period_end: 'periodEnd', accession: 'accession' },
  values: { value: 'value', fiscal_period: 'fiscalPeriod', form: 'form', filed_at: 'filedAt' },
};
const EARNINGS: Table = { name: 'earnings_events', key: { symbol: 'symbol', event_date: 'date' }, values: { hour: 'hour', eps_estimate: 'epsEstimate', eps_actual: 'epsActual', revenue_estimate: 'revenueEstimate', revenue_actual: 'revenueActual' } };
const RECOMMENDATIONS: Table = { name: 'analyst_recs', key: { symbol: 'symbol', period: 'period' }, values: { strong_buy: 'strongBuy', buy: 'buy', hold: 'hold', sell: 'sell', strong_sell: 'strongSell' } };
const COINS: Table = { name: 'coin_stats', key: { symbol: 'symbol' }, values: { market_cap_usd: 'marketCapUsd', circulating_supply: 'supply', change_7d_pct: 'change7d', change_30d_pct: 'change30d' } };
const RELEASES: Table = { name: 'economic_events', key: { event_key: 'key', event_date: 'date' }, values: { title: 'title', time_london: 'timeLondon', source: 'source' } };

/** Adds each row that differs from the newest one about the same thing; every row with `every`. */
async function addChanged(db: D1Database, { name, key, values, once = false }: Table, rows: readonly Stored[], every = false): Promise<Written> {
  const all = Object.entries({ id: 'id', ...key, ...values, raw_id: 'rawId', fetched_at: 'fetchedAt' });
  const same = (columns: Record<string, string>, alias: string): string => Object.entries(columns).map(([column, field]) => `${alias}.${column} IS j.value ->> '${field}'`).join(' AND ');
  const withIds = rows.map(r => ({ ...r, id: ulid(Date.parse(r.fetchedAt)) }));
  const wanted = once ? distinct(withIds, r => JSON.stringify(Object.values(key).map(field => (r as unknown as Record<string, unknown>)[field]))) : withIds;
  const added = await writeRows(db, `INSERT OR IGNORE INTO ${name} (${all.map(([column]) => column).join(', ')}) SELECT ${all.map(([, field]) => `j.value ->> '${field}'`).join(', ')} FROM json_each(?1) j
    WHERE ${once ? `NOT EXISTS (SELECT 1 FROM ${name} k WHERE ${same(key, 'k')}) AND ` : ''}(${every ? '1 OR ' : ''}NOT EXISTS (SELECT 1 FROM ${name} b WHERE ${same(key, 'b')} AND ${same(values, 'b')} AND b.fetched_at = (SELECT MAX(v.fetched_at) FROM ${name} v WHERE ${same(key, 'v')})))`, wanted);
  return { added, lost: await countLost(db, `SELECT COUNT(*) AS n FROM json_each(?1) j WHERE NOT EXISTS (SELECT 1 FROM ${name} b WHERE ${same(key, 'b')} AND ${same(values, 'b')})`, withIds) };
}

export const addFilings = (db: D1Database, rows: readonly (Filing & Stored)[]): Promise<Written> => addChanged(db, FILINGS, rows);
/**
 * That SEC gave a company's list, also when nothing in it was new. `files` stays only when each of its 8-Ks (`events`) stands here with these
 * numbers and is found under this name. Otherwise it is null, "not known", and that takes the place of what an earlier answer said.
 */
export async function addFilingRead(db: D1Database, symbol: string, files: EventForm | null, { rawId, fetchedAt }: Stored, events: readonly Filing[] = []): Promise<void> {
  await db.prepare(`INSERT INTO list_reads (id, list, symbol, files, raw_id, fetched_at) SELECT ?1, 'filings', ?2, CASE WHEN EXISTS (SELECT 1 FROM json_each(?6) j
    WHERE NOT EXISTS (SELECT 1 FROM sec_filings f WHERE f.accession = j.value ->> 'accession' AND f.cik = j.value ->> 'cik' AND f.items = j.value ->> 'items')
      OR NOT EXISTS (SELECT 1 FROM sec_filings o WHERE o.symbol = ?2 AND o.cik = j.value ->> 'cik')) THEN NULL ELSE ?3 END, ?4, ?5`).bind(ulid(Date.parse(fetchedAt)), symbol, files, rawId, fetchedAt, JSON.stringify(events)).run();
}

/**
 * What a company has told the SEC of its events (ADR-024). `files` is null when that is not known: the newest answer could not be read whole. `items`
 * is null for an 8-K whose numbers are not known.
 */
export interface CompanyEvents { files: EventForm | null; readAt: string; filings: { accession: string; form: string; items: string[] | null; filedAt: string }[] }
/**
 * By name, as of a moment: the newest answer about its list, and its 8-Ks filed since `since`, amended ones too. A name whose list was never had is not there.
 * The 8-Ks are the company's, by its id: a share that was renamed has its older ones under the old name.
 */
export async function eventFilingsAsOf(db: D1Database, symbols: readonly string[], since: string, asOf: string): Promise<Map<string, CompanyEvents>> {
  const names = JSON.stringify(symbols), at = instant(asOf);
  const reads = await read<{ symbol: string; files: EventForm | null; readAt: string }>(db, `SELECT t.symbol, t.files, t.fetched_at AS readAt FROM list_reads t WHERE t.list = 'filings' AND ${NAMES}
    AND t.rowid = (SELECT v.rowid FROM list_reads v WHERE v.list = 'filings' AND v.symbol = t.symbol AND v.fetched_at <= ?2 ORDER BY v.fetched_at DESC, v.rowid DESC LIMIT 1)`, names, at);
  const filings = await read<{ symbol: string; accession: string; form: string; items: string | null; filedAt: string }>(db, `SELECT o.symbol, t.accession, t.form, t.items, t.filed_at AS filedAt
    FROM (SELECT DISTINCT t.symbol, t.cik FROM sec_filings t WHERE ${NAMES} AND t.fetched_at <= ?3) o JOIN sec_filings t ON t.cik = o.cik WHERE t.form IN ('8-K','8-K/A') AND t.filed_at >= ?2 AND t.fetched_at <= ?3 ORDER BY t.filed_at DESC, t.accession`, names, instant(since), at);
  return new Map(reads.map(r => [r.symbol, { files: r.files, readAt: r.readAt, filings: filings.filter(f => f.symbol === r.symbol).map(({ accession, form, items, filedAt }) => ({ accession, form, items: items === null ? null : items.split(','), filedAt })) }]));
}
export const addFacts = (db: D1Database, rows: readonly (Fact & Stored)[]): Promise<Written> => addChanged(db, FACTS, rows);
const DAY = 86_400_000;
/** An answer that does not change is stored again after this long, and one older than KEEP_DAYS is not believed any more. */
const REPEAT_DAYS = 6, KEEP_DAYS = 9;
/**
 * A name's dates are kept as one answer: when any of them changes, all of them are stored again together. A reader takes the
 * newest answer whole, so a date that was dropped is gone and one that did not change is still there. A name that
 * vanished from the calendar brings no answer at all: its last one runs out.
 */
export async function addEarnings(db: D1Database, rows: readonly (Earnings & Stored)[]): Promise<Written> {
  const words = (e: Earnings): string => JSON.stringify([e.date, e.hour, e.epsEstimate, e.epsActual, e.revenueEstimate, e.revenueActual]);
  const answers = (all: readonly Earnings[]): Map<string, string[]> => { const by = new Map<string, string[]>(); for (const e of all) by.set(e.symbol, [...(by.get(e.symbol) ?? []), words(e)].sort()); return by; };
  const once = [...new Map(rows.map(e => [`${e.symbol} ${e.date}`, e])).values()]; // the same date twice in one answer: the last one
  const now = answers(once), before = await read<Earnings & { fetchedAt: string }>(db, `SELECT ${EARNINGS_FIELDS} FROM earnings_events t WHERE ${NAMES} AND t.fetched_at = (SELECT MAX(v.fetched_at) FROM earnings_events v WHERE v.symbol = t.symbol)`, JSON.stringify([...now.keys()])), was = answers(before);
  const old = new Set(before.filter(e => rows[0] && Date.parse(rows[0].fetchedAt) - Date.parse(e.fetchedAt) >= REPEAT_DAYS * DAY).map(e => e.symbol));
  return addChanged(db, EARNINGS, once.filter(e => old.has(e.symbol) || JSON.stringify(now.get(e.symbol)) !== JSON.stringify(was.get(e.symbol))), true);
}
export const addRecommendations = (db: D1Database, rows: readonly (Recommendations & Stored)[]): Promise<Written> => addChanged(db, RECOMMENDATIONS, rows);
export const addCoinFigures = (db: D1Database, rows: readonly (CoinFigures & Stored)[]): Promise<Written> => addChanged(db, COINS, rows);
/** The days ahead of a release are one answer, stored whole each time: the Calendar reads the newest one, so a day that moved is gone. */
export const addReleases = (db: D1Database, rows: readonly (Release & Stored)[]): Promise<Written> => addChanged(db, RELEASES, rows.map(r => ({ ...r, source: 'fred' })), true);
/** When each release was last heard of. */
export const releasesHeard = async (db: D1Database): Promise<Map<string, string>> =>
  new Map((await db.prepare('SELECT event_key AS key, MAX(fetched_at) AS at FROM economic_events GROUP BY event_key').all<{ key: string; at: string }>()).results.map(r => [r.key, r.at]));

/** The days ahead of each release, as it was last heard of. */
export const releasesAhead = (db: D1Database, today: string): Promise<{ key: string; date: string; clock: string | null; fetchedAt: string }[]> =>
  read(db, 'SELECT DISTINCT t.event_key AS key, t.event_date AS date, t.time_london AS clock, t.fetched_at AS fetchedAt FROM economic_events t WHERE t.event_date >= ?1 AND t.fetched_at = (SELECT MAX(v.fetched_at) FROM economic_events v WHERE v.event_key = t.event_key) ORDER BY t.event_date', today);

/** Reported and expected earnings per share are kept as facts, under Finnhub's name and not SEC's. */
export const surpriseFacts = (rows: readonly (Surprise & Stored)[]): (Fact & Stored)[] => rows.flatMap(({ symbol, period, epsActual, epsEstimate, rawId, fetchedAt }) =>
  ([['eps_reported', epsActual], ['eps_expected', epsEstimate]] as const).flatMap(([key, value]) => (value === null ? [] : [{
    symbol, key, taxonomy: 'finnhub', tag: key, unit: 'per share', value, periodStart: null, periodEnd: period, fiscalPeriod: null, form: null, filedAt: fetchedAt.slice(0, 10), accession: null, rawId, fetchedAt,
  }])));

/** A filing as a news item, with its form as the kind (DAT-022). `company` is the name in the universe. */
export const filingNews = (f: Filing & Stored, company: string): NewsItem & Stored => ({
  provider: 'sec', providerId: f.accession, kind: f.form, headline: `${company} filed a form ${f.form} with the SEC`, summary: f.title === f.form ? null : f.title, source: 'SEC EDGAR', author: null,
  url: f.url, imageUrl: null, publishedAt: f.filedAt, updatedAt: null, symbols: [f.symbol], rawId: f.rawId, fetchedAt: f.fetchedAt,
});

async function read<T>(db: D1Database, sql: string, ...values: unknown[]): Promise<T[]> {
  const { results, meta } = await db.prepare(sql).bind(...values).all<T>();
  noteSlow(sql, meta.duration);
  return results;
}
/** The columns of an earnings date, as the rest of the code calls them. */
const EARNINGS_FIELDS = 't.symbol, t.event_date AS date, t.hour, t.eps_estimate AS epsEstimate, t.eps_actual AS epsActual, t.revenue_estimate AS revenueEstimate, t.revenue_actual AS revenueActual, t.fetched_at AS fetchedAt';
const NAMES = 't.symbol IN (SELECT value FROM json_each(?1))';
const newest = (table: string, on: string, asOf: string): string => `t.fetched_at = (SELECT MAX(v.fetched_at) FROM ${table} v WHERE v.symbol = t.symbol${on} AND v.fetched_at <= ${asOf})`;

export type StoredFact = Fact & { fetchedAt: string };
/** One figure for each name, fact, unit and period: the one filed last among those we had by `asOf`, so a restated figure replaces the first. */
export const factsAsOf = (db: D1Database, symbols: readonly string[], asOf: string): Promise<StoredFact[]> => read(db, `SELECT symbol, fact_key AS key, taxonomy, tag, unit, value, period_start AS periodStart, period_end AS periodEnd, fiscal_period AS fiscalPeriod, form, filed_at AS filedAt, accession, fetched_at AS fetchedAt
  FROM (SELECT *, ROW_NUMBER() OVER (PARTITION BY symbol, fact_key, unit, period_start, period_end ORDER BY filed_at DESC, fetched_at DESC, id DESC) AS place FROM company_facts WHERE symbol IN (SELECT value FROM json_each(?1)) AND fetched_at <= ?2)
  WHERE place = 1 ORDER BY symbol, fact_key, period_end DESC, period_start DESC`, JSON.stringify(symbols), instant(asOf));

export type StoredFiling = Pick<Filing, 'symbol' | 'accession' | 'form' | 'filedAt' | 'period' | 'url'> & { fetchedAt: string };
/** An amended 8-K is kept for its numbers alone. */
export const filingsAsOf = (db: D1Database, symbols: readonly string[], since: string, asOf: string): Promise<StoredFiling[]> =>
  read(db, `SELECT t.symbol, t.accession, t.form, t.filed_at AS filedAt, t.period, t.url, t.fetched_at AS fetchedAt FROM sec_filings t WHERE ${NAMES} AND t.form <> '8-K/A' AND t.filed_at >= ?2 AND t.fetched_at <= ?3 ORDER BY t.filed_at DESC, t.accession`, JSON.stringify(symbols), instant(since), instant(asOf));

/** Each name's next earnings date on or after `today`, as last heard by `asOf`. */
export const nextEarningsAsOf = (db: D1Database, symbols: readonly string[], today: string, asOf: string): Promise<(Earnings & { fetchedAt: string })[]> =>
  read(db, `SELECT ${EARNINGS_FIELDS}
    FROM earnings_events t WHERE ${NAMES} AND t.event_date >= ?2 AND t.fetched_at >= ?4 AND ${newest('earnings_events', '', '?3')}
      AND NOT EXISTS (SELECT 1 FROM earnings_events n WHERE n.symbol = t.symbol AND n.fetched_at = t.fetched_at AND n.event_date >= ?2 AND n.event_date < t.event_date) ORDER BY t.event_date, t.symbol`, JSON.stringify(symbols), today, instant(asOf), new Date(Date.parse(instant(asOf)) - KEEP_DAYS * DAY).toISOString());

/** Each name's counts for its latest month. */
export const recommendationsAsOf = (db: D1Database, symbols: readonly string[], asOf: string): Promise<(Recommendations & { fetchedAt: string })[]> =>
  read(db, `SELECT t.symbol, t.period, t.strong_buy AS strongBuy, t.buy, t.hold, t.sell, t.strong_sell AS strongSell, t.fetched_at AS fetchedAt FROM analyst_recs t
    WHERE ${NAMES} AND t.period = (SELECT MAX(p.period) FROM analyst_recs p WHERE p.symbol = t.symbol AND p.fetched_at <= ?2) AND ${newest('analyst_recs', ' AND v.period = t.period', '?2')} ORDER BY t.symbol`, JSON.stringify(symbols), instant(asOf));

export const coinFiguresAsOf = (db: D1Database, symbols: readonly string[], asOf: string): Promise<(CoinFigures & { fetchedAt: string })[]> =>
  read(db, `SELECT t.symbol, t.market_cap_usd AS marketCapUsd, t.circulating_supply AS supply, t.change_7d_pct AS change7d, t.change_30d_pct AS change30d, t.fetched_at AS fetchedAt FROM coin_stats t WHERE ${NAMES} AND ${newest('coin_stats', '', '?2')} ORDER BY t.symbol`, JSON.stringify(symbols), instant(asOf));

/**
 * CoinGecko's credit, when what an agent wrote of one of these names may hold a figure of it (DAT-043): its data may go to the model, and
 * there is some of a coin among them. The sheets ask no more than that either, however old it is. For shares nothing is read.
 */
export async function coinCredit(env: Pick<Env, 'DB' | 'DATA_SOURCE'>, symbols: readonly string[], asOf: string): Promise<typeof COINGECKO | null> {
  const coins = symbols.filter(s => s.includes('/'));
  if (!coins.length || !mayGoToTheModel(env.DATA_SOURCE).has('coingecko')) return null;
  return (await coinFiguresAsOf(env.DB, coins, asOf)).length ? COINGECKO : null;
}

/** The 8-Ks and 6-Ks filed since then that the evening run has stored, for the Intelligence Engine to open (docs/36-intelligence.md). */
export const eventsStored = (db: D1Database, since: string): Promise<{ cik: string; accession: string; form: '8-K' | '6-K'; amended: boolean; filedAt: string; items: string | null }[]> =>
  read<{ cik: string; accession: string; form: string; filedAt: string; items: string | null }>(db, "SELECT DISTINCT t.cik, t.accession, t.form, t.filed_at AS filedAt, t.items FROM sec_filings t WHERE t.form IN ('8-K', '8-K/A', '6-K') AND t.filed_at >= ?1 ORDER BY t.filed_at, t.accession", instant(since))
    .then(all => all.map(f => ({ ...f, cik: f.cik.padStart(10, '0'), form: f.form.startsWith('8-K') ? '8-K' : '6-K', amended: f.form.endsWith('/A') })));

/** The company ids we have learned from filings, by name. */
export async function companyIds(db: D1Database, symbols: readonly string[]): Promise<Map<string, string>> {
  return new Map((await read<{ symbol: string; cik: string }>(db, `SELECT t.symbol, MAX(t.cik) AS cik FROM sec_filings t WHERE ${NAMES} GROUP BY t.symbol ORDER BY t.symbol`, JSON.stringify(symbols))).map(r => [r.symbol, r.cik]));
}
