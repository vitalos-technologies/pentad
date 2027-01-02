// DAT-042: the days of economic releases from FRED, once a week, and how the Calendar shows them. The days are invented.
import { env as bindings } from 'cloudflare:workers';
import { beforeEach, expect, test } from 'vitest';
import { FRED } from '@pentad/shared/credits';
import config from '../../../config/economic-events.json';
import { ProviderClient } from '../src/providers/client.ts';
import { fakeProviders } from '../src/providers/fake.ts';
import { releases } from '../src/run/collect.ts';
import { readCalendar } from '../src/storage/read-calendar.ts';
import { makeEnv } from './helpers.ts';

const DB = bindings.DB, KEYS = config.releases.map(r => r.key);
beforeEach(async () => { await DB.batch(['economic_events', 'raw_fetches', 'universe_members'].map(t => DB.prepare(`DELETE FROM ${t}`))); });

/** One evening's step. `days` by FRED's release id; null is an answer that failed. */
const evening = async (at: string, days: Record<number, unknown[] | null>): Promise<{ asked: URL[]; items: number; dropped: number; note: string | null; drops: number }> => {
  let now = Date.parse(at);
  const asked: URL[] = [], fake = fakeProviders({ 'fred.release_dates': url => {
    const id = Number(url.searchParams.get('release_id')), own = days[id];
    return own === null ? new Response('', { status: 400 }) : Response.json({ release_dates: (own ?? []).map(d => (typeof d === 'string' ? { release_id: id, date: d } : d)) });
  } });
  const client = new ProviderClient(makeEnv(), { clock: { now: () => now, sleep: async ms => { now += ms; } }, random: () => 0, transport: r => { asked.push(new URL(r.url)); return fake(r); } });
  const { items, dropped, note } = await releases({ db: DB, client, now: () => now }, at.slice(0, 10));
  return { asked, items, dropped, note, drops: client.drops.length };
};
const ALL = { 10: ['2027-01-13', '2027-02-10', '2027-03-16'], 50: ['2027-01-08'], 53: ['2027-01-28'], 54: ['2027-01-29'] };
const shown = async (week: string, now: string): Promise<string[]> => (await readCalendar(DB, 'nobody', [], week, now.slice(0, 10), now)).days.flatMap(d => d.events.map(e => `${e.at} ${e.title}`));

test('each release in the config is asked for by its own id, days still to come included, and asked again after a week', async () => {
  const first = await evening('2027-01-04T21:30:00Z', ALL);
  expect(first.asked.map(u => u.searchParams.get('release_id'))).toEqual(config.releases.map(r => String(r.fred_release_id)));
  for (const u of first.asked) expect(Object.fromEntries(u.searchParams)).toMatchObject({ include_release_dates_with_no_data: 'true', sort_order: 'desc', file_type: 'json' });
  expect([first.items, first.dropped, first.note]).toEqual([6, 0, null]);
  for (const day of ['05', '10']) expect((await evening(`2027-01-${day}T21:30:00Z`, ALL)).asked).toEqual([]);
  expect((await evening('2027-01-11T21:16:00Z', ALL)).asked).toHaveLength(KEYS.length); // a little earlier in the evening than last week
});

test('the time is New York\u2019s half past eight: an hour earlier in the UK while only New York has changed its clocks', async () => {
  await evening('2027-01-04T21:30:00Z', ALL);
  expect(await shown('2027-02-08', '2027-01-05T10:00:00.000Z')).toEqual(['2027-02-10T13:30:00.000Z US inflation']);
  expect(await shown('2027-03-15', '2027-01-05T10:00:00.000Z')).toEqual(['2027-03-16T12:30:00.000Z US inflation', '2027-03-17T18:00:00.000Z US interest rate decision']);
});

test('a day that moved is gone from the Calendar, and one that is over stays', async () => {
  await evening('2027-01-04T21:30:00Z', ALL);
  await evening('2027-01-18T21:30:00Z', { ...ALL, 10: ['2027-02-11'] });
  const now = '2027-01-19T10:00:00.000Z';
  expect([await shown('2027-02-08', now), await shown('2027-01-11', now)]).toEqual([['2027-02-11T13:30:00.000Z US inflation'], ['2027-01-13T13:30:00.000Z US inflation']]);
});

test('one that fails or has no day ahead is named and asked for again the next evening; the others are not', async () => {
  const got = await evening('2027-01-04T21:30:00Z', { ...ALL, 50: null, 53: ['2026-12-22', '2031-01-01'] });
  expect([got.items, got.drops, got.note]).toEqual([4, 1, 'no day ahead for: us_jobs, us_gdp']);
  const next = await evening('2027-01-05T21:30:00Z', ALL);
  expect([next.asked.map(u => u.searchParams.get('release_id')), next.note]).toEqual([['50', '53'], null]);
});

test('a day of another release, or one that is no day, is dropped and counted; the same day twice is one', async () => {
  const got = await evening('2027-01-04T21:30:00Z', { ...ALL, 10: ['2027-01-13', '2027-01-13', '2027-13-01', { release_id: 11, date: '2027-01-14' }, null] });
  expect([got.items, got.dropped]).toEqual([4, 3]);
});

test('the notice FRED asks for stands in a week with a day of its own, and in no other', async () => {
  await evening('2027-01-04T21:30:00Z', ALL);
  const credit = async (week: string): Promise<unknown> => (await readCalendar(DB, 'nobody', [], week, '2027-01-05', '2027-01-05T10:00:00.000Z')).credit;
  expect([await credit('2027-01-11'), await credit('2027-04-26')]).toEqual([FRED, null]); // the second has the Fed's own decision, from the config
});
