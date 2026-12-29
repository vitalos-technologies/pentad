// SCR-001 to SCR-004 on the local database. The corrections themselves are tested in packages/core.
import { env } from 'cloudflare:workers';
import { beforeEach, expect, test } from 'vitest';
import { latestLine, lineStep, startSegment } from '../../src/pipeline/line.ts';
import type { Run } from '../../src/pipeline/run.ts';

const db = env.DB;
let n = 0, account = '';
beforeEach(() => { account = `LINE${++n}`; });
const insert = (table: string, row: Record<string, string | number | null>): Promise<unknown> =>
  db.prepare(`INSERT INTO ${table} (${Object.keys(row).join(', ')}) VALUES (${Object.keys(row).map(() => '?').join(', ')})`).bind(...Object.values(row)).run();
const on = (day: string): Run => ({ runId: `${account}:${day}`, accountId: account, londonDate: day, asOf: `${day}T21:40:00.000Z`, usSession: day, coinSession: new Date(Date.parse(day) - 86_400_000).toISOString().slice(0, 10), universeVersion: 'v1' });
/** The account at a close: so much cash, and shares of one name. */
const close = (day: string, cash: number, symbol = '', qty = 0, price = 0): Promise<unknown> => insert('equity_snapshots', {
  id: `${account}:${day}`, account_id: account, taken_at: `${day}T21:01:00Z`, session_date: day, reason: 'close', value_cents: (cash + qty * price) * 100, cash_cents: cash * 100, invested_cents: qty * price * 100,
  positions_json: JSON.stringify(qty ? [{ symbol, qty: String(qty), price: String(price), value_cents: qty * price * 100 }] : []), created_at: `${day}T21:01:00Z`,
});
const trial = (startedOn: string, ...members: string[]): Promise<boolean> => startSegment(db, { accountId: account, startedOn, startingCashCents: 200_000n, members, baseline: {}, reason: 'x' });
const bar = (symbol: string, day: string, price: string, fetchedAt = `${day}T21:10:00.000Z`): Promise<unknown> =>
  insert('bars_daily', { symbol, session_date: day, open: price, high: price, low: price, close: price, volume: '1', price_source: symbol.includes('/') ? 'alpaca_us' : 'sip', fetched_at: fetchedAt });
const split = (symbol: string, exDate: string, fetchedAt: string): Promise<unknown> => insert('listed_splits', { id: `${account}:${symbol}:${fetchedAt}`, symbol, kind: 'forward_split', ex_date: exDate, new_rate: '2', old_rate: '1', fetched_at: fetchedAt });
const event = (symbol: string, kind: string, exDate: string, amount: string | null, currency: string | null): Promise<unknown> =>
  insert('listed_events', { id: `${account}:${symbol}:${kind}:${String(currency)}`, provider_id: `${account}:${kind}:${String(currency)}`, symbol, kind, ex_date: exDate, amount, currency, listed: 1, fetched_at: `${exDate}T12:00:00.000Z` });
const values = async (): Promise<(number | null)[][]> => (await latestLine(db, account))!.points.map(p => [p.value_cents, p.benchmark_cents]);
const corrections = async (): Promise<unknown[]> => (await db.prepare('SELECT session_date AS day, kind, qty, cents FROM value_corrections WHERE account_id = ? ORDER BY rowid').bind(account).all()).results;

test('before the first close there is no line; before a trial there is no buy and hold', async () => {
  expect([await lineStep(env, on('2027-01-04')), await latestLine(db, account)]).toEqual([{ items: 0, dropped: 0, costMicroUsd: 0, note: 'no close has been recorded yet' }, null]);
  await close('2027-01-04', 1000); await close('2027-01-05', 1000);
  await lineStep(env, on('2027-01-05'));
  expect(await latestLine(db, account)).toEqual({ startedOn: '2027-01-04', marks: [], points: ['2027-01-04', '2027-01-05'].map(date => ({ date, value_cents: 100_000, raw_cents: 100_000, benchmark_cents: null })) });
});

test('a split changes neither line, listed late or not, and each correction is a row of its own', async () => {
  const s = `${account}A`;
  await trial('2027-01-04', s, `${account}B`);
  for (const [day, price] of [['2027-01-04', 100], ['2027-01-05', 100], ['2027-01-06', 50]] as const) { await close(day, 1000, s, 10, price); await bar(s, day, String(price)); await bar(`${account}B`, day, '10'); }
  await split(s, '2027-01-06', '2027-01-07T21:05:00.000Z');
  await lineStep(env, on('2027-01-06')); // nobody has listed it yet: the row above came the evening after
  expect(await values()).toEqual([[200_000, 200_000], [200_000, 200_000], [150_000, 150_000]]);
  for (const day of ['2027-01-04', '2027-01-05']) await bar(s, day, '50', '2027-01-07T21:06:00.000Z'); // the past is fetched again
  await close('2027-01-07', 1000, s, 10, 50); await bar(s, '2027-01-07', '50'); await bar(`${account}B`, '2027-01-07', '10');
  await lineStep(env, on('2027-01-07'));
  expect(await values()).toEqual(Array.from({ length: 4 }, () => [200_000, 200_000]));
  expect((await latestLine(db, account))!.points.at(-1)!.raw_cents).toBe(150_000);
  expect(await corrections()).toEqual([{ day: '2027-01-06', kind: 'split', qty: '10', cents: 0 }]);
  await close('2027-01-08', 1000, s, 10, 50);
  await lineStep(env, on('2027-01-08'));
  expect(await corrections()).toHaveLength(1); // the same correction again is the same row
});

test('dividends in dollars count, another currency and a spin-off are marked, and what the account pays is not counted twice', async () => {
  const s = `${account}A`;
  await close('2027-01-04', 1000, s, 10, 100); await close('2027-01-05', 1000, s, 10, 98); await close('2027-01-06', 1020, s, 10, 98);
  await event(s, 'cash_dividend', '2027-01-05', '2', null); await event(s, 'cash_dividend', '2027-01-05', '3', 'EUR'); await event(s, 'spin_off', '2027-01-06', null, null);
  await insert('external_events', { id: `${account}:paid`, account_id: account, kind: 'dividend', symbol: s, amount_cents: 2_000, broker_time: '2027-01-06T12:00:00Z', created_at: 't' });
  const { note } = await lineStep(env, on('2027-01-06'));
  expect((await values()).map(v => v[0])).toEqual([200_000, 200_000, 200_000]);
  expect([note, (await latestLine(db, account))!.marks]).toEqual([`not comparable: ${s}`, [{ date: '2027-01-05', symbol: s, kind: 'not_comparable' }, { date: '2027-01-06', symbol: s, kind: 'not_comparable' }]]);
});

test('a paid dividend with a day and no time is found by its day', async () => {
  const s = `${account}A`;
  await close('2027-01-04', 1000, s, 10, 100); await close('2027-01-05', 1000, s, 10, 98); await close('2027-01-06', 1020, s, 10, 98);
  await event(s, 'cash_dividend', '2027-01-05', '2', null);
  await insert('external_events', {
    // As broker/reconcile.ts writes it: the broker gives the day, and `created_at` is when Pentad saw it.
    id: `${account}:activity-1`, account_id: account, kind: 'dividend', symbol: s, amount_cents: 2_000, broker_time: null, created_at: '2027-01-07T14:31:00Z',
    detail_json: JSON.stringify({ activity: 'dividend', side: null, price: null, change: null, day: '2027-01-06' }),
  });
  await lineStep(env, on('2027-01-06'));
  expect((await values()).map(v => v[0])).toEqual([200_000, 200_000, 200_000]);
});

test('buy and hold: equal parts at the first close, the last price where one is missing, and no line until every name has a first price', async () => {
  const s = `${account}A`, c = `${account}/USD`;
  await trial('2027-01-04', s, c);
  await close('2027-01-04', 2000); await bar(s, '2027-01-04', '100');
  expect((await lineStep(env, on('2027-01-04'))).note).toBe(`no buy and hold yet, no first price: ${c}`);
  expect(await values()).toEqual([[200_000, null]]);
  await bar(c, '2027-01-04', '10', '2027-01-05T00:10:00.000Z'); await bar(s, '2027-01-05', '110');
  await close('2027-01-05', 2000); await lineStep(env, on('2027-01-05'));
  expect(await values()).toEqual([[200_000, 200_000], [200_000, 210_000]]); // the coin's own day is not over yet
  await close('2027-01-06', 2000); await lineStep(env, on('2027-01-06')); // no price tonight
  expect((await values()).at(-1)).toEqual([200_000, 210_000]);
});

test('a second go adds nothing, nothing later is read, and another account has a line of its own', async () => {
  await close('2027-01-04', 1000); await close('2027-01-05', 900);
  await lineStep(env, on('2027-01-04'));
  expect(await values()).toEqual([[100_000, null]]);
  expect((await lineStep(env, on('2027-01-04'))).items).toBe(0);
  expect(await latestLine(db, 'nobody')).toBeNull();
});

test('a publication is of a run that exists, on its own account and day', async () => {
  await insert('runs', { id: `${account}:r`, account_id: account, london_date: '2027-01-04', universe_version: 'v1', rules_hash: 'h', prompt_version: '1', created_at: 't' });
  const row = { id: `${account}:r`, account_id: account, london_date: '2027-01-04', attempt: 'a', note: '', created_at: 't' };
  for (const wrong of [{ id: 'none' }, { id: null }, { london_date: '9999-01-01' }, { account_id: 'x' }]) await expect(insert('publications', { ...row, ...wrong }), JSON.stringify(wrong)).rejects.toThrow('publication refused');
  await insert('publications', row);
});

test('a trial segment is written once, with members named once', async () => {
  expect([await trial('2027-01-04', 'B', 'A'), await trial('2027-01-04', 'B', 'A')]).toEqual([true, false]);
  expect(await db.prepare('SELECT benchmark_basket_json AS b FROM trial_segments WHERE account_id = ?').bind(account).first('b')).toBe('{"members":["A","B"]}');
  await expect(trial('2027-01-05')).rejects.toThrow('members named once');
  await expect(trial('2027-01-05', 'A', 'A')).rejects.toThrow('members named once');
});
