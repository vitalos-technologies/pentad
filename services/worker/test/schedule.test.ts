// APP-235, Research schedule: the runs to come, the days New York is closed, the last good run and what was missed.
import { env as bindings } from 'cloudflare:workers';
import { afterAll, beforeEach, expect, test, vi } from 'vitest';
import { Schedule } from '@pentad/shared/schemas';
import market from '../../../config/market-days.json';
import { coverOf, runsAhead } from '../src/routes/schedule.ts';
import { ask, makeEnv, serveKeys } from './helpers.ts';

const DB = bindings.DB;
let n = 0, me = '';
beforeEach(async () => {
  vi.useFakeTimers({ now: new Date('2026-12-30T09:00:00Z'), toFake: ['Date'] });
  vi.restoreAllMocks(); serveKeys(); me = `sch${++n}`;
  await DB.batch(['accounts', 'universe_members'].map(t => DB.prepare(`DELETE FROM ${t}`)));
});
afterAll(() => { vi.useRealTimers(); });
const get = async (): Promise<Schedule> => Schedule.parse(await (await ask('/api/schedule', { env: makeEnv({ DATA_SOURCE: 'live' }) })).json());
const account = (): Promise<unknown> => DB.prepare('INSERT INTO accounts (id, owner_email, created_at) VALUES (?1, ?1, ?2)').bind(me, '2026-12-01T00:00:00Z').run();
const list = (from: string): Promise<unknown> => DB.prepare("INSERT INTO universe_members (id, universe_version, symbol, name, asset_class, grp, rank, qty_step, valid_from) VALUES (?1, 'v', 'AAA', 'AAA', 'us_equity', 'us', 1, '1', ?2)").bind(me, from).run();
const event = (day: string, status: string, who = me): Promise<unknown> => DB.prepare('INSERT INTO run_events (id, run_id, status, created_at) VALUES (?1, ?2, ?3, ?4)').bind(`${who}${day}${status}`, `daily-${who}-${day}`, status, `${day}T2${status === 'running' ? '1:15' : '1:40'}:00.000Z`).run();

test('the next seven runs, one for each day, with what each covers: a holiday and a weekend are coins alone', async () => {
  const { runs, run_time, closed_days, closed_known_until } = await get();
  expect(runs.map(r => [r.day, r.at, r.covers, r.closed])).toEqual([
    ['2026-12-30', '2026-12-30T21:15:00.000Z', 'all', null], ['2026-12-31', '2026-12-31T21:15:00.000Z', 'all', null], ['2027-01-01', '2027-01-01T21:15:00.000Z', 'coins', "New Year's Day"],
    ['2027-01-02', '2027-01-02T21:15:00.000Z', 'coins', 'Weekend'], ['2027-01-03', '2027-01-03T21:15:00.000Z', 'coins', 'Weekend'], ['2027-01-04', '2027-01-04T21:15:00.000Z', 'all', null], ['2027-01-05', '2027-01-05T21:15:00.000Z', 'all', null],
  ]);
  expect([run_time, closed_known_until, closed_days[0], closed_days.length]).toEqual(['21:15', '2028-12-31', { day: '2027-01-01', name: "New Year's Day" }, 6]);
});

test.each(['2027-03-28', '2027-10-31', '2028-03-26', '2028-10-29'])('the clocks change on %s: still one run a day, at 21:15 in London', change => {
  const runs = runsAhead(Date.parse(change) - 2 * 86_400_000), days = runs.map(r => r.day);
  expect(new Set(days).size).toBe(7);
  expect(days).toEqual(days.map((_, k) => new Date(Date.parse(days[0]!) + k * 86_400_000).toISOString().slice(0, 10)));
  expect(new Set(runs.map(r => new Date(r.at).toLocaleTimeString('en-GB', { timeZone: 'Europe/London', hour: '2-digit', minute: '2-digit' })))).toEqual(new Set(['21:15']));
  expect(new Set(runs.map(r => r.at.slice(11, 16)))).toEqual(new Set(['20:15', '21:15']));
});

test('what the exchange has not published is not guessed, and every day in the list is a weekday within it', () => {
  expect([coverOf('2029-01-02'), coverOf('2026-12-24'), coverOf('2029-01-06')]).toEqual([{ covers: 'not_known', closed: null }, { covers: 'not_known', closed: null }, { covers: 'coins', closed: 'Weekend' }]);
  for (const day of Object.keys(market.closed)) expect([day, new Date(day).getUTCDay() % 6 !== 0, day >= market.from && day <= market.until]).toEqual([day, true, true]);
});

test('the last complete run, and each day that was missed or not whole, since there was a list of names', async () => {
  await account(); await list('2026-12-23');
  for (const [day, end] of [['2026-12-23', 'complete'], ['2026-12-24', 'failed'], ['2026-12-25', 'complete'], ['2026-12-26', 'degraded'], ['2026-12-28', null]] as const) { await event(day, 'running'); if (end) await event(day, end); }
  await event('2026-12-29', 'running', `${me}other`); await event('2026-12-29', 'complete', `${me}other`); // another account's
  const id = (day: string): string => `daily-${me}-${day}`, got = await get();
  expect(got.last_good).toEqual({ id: id('2026-12-25'), at: '2026-12-25T21:40:00.000Z' });
  expect(got.missed).toEqual([
    { day: '2026-12-29', what: 'no_run', run_id: null }, { day: '2026-12-28', what: 'not_finished', run_id: id('2026-12-28') }, { day: '2026-12-27', what: 'no_run', run_id: null },
    { day: '2026-12-26', what: 'not_whole', run_id: id('2026-12-26') }, { day: '2026-12-24', what: 'failed', run_id: id('2026-12-24') },
  ]);
});

test("tonight's run is not missed before it had its hour; the look goes back fourteen days", async () => {
  await account(); await list('2026-11-01');
  vi.setSystemTime(new Date('2026-12-30T22:14:59Z'));
  expect((await get()).missed.map(m => m.day)).toEqual(Array.from({ length: 14 }, (_, k) => `2026-12-${29 - k}`));
  vi.setSystemTime(new Date('2026-12-30T22:15:00Z'));
  expect((await get()).missed.map(m => m.day).slice(0, 2)).toEqual(['2026-12-30', '2026-12-29']);
});

test('a run that is still going is late, and has only failed to finish once the next evening is due', async () => {
  await account(); await list('2026-12-30'); await event('2026-12-30', 'running');
  const at = async (time: string): Promise<string[]> => { vi.setSystemTime(new Date(time)); return (await get()).missed.map(m => `${m.day} ${m.what}`); };
  expect(await at('2026-12-30T22:14:59Z')).toEqual([]);
  expect(await at('2026-12-30T22:20:00Z')).toEqual(['2026-12-30 late']);
  expect(await at('2026-12-31T21:14:59Z')).toEqual(['2026-12-30 late']);
  expect(await at('2026-12-31T21:15:00Z')).toEqual(['2026-12-30 not_finished']);
  await event('2026-12-30', 'complete');
  expect(await at('2026-12-31T21:16:00Z')).toEqual([]);
});

test('without a list of names, or without an account, nothing was missed and nothing was good', async () => {
  expect(await get()).toMatchObject({ has_list: false, missed: [], last_good: null });
  await account();
  expect(await get()).toMatchObject({ has_list: false, missed: [], last_good: null });
});
