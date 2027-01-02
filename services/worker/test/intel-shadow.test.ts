// INT-004, INT-050, INT-051 on the local database: portfolios A and B after a finished evening. Every name, price and answer is invented.
import { env as bindings } from 'cloudflare:workers';
import { beforeEach, expect, test } from 'vitest';
import { fakeModel } from '../src/agents/fake-model.ts';
import { managerStep, type ManagerDecisions, type ManagerSheet } from '../src/agents/manager.ts';
import type { Broker } from '../src/broker/broker.ts';
import { readingsJob } from '../src/intel/job-readings.ts';
import { shadowJob, type AskManagerB } from '../src/intel/job-shadow.ts';
import { readingsJudged, shadowScore } from '../src/intel/store-shadow.ts';
import { writeStories } from '../src/intel/store-stories.ts';
import { candidatesStep } from '../src/pipeline/candidates.ts';
import type { Run } from '../src/pipeline/run.ts';
import { filingsRead, makeEnv, newsRead } from './helpers.ts';

const db = bindings.DB, env = makeEnv({ DATA_SOURCE: 'live' });
const insert = (table: string, row: Record<string, string | number | null>) => db.prepare(`INSERT INTO ${table} (${Object.keys(row).join(', ')}) VALUES (${Object.keys(row).map(() => '?').join(', ')})`).bind(...Object.values(row)).run();
const all = async <T = Record<string, unknown>>(sql: string, ...given: unknown[]): Promise<T[]> => (await db.prepare(sql).bind(...given).all<T>()).results;
const next = (day: string, k = 1): string => new Date(Date.parse(day) + k * 86_400_000).toISOString().slice(0, 10);
const NAMES = ['SA', 'SB', 'SC'], TUE = '2027-02-02', WED = '2027-02-03', THU = '2027-02-04';
const bar = (symbol: string, day: string, [open, high, low, close]: readonly [string, string, string, string]) => insert('bars_daily', { symbol, session_date: day, open, high, low, close, volume: '10', price_source: 'sip', fetched_at: `${day}T21:20:00.000Z` });
const broker = { positions: async () => [], openOrders: async () => [], asset: async (symbol: string) => ({ symbol, tradable: true }), account: async () => ({ equityCents: 10_000_000n, cashCents: 10_000_000n }) } as unknown as Broker;
const deps = () => ({ model: fakeModel(), models: { research: 'claude-haiku-5-5', manager: 'claude-sonnet-5-6' }, clock: { now: () => 0, sleep: async () => {} } });

/** A whole evening of the daily run, as far as the two portfolios read it. SA and SC pass its own checks, SB lacks one. */
async function evening(day: string, manager = true, usSession: string | null = day, universeVersion = 'v1'): Promise<Run> {
  const run: Run = { runId: `daily-s-${day}`, accountId: 's', londonDate: day, asOf: `${day}T21:40:00.000Z`, usSession, coinSession: next(day, -1), universeVersion };
  await insert('runs', { id: run.runId, account_id: 's', london_date: day, us_session_date: usSession, universe_version: universeVersion, rules_hash: 'h', prompt_version: 'p', created_at: `${day}T21:15:00Z` });
  await newsRead(db, run.runId);
  for (const symbol of NAMES) {
    await filingsRead(db, symbol, `${day}T21:20:00.000Z`);
    for (const [check, signal, label] of [['fundamentals', '+', 'Good'], ['sentiment', '=', 'No data'], ['technicals', symbol === 'SB' ? '=' : '+', 'x']] as const) {
      const id = `${run.runId}:${symbol}:${check}`;
      if (check === 'fundamentals') await insert('agent_calls', { id, run_id: run.runId, symbol, agent: check, model: 'm', prompt_version: 'v', sheet_hash: 'h', outcome: 'ok', created_at: run.asOf });
      await insert('verdicts', { id, run_id: run.runId, symbol, check_name: check, signal, label, text: 'Words.', score: check === 'fundamentals' ? 8 : null, above_200d_pct: check === 'technicals' ? '5' : null, agent_call_id: check === 'fundamentals' ? id : null, created_at: run.asOf });
    }
  }
  await candidatesStep(env, run, broker);
  if (manager) await managerStep(env, run, broker, deps);
  await insert('publications', { id: run.runId, account_id: 's', london_date: day, attempt: 'a', note: 'x', created_at: `${day}T21:45:00Z` });
  return run;
}
const says = (subject: string, overall: number, confidence: number, at: string) => Promise.all(([['overall', overall], ['confidence', confidence]] as const).map(([reading, value]) => insert('intel_readings', { id: `${subject}:${reading}:${at}`, subject, reading, value, freshness: 'recent', parts: '[]', evidence: '[]', sum_version: 't', as_of: at, created_at: at })));
/** Buys everything it may. */
const asked: ManagerSheet[] = [];
const managerB: AskManagerB = async (_, sheet) => { asked.push(sheet); return { answer: { decisions: sheet.names.filter(n => n.eligible).map(n => ({ symbol: n.symbol, action: 'buy', weight_pct: 4, reason: `Buys ${n.symbol}.` })), refused: [] } satisfies ManagerDecisions, note: null, costMicroUsd: 900 }; };
/** Every row of the daily run's tables, and of all others that aren't the engine's own. */
const others = async (): Promise<Record<string, string>> => {
  const tables = await all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'intel\\_%' ESCAPE '\\' AND name NOT LIKE 'sqlite%' AND name NOT LIKE '\\_%' ESCAPE '\\' AND name NOT LIKE 'd1\\_%' ESCAPE '\\'");
  return Object.fromEntries(await Promise.all(tables.map(async ({ name }) => [name, JSON.stringify(await all(`SELECT * FROM ${name}`))])));
};
const trades = () => all<{ portfolio: string; symbol: string; side: string; price: string; why: string; decided_on: string; filled_on: string }>('SELECT * FROM intel_shadow_trades ORDER BY portfolio, filled_on, symbol');
const days = () => all<{ portfolio: string; day: string; value_cents: number; cash_cents: number; holdings: string; state: string; benchmark_cents: number | null }>('SELECT * FROM intel_shadow_days ORDER BY day, portfolio');

/** What is kept for good stands in the way of a test that begins anew: here alone those guards are off. */
const KEPT = "(name LIKE 'intel\\_%' ESCAPE '\\' OR name IN ('runs', 'publications', 'verdicts', 'agent_calls', 'candidates', 'fact_sheets', 'bars_daily', 'universe_members', 'listed_splits'))";
beforeEach(async () => {
  for (const { name } of await all<{ name: string }>(`SELECT name FROM sqlite_master WHERE type = 'table' AND ${KEPT}`)) {
    for (const guard of await all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'trigger' AND tbl_name = ? AND name LIKE '%no_delete'", name)) await db.prepare(`DROP TRIGGER ${guard.name}`).run();
    await db.prepare(`DELETE FROM ${name}`).run();
  }
  for (const { key } of (await env.RAW.list({ prefix: 'intel/' })).objects) await env.RAW.delete(key);
  asked.length = 0;
  for (const symbol of NAMES) {
    await insert('universe_members', { id: symbol, universe_version: 'v1', symbol, name: symbol, asset_class: 'us_equity', grp: 'us', sector: 'Energy', rank: 1, qty_step: '0.001', valid_from: '2027-01-01' });
    for (let k = 0; k < 8; k++) await bar(symbol, next(TUE, -k), ['50', '50', '50', '50']);
  }
});

test('A plays the evening\'s own calls and B those of a manager who also has the readings, and nothing of the run is changed (INT-004, INT-050)', async () => {
  await says('SB', 60, 80, `${TUE}T21:00:00.000Z`); await says('SC', -50, 40, `${TUE}T21:00:00.000Z`); await says('SA', 90, 90, '2027-01-01T00:00:00.000Z'); // SA's is a month old
  await says('SA', -90, 90, `${TUE}T21:50:00.000Z`); // and one that came after the evening's own moment
  expect((await shadowJob(env, managerB)).note).toBe('no new evening');
  await evening(TUE);
  const before = await others();
  expect(await shadowJob(env, managerB)).toMatchObject({ items: 1, costMicroUsd: 900 });
  expect(await others()).toEqual(before);

  // What B's manager saw: the evening's sheet with the engine's answer for SB and SC, and the evening's own for SA.
  expect(asked).toHaveLength(1);
  expect(asked[0]!.names.map(x => [x.symbol, x.eligible, x.checks.map(c => c.signal).join('')]).sort()).toEqual([['SA', true, '+=+'], ['SB', true, '++=']]);
  expect(asked[0]!.names.find(x => x.symbol === 'SB')!.checks[1]).toMatchObject({ short: 'news and filings read +60', result: 'Engine. News, filings and insider trades read +60 from -100 to +100. Evidence 80 of 100.' });
  const first = await days(), said = (row: { state: string }) => (JSON.parse(row.state) as { said: { symbol: string; action: string }[] }).said.map(s => `${s.action} ${s.symbol}`).sort();
  expect(first.map(d => [d.portfolio, d.day, d.value_cents, d.cash_cents, d.holdings, d.benchmark_cents])).toEqual([['A', TUE, 10_000_000, 10_000_000, '[]', 10_000_000], ['B', TUE, 10_000_000, 10_000_000, '[]', 10_000_000]]);
  expect(first.map(said)).toEqual([['buy SA', 'buy SC'], ['buy SA', 'buy SB']]);

  // The next evening, both fill at the same open and pay the same.
  for (const symbol of NAMES) await bar(symbol, WED, symbol === 'SC' ? ['50', '50', '30', '31'] : ['50', '56', '50', '55']);
  await evening(WED);
  await shadowJob(env, managerB);
  expect((await trades()).map(t => [t.portfolio, t.symbol, t.side, t.price, t.why.slice(0, 9), t.decided_on, t.filled_on])).toEqual([
    ['A', 'SA', 'buy', '50', expect.any(String), TUE, WED], ['A', 'SC', 'buy', '50', expect.any(String), TUE, WED], ['A', 'SC', 'sell', '46', 'Stop-loss', WED, WED], ['B', 'SA', 'buy', '50', expect.any(String), TUE, WED], ['B', 'SB', 'buy', '50', expect.any(String), TUE, WED]]);
  const [, , a, b] = await days();
  expect(JSON.parse(a!.holdings)).toEqual([{ symbol: 'SA', qty: expect.any(String), price: '55', value_cents: expect.any(Number) }]);
  expect(a!.value_cents).toBe(a!.cash_cents + (JSON.parse(a!.holdings) as { value_cents: number }[])[0]!.value_cents);
  expect(b!.value_cents).toBeGreaterThan(a!.value_cents);
  expect(b!.benchmark_cents).toBeLessThan(10_000_000); // two rose by a tenth, one fell by more
  // The same evening is played once.
  expect(await shadowJob(env, managerB)).toMatchObject({ items: 0, note: 'no new evening' });

  const score = await shadowScore(db);
  expect(score).toMatchObject({ days: 2, beganOn: TUE, a: { trades: 3, winnersPct: 0 }, b: { trades: 2, winnersPct: null } });
  expect(score.differ.filter(x => x.day === TUE).map(x => [x.symbol, x.a, x.b])).toEqual([['SB', 'not on its list', 'buy'], ['SC', 'buy', 'not on its list']]);
  expect((await readingsJudged(db, `${WED}T22:00:00.000Z`)).every(j => j.judged === 0 && j.rightPct === null)).toBe(true); // five sessions are not over
});

test('without a reading both have the same calls, and nobody is asked', async () => {
  await evening(TUE);
  expect(await shadowJob(env, managerB)).toMatchObject({ items: 1, costMicroUsd: 0, note: `${TUE}: 0 trades, the readings changed no check on the list, so both have the same calls` });
  expect(asked).toHaveLength(0);
  const [a, b] = await days();
  expect(b!.state).toBe(a!.state);
});

test('an evening without a usable answer counts for neither', async () => {
  await says('SB', 60, 80, `${TUE}T21:00:00.000Z`);
  await evening(TUE);
  await shadowJob(env, async () => ({ answer: null, note: 'the budget is spent', costMicroUsd: 0 }));
  for (const symbol of NAMES) await bar(symbol, WED, ['50', '50', '50', '50']);
  await evening(WED, false);
  await shadowJob(env, managerB);
  expect(asked).toHaveLength(0);
  const states = (await days()).map(d => JSON.parse(d.state) as { said: unknown[]; orders: unknown[]; counts: boolean; note: string });
  expect(states.map(x => [x.said, x.orders, x.counts])).toEqual(Array.from({ length: 4 }, () => [[], [], false]));
  expect(states[0]!.note).toBe("B's manager gave no usable answer, so the evening counts for neither: the budget is spent");
  expect((await shadowScore(db)).differ).toEqual([]);
});

test('a second go after a cut does not ask or pay again, and writes both portfolios or none', async () => {
  await says('SB', 60, 80, `${TUE}T21:00:00.000Z`);
  await evening(TUE);
  const cut = { ...env, DB: new Proxy(db, { get: (of, name) => (name === 'batch' ? () => Promise.reject(new Error('cut')) : (Reflect.get(of, name) as () => unknown).bind(of)) }) };
  await expect(shadowJob(cut, managerB)).rejects.toThrow('cut');
  expect(await days()).toEqual([]);
  expect(await shadowJob(env, managerB)).toMatchObject({ items: 1, costMicroUsd: 0 });
  expect(asked).toHaveLength(1);
  expect((JSON.parse((await days())[1]!.state) as { orders: { symbol: string }[] }).orders.map(o => o.symbol)).toContain('SB');
});

test('evenings that were missed are played in their order, each with what was known then', async () => {
  await evening(TUE); await shadowJob(env, managerB);
  await evening(WED); await evening(THU);
  expect((await shadowJob(env, managerB)).items).toBe(2);
  expect((await days()).map(d => `${d.portfolio} ${d.day}`)).toEqual([TUE, WED, THU].flatMap(d => [`A ${d}`, `B ${d}`]));
});

test('a missed evening before a split is played at the prices of its own day', async () => {
  await evening(TUE); await shadowJob(env, managerB);
  // Wednesday was not published. On Thursday, the day of a split of ten for one, the whole history is fetched again.
  for (const symbol of NAMES) {
    await insert('listed_splits', { id: symbol, symbol, kind: 'forward_split', ex_date: THU, new_rate: '10', old_rate: '1', fetched_at: `${TUE}T12:00:00.000Z` });
    for (const day of [TUE, WED, THU]) await insert('bars_daily', { symbol, session_date: day, open: '5', high: '5.1', low: '4.98', close: '5', volume: '100', price_source: 'sip', fetched_at: `${THU}T21:20:00.000Z` });
  }
  await evening(THU);
  await shadowJob(env, managerB);
  expect((await trades()).map(t => [t.portfolio, t.symbol, t.side, t.price, t.decided_on, t.filled_on])).toEqual(['A SA', 'A SC', 'B SA', 'B SC'].map(x => [...x.split(' '), 'buy', '50', TUE, WED]));
  const [, , a] = await days(), [bought] = await trades() as unknown as { qty: string }[];
  expect((JSON.parse(a!.holdings) as { qty: string; price: string }[])[0]).toMatchObject({ qty: String(Math.round(Number(bought!.qty) * 1e4) / 1e3), price: '5' });
  expect(a!.value_cents).toBeGreaterThan(9_990_000); // only the costs are gone
});

test('both begin with an evening of a day on which New York traded: not on a Saturday, a Sunday or a holiday, and not with an older evening instead', async () => {
  const SAT = '2027-02-13', SUN = '2027-02-14', HOLIDAY = '2027-02-15', FIRST = '2027-02-16';
  await evening(TUE); // published before anybody switched them on
  for (const day of [SAT, SUN, HOLIDAY]) {
    await evening(day, true, null);
    expect(await shadowJob(env, managerB)).toMatchObject({ items: 0, note: 'no new evening' });
  }
  for (const symbol of NAMES) await bar(symbol, FIRST, ['50', '50', '50', '50']);
  await evening(FIRST); await shadowJob(env, managerB);
  expect((await days()).map(d => `${d.portfolio} ${d.day}`)).toEqual([`A ${FIRST}`, `B ${FIRST}`]);
  // Once they have begun every evening is played: coins trade on.
  await evening(next(FIRST), true, null);
  expect((await shadowJob(env, managerB)).items).toBe(1);
});

test('both begin only when 95 of 100 stocks have the close of that day', async () => {
  const more = Array.from({ length: 17 }, (_, k) => `SX${k}`); // 20 stocks with the three, and a coin that doesn't count
  for (const [k, symbol] of [...more, 'C/USD'].entries()) await insert('universe_members', { id: symbol, universe_version: 'v1', symbol, name: symbol, asset_class: symbol === 'C/USD' ? 'crypto' : 'us_equity', grp: 'us', sector: 'Energy', rank: 10 + k, qty_step: '0.001', valid_from: '2027-01-01' });
  for (const symbol of more.slice(2)) await bar(symbol, WED, ['50', '50', '50', '50']);
  for (const symbol of more.slice(1)) await bar(symbol, THU, ['50', '50', '50', '50']);
  for (const symbol of NAMES) for (const day of [WED, THU]) await bar(symbol, day, ['50', '50', '50', '50']);
  await evening(WED);
  expect(await shadowJob(env, managerB)).toMatchObject({ items: 0, costMicroUsd: 0, note: `${WED}: not begun, 18 of 20 stocks have that day's close` });
  expect(await days()).toEqual([]);
  await evening(THU); await shadowJob(env, managerB);
  expect((await days()).map(d => `${d.portfolio} ${d.day}`)).toEqual([`A ${THU}`, `B ${THU}`]);
});
test('nor with a list that holds coins alone', async () => {
  await insert('universe_members', { id: 'only-coins', universe_version: 'coins', symbol: 'C/USD', name: 'C', asset_class: 'crypto', grp: 'us', sector: 'Coins', rank: 1, qty_step: '0.001', valid_from: '2027-01-01' });
  await evening(WED, true, WED, 'coins');
  expect(await shadowJob(env, managerB)).toMatchObject({ items: 0, note: `${WED}: not begun, 0 of 0 stocks have that day's close` });
  expect(await days()).toEqual([]);
});

test('a split that the provider lists a day late is taken in the next evening, and nothing was sold by its price', async () => {
  const FRI = next(THU);
  await evening(TUE); await shadowJob(env, managerB);
  for (const symbol of NAMES) { await bar(symbol, WED, ['50', '50', '50', '50']); await bar(symbol, THU, ['5', '5', '5', '5']); await bar(symbol, FRI, ['5', '5', '5', '5']); }
  await evening(WED); await shadowJob(env, managerB); await evening(THU); await shadowJob(env, managerB);
  for (const symbol of NAMES) await insert('listed_splits', { id: symbol, symbol, kind: 'forward_split', ex_date: THU, new_rate: '10', old_rate: '1', fetched_at: `${FRI}T21:16:00.000Z` });
  await evening(FRI); await shadowJob(env, managerB);
  expect((await trades()).filter(t => t.side === 'sell')).toEqual([]);
  const a = (await days()).filter(d => d.portfolio === 'A').map(d => [d.day, d.value_cents, ...(JSON.parse(d.holdings) as { qty: string; price: string }[]).slice(0, 1).map(h => [Number(h.qty), h.price])]), [, bought] = a[1]!, [qty] = a[1]![2] as [number, string];
  expect(a.slice(1)).toEqual([[WED, bought, [qty, '50']], [THU, bought, [qty, '50']], [FRI, bought, [expect.closeTo(qty * 10, 6), '5']]]);
});

test('the stop-loss of a Friday whose bar comes on Monday is played on Monday, at Friday\'s price', async () => {
  const FRI = next(THU), MON = next(FRI, 3), nobody: typeof managerB = async () => ({ answer: { decisions: [], refused: [] }, note: null, costMicroUsd: 0 });
  await evening(TUE); await shadowJob(env, managerB);
  for (const symbol of NAMES) for (const day of [WED, THU]) await bar(symbol, day, ['50', '50', '50', '50']);
  await evening(WED); await shadowJob(env, nobody); await evening(THU); await shadowJob(env, nobody);
  const held = (JSON.parse((await days()).filter(d => d.portfolio === 'A').at(-1)!.holdings) as { symbol: string }[])[0]!.symbol;
  for (const symbol of NAMES) if (symbol !== held) await bar(symbol, FRI, ['50', '50', '50', '50']);
  for (const day of [FRI, next(FRI), next(FRI, 2)]) { await evening(day); await shadowJob(env, nobody); }
  expect((await trades()).filter(t => t.side === 'sell' && t.symbol === held)).toEqual([]);
  await bar(held, FRI, ['48', '48', '40', '47']);
  for (const symbol of NAMES) await bar(symbol, MON, ['48', '48', '48', '48']);
  await evening(MON); await shadowJob(env, nobody);
  const sold = (await trades()).filter(t => t.side === 'sell' && t.symbol === held && t.portfolio === 'A');
  expect(sold.map(t => [t.filled_on, t.price])).toEqual([[FRI, '46']]);
});

test('an order of Friday that fills on Monday says Friday', async () => {
  const FRI = next(THU), MON = next(FRI, 3);
  for (const symbol of NAMES) await bar(symbol, FRI, ['50', '50', '50', '50']);
  for (const day of [FRI, next(FRI), next(FRI, 2)]) { await evening(day); await shadowJob(env, async (_, sheet) => ({ answer: { decisions: [], refused: [] }, note: String(sheet.names.length), costMicroUsd: 0 })); }
  for (const symbol of NAMES) await bar(symbol, MON, ['50', '50', '50', '50']);
  await evening(MON); await shadowJob(env, managerB);
  expect(new Set((await trades()).map(t => `${t.decided_on} ${t.filled_on}`))).toEqual(new Set([`${FRI} ${MON}`]));
});

test('the scorecard takes the first value of a day that claims something, each reading by its own threshold', async () => {
  const say = (reading: string, value: number, hour: string) => insert('intel_readings', { id: `${reading}:${hour}`, subject: 'SA', reading, value, freshness: 'recent', parts: '[]', evidence: '[]', sum_version: 't', as_of: `2027-01-26T${hour}:05:00.000Z`, created_at: 'x' });
  await insert('universe_members', { id: 'SD', universe_version: 'v1', symbol: 'SD', name: 'SD', asset_class: 'us_equity', grp: 'us', sector: 'Energy', rank: 1, qty_step: '0.001', valid_from: '2027-01-01' }); // three others are the least to judge against
  for (let k = 0; k < 8; k++) await bar('SD', next(TUE, -k), ['50', '50', '50', '50']);
  await say('risk', 30, '10'); await say('risk', 60, '12'); // the early one claims nothing yet
  await say('opportunity', 28, '10'); await say('news', 25, '10'); await say('news', -80, '12');
  const got = await readingsJudged(db, `${TUE}T22:00:00.000Z`);
  expect(got.filter(j => j.judged > 0).map(j => [j.reading, j.judged]).sort()).toEqual([['news', 1], ['risk', 1]]);
});

test('INT-004: the engine writes to tables of its own and to nothing else', async () => {
  await evening(TUE);
  await insert('intel_articles', { id: 'x', url: 'https://site.invalid/x', site: 'site.invalid', owner_key: 'site.invalid', standing: 2, title_key: 'x', sig: 'x', tone: 1, event_type: 'lawsuit', direction: -1, seen_at: `${TUE}T10:00:00.000Z`, fetched_at: `${TUE}T10:05:00.000Z` });
  await insert('intel_mentions', { article_id: 'x', symbol: 'SA', confidence: 90, state: 'counts', why: 'x', seen_at: `${TUE}T10:00:00.000Z` });
  await insert('intel_events', { id: 'e', symbol: 'SA', type: 'accounting', direction: -1, weight: 3, lasts_days: 90, confidence: 100, standing: 'confirmed', source: 'sec', ref: 'e', url: 'https://www.sec.gov/', announced_at: `${TUE}T10:00:00.000Z`, fetched_at: `${TUE}T10:05:00.000Z` });
  const before = await others();
  expect(Object.keys(before)).toEqual(expect.arrayContaining(['verdicts', 'candidates', 'calls', 'proposals', 'orders', 'runs', 'agent_calls', 'fact_sheets', 'bars_daily']));
  await writeStories(db, `${TUE}T12:00:00.000Z`); await readingsJob(env, `${TUE}T12:00:00.000Z`); await shadowJob(env, managerB);
  for (const table of ['intel_stories', 'intel_readings', 'intel_findings', 'intel_shadow_days']) expect([table, (await all(`SELECT 1 FROM ${table} LIMIT 1`)).length]).toEqual([table, 1]);
  expect(await others()).toEqual(before);
  // And no statement in its files names another table to write to. The meter's and the notices' are written by their own modules.
  const files = import.meta.glob<string>('../src/intel/**/*.ts', { query: '?raw', import: 'default', eager: true }), written = new Set(Object.values(files).flatMap(text => [...text.matchAll(/\b(?:INSERT(?: OR \w+)? INTO|REPLACE INTO|UPDATE(?! SET\b)|DELETE FROM)\s+(\w+)/g)].map(m => m[1]!)));
  expect(Object.keys(files).length).toBeGreaterThan(4);
  expect([...written].sort()).toEqual(['ai_spend', 'intel_alert_prefs', 'intel_counts', 'intel_findings', 'intel_news_decisions', 'intel_news_notes', 'intel_notices', 'intel_quiet_hours', 'intel_readings', 'intel_shadow_days', 'intel_shadow_trades', 'intel_stories']);
});
