// ENG-080 to ENG-082 on the local database. The rules themselves are tested in packages/core.
import { env } from 'cloudflare:workers';
import { beforeEach, expect, test, vi } from 'vitest';
import { replayReport } from '@pentad/core/replay-report';
import { replayStep, type ReplayRequest } from '../../src/pipeline/replay.ts';

// The real one, but for the test that needs books that do not balance.
vi.mock('@pentad/core/replay-report', async original => {
  const real = await original<{ replayReport: typeof replayReport }>();
  return { ...real, replayReport: vi.fn(real.replayReport) };
});

const DAYS = Array.from({ length: 420 }, (_, k) => new Date(Date.UTC(2025, 10, 4) + k * 86_400_000).toISOString().slice(0, 10)); // to 28 Dec 2026
const SESSIONS = DAYS.filter(d => new Date(d).getUTCDay() % 6 !== 0);
const FETCHED = '2026-12-28T21:16:00.000Z';
const request = (id: string, change: Partial<ReplayRequest> = {}): ReplayRequest => ({ id, asOf: '2026-12-28T21:20:00.000Z', universeVersion: 'v1', sessions: SESSIONS, ...change });

const member = (symbol: string, { assetClass = 'us_equity', qty = '0.001', price = null as string | null } = {}): Promise<unknown> =>
  env.DB.prepare("INSERT INTO universe_members (id, universe_version, symbol, name, asset_class, grp, rank, qty_step, price_step, valid_from) VALUES (?1, 'v1', ?1, ?1, ?2, ?3, 1, ?4, ?5, '2025-01-01')")
    .bind(symbol, assetClass, assetClass === 'crypto' ? 'crypto' : 'us', qty, price).run();
/** A slow climb with a wave in it, so that names are bought, stopped and sold. */
const history = (symbol: string, days: readonly string[], phase: number, fetchedAt = FETCHED): Promise<unknown> => {
  const rows = days.map((date, k) => {
    const at = (n: number): number => 50 + n * 0.05 + 6 * Math.sin((n + phase) / 9);
    const open = at(k), close = at(k + 1);
    return { date, o: open.toFixed(2), c: close.toFixed(2), h: (Math.max(open, close) + 0.5).toFixed(2), l: (Math.min(open, close) - 0.5).toFixed(2) };
  });
  return env.DB.prepare(`INSERT INTO bars_daily (symbol, session_date, open, high, low, close, volume, price_source, fetched_at)
    SELECT ?1, value ->> 'date', value ->> 'o', value ->> 'h', value ->> 'l', value ->> 'c', '1', IIF(instr(?1, '/'), 'alpaca_us', 'sip'), ?3 FROM json_each(?2)`).bind(symbol, JSON.stringify(rows), fetchedAt).run();
};
interface Report { sessions: number; from: string; to: string; result: { trades: number }; bookProblems: string[]; leftOut: string[]; notes: string[]; line: { valueCents: string }[]; stopWaits: unknown[] }
const report = async (key: string): Promise<Report> => (await env.RAW.get(key))!.json();

beforeEach(async () => { await env.DB.batch([env.DB.prepare('DELETE FROM universe_members'), env.DB.prepare('DELETE FROM bars_daily')]); });

test('the stored history becomes one report in R2, whose books balance', async () => {
  const logs = (['log', 'warn', 'error', 'info'] as const).map(m => vi.spyOn(console, m));
  await member('AAA'); await member('BBB'); await member('BTC/USD', { assetClass: 'crypto', qty: '0.0001', price: '0.01' });
  await history('AAA', SESSIONS, 0); await history('BBB', SESSIONS, 20); await history('BTC/USD', DAYS, 40);
  const done = await replayStep(env, request('first'));
  expect(done).toEqual({ items: 3, dropped: 0, costMicroUsd: 0, note: null, sessions: SESSIONS.length - 220, key: 'reports/replay/first.json' });
  const r = await report(done.key);
  expect([r.from, r.to, r.bookProblems, r.stopWaits.length]).toEqual([SESSIONS[220], '2026-12-28', [], 3]);
  expect(r.result.trades).toBeGreaterThan(5);
  expect(r.line).toHaveLength(r.sessions);
  expect(r.notes.join(' ')).toContain('The AI agents are not replayed'); // ENG-082
  for (const log of logs) expect(log).not.toHaveBeenCalled(); // no result reaches a log (ADR-013)
});

test('rows fetched after as_of change nothing, so a report can be made again', async () => {
  await member('AAA');
  await history('AAA', SESSIONS, 0);
  const before = await report((await replayStep(env, request('before'))).key);
  await history('AAA', SESSIONS, 100, '2026-12-28T21:20:00.001Z');
  expect(await report((await replayStep(env, request('after'))).key)).toEqual(before);
});

test('a coin\'s half day is not replayed as a whole one', async () => {
  await member('AAA'); await member('C/USD', { assetClass: 'crypto', qty: '0.0001', price: '0.01' });
  await history('AAA', SESSIONS, 0); await history('C/USD', DAYS.slice(0, -1), 40);
  const before = await report((await replayStep(env, request('whole'))).key);
  await env.DB.prepare("INSERT INTO bars_daily (symbol, session_date, open, high, low, close, volume, price_source, fetched_at) VALUES ('C/USD', '2026-12-28', '9', '9', '9', '9', '1', 'alpaca_us', '2026-12-28T21:16:00.000Z')").run();
  expect(await report((await replayStep(env, request('half'))).key)).toEqual(before);
});

test('a name that cannot be read is left out by name, and the others go on', async () => {
  await member('AAA'); await member('BAD'); await member('NOSTEP/USD', { assetClass: 'crypto' });
  await history('AAA', SESSIONS, 0); await history('BAD', SESSIONS, 0); await history('NOSTEP/USD', DAYS, 0);
  await env.DB.prepare("UPDATE bars_daily SET close = 'n/a' WHERE symbol = 'BAD' AND session_date = '2026-12-28'").run();
  const done = await replayStep(env, request('left-out'));
  expect([done.items, done.dropped, done.note]).toEqual([1, 2, 'BAD: not a decimal: "n/a"; NOSTEP/USD: no price step']);
  expect((await report(done.key)).leftOut).toHaveLength(2);
});

test('books that do not balance are an error, and the report is kept to be read', async () => {
  await member('AAA'); await history('AAA', SESSIONS, 0);
  await replayStep(env, request('good'));
  const good = vi.mocked(replayReport).mock.results.at(-1)!.value as ReturnType<typeof replayReport>;
  vi.mocked(replayReport).mockReturnValueOnce({ ...good, bookProblems: ['2026-12-28: cash is off', '2026-12-28: holdings differ'] });
  // The error is seen in logs, so it names the count and the file, and no figure (ADR-013).
  await expect(replayStep(env, request('bad'))).rejects.toThrow(/^the replay's books do not balance on 2 counts: see reports\/replay\/bad\.json$/);
  expect((await report('reports/replay/bad.json')).bookProblems).toHaveLength(2);
});

test('too short a history is refused, not reported on', async () => {
  await expect(replayStep(env, request('short', { sessions: SESSIONS.slice(0, 220) }))).rejects.toThrow('more than 220 sessions');
  await expect(replayStep(env, request('nobody', { universeVersion: 'none' }))).rejects.toThrow('there is no universe none');
  for (const id of ['short', 'nobody']) expect(await env.RAW.get(`reports/replay/${id}.json`)).toBeNull();
});
