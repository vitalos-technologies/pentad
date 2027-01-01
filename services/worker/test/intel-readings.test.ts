// INT-030, INT-031, INT-033 on the local database: what the hourly job keeps, what it opens and closes, and what it costs. Every row is invented.
import { env } from 'cloudflare:workers';
import { beforeEach, expect, test } from 'vitest';
import { readingsJob } from '../src/intel/job-readings.ts';

const db = env.DB, H = 3_600_000, D = 24 * H;
/** Each test has a month of its own, because what the engine keeps can't be deleted. */
let month = 0, base = 0, ids = 0;
beforeEach(async () => {
  base = Date.UTC(2027, ++month * 3, 10, 15);
  await db.batch(['universe_members', 'bars_daily'].map(t => db.prepare(`DELETE FROM ${t}`)));
  await db.prepare("UPDATE intel_findings SET closed_at = 'x', closed_why = 'another test' WHERE closed_at IS NULL").run();
});
const at = (hours: number): string => new Date(base - hours * H).toISOString();
const insert = (sql: string, rows: readonly object[]) => Promise.all(Array.from({ length: Math.ceil(rows.length / 2000) }, (_, k) => db.prepare(`${sql} FROM json_each(?1) j`).bind(JSON.stringify(rows.slice(k * 2000, (k + 1) * 2000))).run()));
const v = (...names: string[]): string => names.map(n => `j.value ->> '${n}'`).join(', ');
const member = (symbol: string, sector: string | null = 'Energy', assetClass = 'us_equity') => db.prepare("INSERT INTO universe_members (id, universe_version, symbol, name, asset_class, grp, sector, rank, qty_step, valid_from) VALUES (?1, 'v1', ?1, ?1, ?2, IIF(?2 = 'crypto', 'crypto', 'us'), ?3, 1, '0.001', '2027-01-01')").bind(symbol, assetClass, sector).run();
const stories = (symbol: string, n: number, type: string, direction: number, hours: number, sites = 3) => insert(`INSERT INTO intel_stories (id, symbol, event_type, direction, articles, sites, best_standing, tone, lead_url, lead_site, first_seen, last_seen, updated_at) SELECT ${v('id', 'symbol', 'type', 'direction', 'sites', 'sites')}, 2, 1, 'https://site.invalid/', 'site.invalid', ${v('seen', 'seen', 'seen')}`,
  Array.from({ length: n }, () => ({ id: `s${++ids}`, symbol, type, direction, sites, seen: at(hours) })));
const event = (symbol: string, type: string, direction: number, hours: number, fetched = hours, lasts = 30) => insert(`INSERT INTO intel_events (id, symbol, type, direction, weight, lasts_days, confidence, standing, source, ref, url, announced_at, fetched_at) SELECT ${v('id', 'symbol', 'type', 'direction')}, 2, ${v('lasts')}, 100, 'confirmed', 'sec', ${v('id')}, 'https://www.sec.gov/', ${v('seen', 'fetched')}`, [{ id: `e${++ids}`, symbol, type, direction, lasts, seen: at(hours), fetched: at(fetched) }]);
const kept = async (subject: string, asOf?: string) => (await db.prepare(`SELECT reading, value, level, direction, freshness, why, parts, evidence, as_of FROM intel_readings WHERE subject = ?1 AND (?2 IS NULL OR as_of = ?2) ORDER BY reading, as_of`).bind(subject, asOf ?? null).all<{ reading: string; value: number | null; level: string | null; direction: string | null; freshness: string; why: string | null; parts: string; evidence: string; as_of: string }>()).results;
const findings = async (subject: string) => (await db.prepare('SELECT kind, level, strength, body, opened_at, changed_at, closed_at, closed_why FROM intel_findings WHERE subject = ? ORDER BY kind, opened_at').bind(subject).all<{ kind: string; level: string; body: string; opened_at: string; changed_at: string; closed_at: string | null; closed_why: string | null }>()).results;

/** The news of every quarter of an hour of so many hours, from `ago` hours before the start on, was read. */
const read = (hours: number, ago = hours) => insert(`INSERT INTO intel_fetches (id, source, slot, ok, started_at, finished_at) SELECT 'gdelt:' || (${v('slot')}), 'gdelt', ${v('slot')}, 1, ${v('at', 'at')}`, Array.from({ length: hours * 4 }, (_, k) => new Date(base - (ago - k / 4) * H).toISOString()).map(x => ({ slot: x.replace(/\D/g, '').slice(0, 14), at: x })));

test('a row only where a reading says something new, and one a name each London day', async () => {
  for (const s of ['KA', 'KB', 'KC', 'KD']) await member(s, 'Chemicals');
  await stories('KA', 4, 'contract', 1, 2);
  await readingsJob(env, at(0));
  const first = await kept('KA');
  expect(first.map(r => r.reading)).toEqual(['confidence', 'events', 'insiders', 'macro', 'momentum', 'news', 'opportunity', 'overall', 'reaction', 'risk', 'sector']);
  expect(first.find(r => r.reading === 'overall')).toMatchObject({ value: 80, level: 'very good', freshness: 'recent', why: null });
  expect(JSON.parse(first.find(r => r.reading === 'news')!.parts)[0]).toEqual({ label: 'Stories in 3 days', value: '4' });
  expect(JSON.parse(first.find(r => r.reading === 'news')!.evidence)[0]).toEqual({ kind: 'story', id: expect.stringMatching(/^s\d+$/) });
  // Nothing about a name is no reading with its reason, and never zero.
  expect((await kept('KB')).filter(r => r.reading !== 'macro').map(r => [r.value, r.why === null])).toEqual(Array.from({ length: 10 }, () => [null, false]));
  expect((await kept('sector:Chemicals', at(0))).map(r => r.reading)).toEqual(['macro', 'sector']);
  // The same hour again, and the hour after, keep nothing.
  expect((await readingsJob(env, at(0))).items).toBe(0);
  expect((await readingsJob(env, at(-1))).items).toBe(0);
  // The next London day begins at midnight in London and not at UTC's.
  const next = await readingsJob(env, at(-9));
  expect(next.items).toBe(6); // one of each of the four names, the sector and the market
  expect((await kept('KA', at(-9))).map(r => r.reading)).toEqual(['overall']);
  // A slot that comes late leaves everything as the later one had it.
  expect((await readingsJob(env, at(-5))).note).toBe('a later hour has been worked out');
});

test('what was read later than its own time is not in an hour (INT-030)', async () => {
  for (const s of ['LA', 'LB']) await member(s);
  await event('LA', 'contract', 1, 5); await event('LB', 'contract', 1, 5); await event('LB', 'recall', -1, 4, -1);
  await insert(`INSERT INTO bars_daily (symbol, session_date, open, high, low, close, volume, price_source, fetched_at) SELECT ${v('symbol', 'day')}, '10', '10', '10', ${v('close')}, '5', 'sip', ${v('fetched')}`, [{ symbol: 'LB', day: at(0).slice(0, 10), close: '1', fetched: at(0) }]);
  await readingsJob(env, at(0));
  const of = async (s: string) => (await kept(s, at(0))).map(r => ({ ...r, parts: null, evidence: null }));
  expect(await of('LB')).toEqual(await of('LA'));
  await readingsJob(env, at(-2));
  expect((await kept('LB', at(-2))).some(r => r.reading === 'risk' && r.level === 'moderate')).toBe(true);
});

test('a risk opens, gets worse, and closes with a reason after a day without it (INT-033)', async () => {
  await member('RA');
  await event('RA', 'lawsuit', -1, 1, 1, 2);
  expect((await readingsJob(env, at(0))).changed).toEqual({ opened: 1, changed: 0, closed: 0 });
  const [open] = await findings('RA');
  expect(open).toMatchObject({ kind: 'risk', level: 'moderate', opened_at: at(0), changed_at: at(0), closed_at: null });
  expect(JSON.parse(open!.body)).toEqual({ changed: 'New: a regulator or a court is involved.', matters: expect.any(String), triggers: ['A regulator or a court is involved'], evidence: [{ kind: 'event', id: expect.any(String) }], against: [expect.any(String)], ahead: [], risks: [], ends: expect.any(String) });
  await event('RA', 'accounting', -1, 0, 0, 2);
  await readingsJob(env, at(-1)); await readingsJob(env, at(-1));
  expect(await findings('RA')).toMatchObject([{ level: 'high', opened_at: at(0), changed_at: at(-1) }]);
  // Both are over after two days. For a day more it stays open: something that comes and goes is one finding.
  await readingsJob(env, at(-49));
  expect(await findings('RA')).toMatchObject([{ closed_at: null }]);
  await readingsJob(env, at(-73));
  expect(await findings('RA'), 'nobody knows while the news was not read').toMatchObject([{ closed_at: null }]);
  await read(72, 0);
  await readingsJob(env, at(-74));
  expect(await findings('RA')).toMatchObject([{ closed_at: at(-74), closed_why: 'There is no more news, filing or trade to judge it by.' }]);
  // It can come back, as one of its own.
  await event('RA', 'lawsuit', -1, -75);
  await readingsJob(env, at(-76));
  expect(await findings('RA')).toHaveLength(2);
});

test('a name without news says whether its news was read, and says so anew when that changes (INT-031)', async () => {
  await member('NA');
  const why = async (hours: number) => (await kept('NA', at(hours))).find(r => r.reading === 'news')?.why;
  await readingsJob(env, at(80));
  expect(await why(80)).toBe('The news of the last 3 days was not read.');
  await read(72);
  await readingsJob(env, at(48));
  expect(await why(48)).toBe('No stories in the 24 of the last 72 hours that were read.');
  await readingsJob(env, at(0));
  expect(await why(0)).toBe('No stories in 3 days.');
  expect((await kept('NA')).filter(r => r.reading === 'news').every(r => r.value === null && r.freshness === 'unavailable')).toBe(true);
});

test('a name that left the list keeps nothing open', async () => {
  await member('GA'); await member('GB');
  await event('GA', 'lawsuit', -1, 1);
  await readingsJob(env, at(0));
  await db.prepare("DELETE FROM universe_members WHERE symbol = 'GA'").run();
  expect((await readingsJob(env, at(-1))).changed.closed).toBe(1);
  expect(await findings('GA')).toMatchObject([{ closed_why: 'It has left the list of names.' }]);
});

/** Counts what D1 would bill, by its own figures. */
function metered(of: D1Database): { db: D1Database; rows: { read: number; written: number } } {
  const rows = { read: 0, written: 0 }, add = <T extends { meta: D1Meta }>(r: T): T => { rows.read += r.meta.rows_read; rows.written += r.meta.rows_written; return r; }, inner = new WeakMap<object, D1PreparedStatement>();
  const wrap = (s: D1PreparedStatement): D1PreparedStatement => {
    const w = { bind: (...x: unknown[]) => wrap(s.bind(...x)), all: async () => add(await s.all()), run: async () => add(await s.run()), first: async (c?: string) => { const [r] = add(await s.all()).results; return r === undefined ? null : c ? r[c] : r; } } as unknown as D1PreparedStatement;
    inner.set(w, s);
    return w;
  };
  return { rows, db: { prepare: (sql: string) => wrap(of.prepare(sql)), batch: async (all: D1PreparedStatement[]) => (await of.batch(all.map(s => inner.get(s)!))).map(add) } as unknown as D1Database };
}

/** One hour of a list as long as `names`, with a month of hours, 80 sessions and three years of insider trades behind each. */
async function measure(names: number): Promise<Record<'first' | 'quiet' | 'busy', { read: number; written: number }>> {
  const symbols = Array.from({ length: names }, (_, k) => `M${k}`), sectors = ['Energy', 'Health', 'Finance', 'Technology', 'Industry'];
  for (const [k, s] of symbols.entries()) await member(s, sectors[k % 5]);
  await insert(`INSERT INTO intel_counts (symbol, hour, stories, articles, sites, tone_sum, files) SELECT ${v('symbol', 'hour', 'n', 'n', 'n', 'n')}, 4`, symbols.flatMap(symbol => Array.from({ length: 32 * 24 }, (_, k) => ({ symbol, hour: at(k + 1), n: k % 6 ? 0 : 1 }))));
  await insert(`INSERT INTO bars_daily (symbol, session_date, open, high, low, close, volume, price_source, fetched_at) SELECT ${v('symbol', 'day', 'p', 'p', 'p', 'p')}, '1000', 'sip', ${v('day')} || 'T22:00:00.000Z'`, symbols.flatMap(symbol => Array.from({ length: 115 }, (_, k) => new Date(base - (k + 1) * D)).filter(x => x.getUTCDay() % 6 !== 0).map((x, k) => ({ symbol, day: x.toISOString().slice(0, 10), p: String(100 + (k % 2)) }))));
  await insert(`INSERT INTO intel_insiders (id, symbol, accession, person_key, person, role, kind, code, planned, qty, price, value_cents, held_after, traded_on, filed_at, url, fetched_at) SELECT ${v('id', 'symbol', 'id', 'id')}, 'x', 'director', 'sale', 'S', 0, '10', '100', 100000, '1000', ${v('day', 'at')}, 'https://www.sec.gov/', ${v('at')}`,
    symbols.flatMap(symbol => Array.from({ length: 300 }, (_, k) => ({ id: `i${++ids}`, symbol, day: at(24 * (k * 4 + 2)).slice(0, 10), at: at(24 * (k * 4 + 1)) }))));
  for (const s of symbols) { await stories(s, 20, 'launch', 1, 30, 2); await stories(s, 10, 'recall', -1, 20, 2); await event(s, 'contract', 1, 48); }
  const { db: counted, rows } = metered(db), go = async (hour: string) => { const was = { ...rows }; await readingsJob({ DB: counted }, hour); return { read: rows.read - was.read, written: rows.written - was.written }; };
  const first = await go(at(0)), quiet = await go(at(-1));
  for (const s of symbols) await stories(s, 2, 'recall', -1, -1.5, 4);
  return { first, quiet, busy: await go(at(-2)) };
}
// With 150 names, on 31 December 2026: 202,000 rows read in an hour, and 600 written in a quiet one, 3,800 in a busy one and 7,600 in the first.
test('an hour reads and writes little for each name, and a quiet one writes nothing', async () => {
  const NAMES = 6, { quiet, busy } = await measure(NAMES);
  expect(quiet.read / NAMES).toBeLessThan(3000);
  expect(quiet.written).toBeLessThan(10 * NAMES); // the names' news has just gone from one freshness to the next
  expect(busy.written / NAMES).toBeLessThan(80);
}, 120_000);
