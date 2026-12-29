// ENG-080: the replay as a run started by hand. What it computes is tested with pt03's step and in packages/core.
import { env as bindings } from 'cloudflare:workers';
import { replayReport } from '@pentad/core/replay-report';
import { beforeEach, expect, test } from 'vitest';
import { ProviderClient } from '../src/providers/client.ts';
import { fakeProviders } from '../src/providers/fake.ts';
import { REPLAY_SESSIONS, replayRun, type Replayed } from '../src/run/replay.ts';
import { makeEnv } from './helpers.ts';

const DB = bindings.DB, NOW = '2026-12-29T19:00:00.000Z', ID = 'replay-2026-12-29';
const DAYS = Array.from({ length: 757 }, (_, k) => new Date(Date.UTC(2024, 11, 3) + k * 86_400_000).toISOString().slice(0, 10)); // to 29 Dec 2026
const SESSIONS = DAYS.filter(d => new Date(d).getUTCDay() % 6 !== 0);

beforeEach(async () => { await DB.batch(['universe_members', 'bars_daily', 'raw_fetches'].map(t => DB.prepare(`DELETE FROM ${t}`))); });
const member = (): Promise<unknown> => DB.prepare("INSERT INTO universe_members (id, universe_version, symbol, name, asset_class, grp, rank, qty_step, valid_from) VALUES ('m', 'v1', 'AAA', 'Alpha', 'us_equity', 'us', 1, '1', '2026-01-01')").run();
const prices = (days: readonly string[]): Promise<unknown> => DB.prepare("INSERT INTO bars_daily (symbol, session_date, open, high, low, close, volume, price_source, fetched_at) SELECT 'AAA', value, '10', '10', '10', '10', '1', 'sip', '2026-12-29T00:30:00.000Z' FROM json_each(?)").bind(JSON.stringify(days)).run();

interface Started { got: Replayed; asked: string[]; steps: string[]; kept: Map<string, unknown> }
async function start({ id = ID, at = NOW, live = true, kept = new Map<string, unknown>(), make }: { id?: string; at?: string; live?: boolean; kept?: Map<string, unknown>; make?: typeof replayReport } = {}): Promise<Started> {
  const asked: string[] = [], steps: string[] = [];
  const fake = fakeProviders({ 'alpaca.calendar': () => Response.json(SESSIONS.map(date => ({ date, open: '09:30', close: '16:00' }))) });
  const env = makeEnv(live ? { DATA_SOURCE: 'live' } : {}), now = (): number => Date.parse(at);
  const got = await replayRun({
    env, id, now, ...(make && { make }), client: () => new ProviderClient(env, { clock: { now, sleep: async () => {} }, transport: r => { asked.push(new URL(r.url).pathname); return fake(r); } }),
    steps: { do: async <T>(name: string, work: () => Promise<T>): Promise<T> => { steps.push(name); if (!kept.has(name)) kept.set(name, await work()); return kept.get(name) as T; } },
  });
  return { got, asked, steps, kept };
}
const rows = async (at: string): Promise<unknown[]> => (await DB.prepare("SELECT ok, items, note FROM job_runs WHERE step = 'replay' AND started_at = ?").bind(at).all()).results;

test('a replay asks for the calendar only, ends at the last day with prices and leaves a report and a row', async () => {
  await member(); await prices(SESSIONS.slice(0, -1)); // the evening run of the 29th is still to come
  const { got, asked } = await start();
  const key = 'reports/replay/replay-2026-12-29T190000.json';
  expect(got).toEqual({ outcome: 'done', key });
  expect(asked).toEqual(['/v2/calendar']);
  const report = await (await bindings.RAW.get(key))!.json<{ to: string; sessions: number; universeVersion: string; asOf: string }>();
  expect(report).toMatchObject({ to: '2026-12-28', universeVersion: 'v1', asOf: NOW });
  expect(report.sessions).toBeGreaterThanOrEqual(250);
  expect(await rows(NOW)).toEqual([{ ok: 1, items: 1, note: `report: ${key}; sessions: ${report.sessions}` }]); // where it is and how long, and no result from it
});

test('books that do not balance end in a row that is not ok: the gate rests on it (gates/phase-2.yaml)', async () => {
  const at = '2026-12-29T19:05:00.000Z';
  await member(); await prices(SESSIONS.slice(0, -1));
  expect((await start({ at, make: given => ({ ...replayReport(given), bookProblems: ['2026-12-28: cash is off'] }) })).got).toEqual({ outcome: 'failed' });
  expect(await rows(at)).toEqual([{ ok: 0, items: 0, note: "the replay's books do not balance on 1 counts: see reports/replay/replay-2026-12-29T190500.json" }]);
});

test('a day too few is refused, and the row says how many there are', async () => {
  const at = '2026-12-29T19:01:00.000Z';
  await member(); await prices(SESSIONS.slice(-REPLAY_SESSIONS, -1));
  expect((await start({ at })).got).toEqual({ outcome: 'failed' });
  expect(await rows(at)).toEqual([{ ok: 0, items: 0, note: 'there are 469 sessions with prices, and a replay needs 470' }]);
  await prices([SESSIONS.at(-REPLAY_SESSIONS - 1)!]);
  expect((await start({ at: '2026-12-29T19:02:00.000Z' })).got.outcome).toBe('done');
});

test('another id is refused and sample data starts nothing: no call, no row', async () => {
  await member(); await prices(SESSIONS);
  for (const id of ['replay-2026-12-28', 'replay-2026-12-30', 'replay', '4f3c']) expect(await start({ id })).toMatchObject({ got: { outcome: 'refused id' }, asked: [], steps: ['start'] });
  expect(await start({ live: false })).toMatchObject({ got: { outcome: 'off' }, asked: [], steps: ['start'] });
});

test('taken up again after a break it reads what it was to read at the start, past midnight too', async () => {
  const at = '2026-12-29T19:03:00.000Z';
  await member(); await prices(SESSIONS.slice(0, -1));
  const { got, kept } = await start({ at });
  kept.delete('replay'); kept.delete('record');
  await prices(SESSIONS.slice(-1)); // came later
  const again = await start({ at: '2026-12-30T00:30:00.000Z', kept });
  expect([again.got, again.asked]).toEqual([got, []]);
  expect(await rows(at)).toHaveLength(1);
});

test('restarted days later, before or after it knew what to replay: rows fetched since the start change nothing, not one figure', async () => {
  const at = '2026-12-29T19:06:00.000Z', key = 'reports/replay/replay-2026-12-29T190600.json';
  const text = async (): Promise<string> => (await bindings.RAW.get(key))!.text();
  await member(); await prices(SESSIONS.slice(-480, -1));
  const { kept } = await start({ at }), first = await text();
  // Other prices for days that were there, the day after them and three days before them, all fetched a minute after the start.
  await DB.prepare("INSERT INTO bars_daily (symbol, session_date, open, high, low, close, volume, price_source, fetched_at) SELECT 'AAA', value, '10', '99', '1', '50', '1', 'sip', '2026-12-29T19:07:00.000Z' FROM json_each(?)").bind(JSON.stringify([...SESSIONS.slice(-483, -480), ...SESSIONS.slice(-100)])).run();
  for (const known of [['start'], ['start', 'what to replay']]) {
    const { got } = await start({ at: '2026-12-31T23:00:00.000Z', kept: new Map([...kept].filter(([name]) => known.includes(name))) });
    expect([got, await text()], known.join()).toEqual([{ outcome: 'done', key }, first]);
  }
});

test('a session that is still going on is not replayed, although it has a price already', async () => {
  await member(); await prices(SESSIONS); // the 29th with them; New York closes at 21:00 UTC
  const last = async (at: string, key: string): Promise<string> => { await start({ at }); return (await (await bindings.RAW.get(`reports/replay/${key}.json`))!.json<{ to: string }>()).to; };
  expect([await last('2026-12-29T20:59:59.000Z', 'replay-2026-12-29T205959'), await last('2026-12-29T21:00:00.000Z', 'replay-2026-12-29T210000')]).toEqual(['2026-12-28', '2026-12-29']);
});
