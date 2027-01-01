// What the hourly job and the scorecard read is the same however old the database is (docs/36-intelligence.md section 4). Every row is invented.
import { env } from 'cloudflare:workers';
import { expect, test } from 'vitest';
import { readingsJob } from '../src/intel/job-readings.ts';
import { readingsJudged } from '../src/intel/store-shadow.ts';
import { writeStories } from '../src/intel/store-stories.ts';

const db = env.DB, H = 3_600_000, D = 24 * H, NOW = Date.parse('2031-03-10T15:05:00.000Z'), NAMES = ['OA', 'OB', 'OC'], iso = (ms: number): string => new Date(ms).toISOString();
const insert = async (into: string, columns: string, rows: readonly object[]): Promise<void> => {
  for (let k = 0; k < rows.length; k += 2000) await db.prepare(`INSERT INTO ${into} (${columns}) SELECT ${columns.split(', ').map(c => `j.value ->> '${c}'`).join(', ')} FROM json_each(?1) j`).bind(JSON.stringify(rows.slice(k, k + 2000))).run();
};
/** Rows of every table that the engine fills, for the days from `first` to `last` before now. A company's earnings dates are the evening run's and are not here. */
async function fill(first: number, last: number): Promise<void> {
  const days = Array.from({ length: first - last }, (_, k) => NOW - (last + k + 1) * D), each = (row: (symbol: string, t: number) => object[]): object[] => NAMES.flatMap(s => days.flatMap(t => row(s, t)));
  const seen = (symbol: string, t: number, k: number) => ({ id: `${symbol}-${t}-${k}`, symbol, at: iso(t + k * 5 * H) });
  const site = { url: 'https://site.invalid/', site: 'site.invalid', owner_key: 'site.invalid', standing: 2, tone: 1 }, writ = each((s, t) => [0, 1, 2].map(k => ({ ...seen(s, t, k) })));
  await insert('intel_articles', 'id, url, site, owner_key, standing, title_key, sig, tone, seen_at, fetched_at', writ.map(a => { const { id, at } = a as { id: string; at: string }; return { ...site, id, url: `https://site.invalid/${id}`, title_key: id, sig: id, seen_at: at, fetched_at: at }; }));
  await insert('intel_mentions', 'article_id, symbol, confidence, state, why, seen_at', writ.map(a => { const { id, symbol, at } = a as { id: string; symbol: string; at: string }; return { article_id: id, symbol, confidence: 90, state: 'counts', why: 'x', seen_at: at }; }));
  await insert('intel_stories', 'id, symbol, event_type, direction, articles, sites, best_standing, tone, lead_url, lead_site, first_seen, last_seen, updated_at', each((s, t) => { const { id, at } = seen(s, t, 0); return [{ id: `${s}:${id}`, symbol: s, event_type: 'launch', direction: 1, articles: 1, sites: 1, best_standing: 2, tone: 1, lead_url: site.url, lead_site: site.site, first_seen: at, last_seen: at, updated_at: at }]; }));
  await insert('intel_counts', 'symbol, hour, stories, articles, sites, tone_sum, files', each((s, t) => Array.from({ length: 24 }, (_, k) => ({ symbol: s, hour: iso(Math.floor(t / H) * H + k * H), stories: 1, articles: 1, sites: 1, tone_sum: 1, files: 4 }))));
  await insert('intel_events', 'id, symbol, type, direction, weight, lasts_days, confidence, standing, source, ref, url, announced_at, fetched_at', each((s, t) => { const { id, at } = seen(s, t, 0); return [{ id, symbol: s, type: 'contract', direction: 1, weight: 2, lasts_days: 30, confidence: 100, standing: 'confirmed', source: 'sec', ref: id, url: site.url, announced_at: at, fetched_at: at }]; }));
  await insert('intel_insiders', 'id, symbol, accession, person_key, person, role, kind, code, planned, qty, price, value_cents, held_after, traded_on, filed_at, url, fetched_at', each((s, t) => { const { id, at } = seen(s, t, 0); return [{ id, symbol: s, accession: id, person_key: id, person: 'x', role: 'director', kind: 'sale', code: 'S', planned: 0, qty: '10', price: '100', value_cents: 100_000, held_after: '1000', traded_on: at.slice(0, 10), filed_at: at, url: site.url, fetched_at: at }]; }));
  await insert('bars_daily', 'symbol, session_date, open, high, low, close, volume, price_source, fetched_at', each((s, t) => [{ symbol: s, session_date: iso(t).slice(0, 10), open: '10', high: '10', low: '10', close: '10', volume: '1000', price_source: 'sip', fetched_at: iso(t + 7 * H) }]));
  await insert('intel_readings', 'id, subject, reading, value, freshness, parts, evidence, sum_version, as_of, created_at', each((s, t) => ['news', 'insiders', 'overall', 'risk'].flatMap(reading => [0, 6, 12].map(k => ({ id: `${s}:${reading}:${t + k * H}`, subject: s, reading, value: 20 + 3 * k, freshness: 'recent', parts: '[]', evidence: '[]', sum_version: 'x', as_of: iso(t + k * H), created_at: iso(t + k * H) })))));
  await insert('intel_fetches', 'id, source, slot, ok, started_at, finished_at', days.flatMap(t => Array.from({ length: 96 }, (_, k) => { const at = iso(t + k * H / 4); return { id: `gdelt:${at}`, source: 'gdelt', slot: at.replace(/\D/g, '').slice(0, 14), ok: 1, started_at: at, finished_at: at }; })));
  await insert('intel_macro', 'id, series, period, title, state, source, url, at, fetched_at', days.flatMap(t => [{ series: 'us_yield_10y', state: 'out', source: 'treasury', k: 0 }, ...Array.from({ length: 6 }, (_, k) => ({ series: 'us_cpi', state: 'due', source: 'bls', k }))].map(({ k, ...m }) => ({ ...m, id: `${m.state}${t}-${k}`, period: `${m.state}${t}-${k}`, title: 'x', url: site.url, at: iso(t + k * 7 * D), fetched_at: iso(t + H) }))));
  await insert('intel_moods', 'id, name, day, value, label, fetched_at', days.map(t => ({ id: `f${t}`, name: 'fear_greed', day: iso(t).slice(0, 10), value: 50, label: 'x', fetched_at: iso(t) })));
}
/** Adds up what each statement read, by D1's own figures. */
function metered(read: Map<string, number>): D1Database {
  const wrap = (sql: string, s: D1PreparedStatement): object => {
    const all = async () => { const r = await s.all(); read.set(sql, (read.get(sql) ?? 0) + r.meta.rows_read); return r; };
    return { inner: s, bind: (...x: unknown[]) => wrap(sql, s.bind(...x)), all, run: all, first: async (c?: string) => { const [r] = (await all()).results; return r === undefined ? null : c ? r[c] : r; } };
  };
  return { prepare: (sql: string) => wrap(sql, db.prepare(sql)), batch: (all: { inner: D1PreparedStatement }[]) => db.batch(all.map(s => s.inner)) } as unknown as D1Database;
}

test('an hour and the scorecard read as much with an old year behind them as without it', async () => {
  for (const s of NAMES) await db.prepare("INSERT INTO universe_members (id, universe_version, symbol, name, asset_class, grp, sector, rank, qty_step, valid_from) VALUES (?1, 'v1', ?1, ?1, 'us_equity', 'us', 'Energy', 1, '0.001', '2027-01-01')").bind(s).run();
  const hour = async (at: string): Promise<Map<string, number>> => { const read = new Map<string, number>(), counted = metered(read); await writeStories(counted, at); await readingsJob({ DB: counted }, at); await readingsJudged(counted, at); return read; };
  await fill(120, 0);
  await hour(iso(NOW));
  const young = await hour(iso(NOW + H));
  await fill(1600, 1235); // before the oldest thing that any reading looks back to
  const old = await hour(iso(NOW + 2 * H));
  expect([...old].filter(([sql, n]) => n > 1.1 * (young.get(sql) ?? 0) + 20).map(([sql, n]) => `${young.get(sql)} to ${n}: ${sql.slice(0, 200)}`)).toEqual([]);
}, 120_000);
