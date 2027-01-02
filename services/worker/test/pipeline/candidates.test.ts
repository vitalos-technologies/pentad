// ENG-040 to ENG-043 on the local database.
import { env } from 'cloudflare:workers';
import { beforeEach, expect, onTestFinished, test, vi } from 'vitest';
import { parseDecimal as d } from '@pentad/core/decimal';
import type { Broker, BrokerOrder, BrokerPosition } from '../../src/broker/broker.ts';
import { candidatesStep as step } from '../../src/pipeline/candidates.ts';
import type { Run } from '../../src/pipeline/run.ts';
import entities from '../../../../config/entities.json';
import trading from '../../../../config/trading.json';
import { tradingRules } from '@pentad/core/rules';
import { newsStops } from '../../src/pipeline/newsbrake.ts';
import { bought, filingsRead, newsRead, rewrite, noStories, story } from '../helpers.ts';

let runs = 0;
/** On an evening whose news came, but for these. */
const candidatesStep = async (e: typeof env, run: Run, b: Part, refused?: string[]): ReturnType<typeof step> => { await newsRead(env.DB, run.runId, refused); return step(e, run, b); };
const fresh = (change: Partial<Run> = {}): Run => ({ runId: `c${++runs}`, accountId: 'a', londonDate: '2026-12-28', asOf: '2026-12-28T21:20:00.000Z', usSession: '2026-12-28', coinSession: '2026-12-27', universeVersion: 'v1', ...change });

/** A name in the universe with six closes at $100 and then one at `last`. */
const name = async (symbol: string, given: { assetClass?: 'us_equity' | 'crypto'; last?: number; session?: string; told?: Parameters<typeof filingsRead>[3] | 'never read' } = {}): Promise<void> => {
  const { assetClass = 'us_equity', last = 100, session = assetClass === 'crypto' ? '2026-12-27' : '2026-12-28', told = {} } = given;
  if (assetClass === 'us_equity' && told !== 'never read') await filingsRead(env.DB, symbol, '2026-12-28T21:17:00.000Z', told);
  await env.DB.prepare("INSERT INTO universe_members (id, universe_version, symbol, name, asset_class, grp, rank, qty_step, valid_from) VALUES (?1, 'v1', ?1, ?1, ?2, ?3, 1, '0.001', '2026-01-01')")
    .bind(symbol, assetClass, assetClass === 'crypto' ? 'crypto' : 'us').run();
  await env.DB.batch(Array.from({ length: 7 }, (_, k) => env.DB.prepare("INSERT INTO bars_daily (symbol, session_date, open, high, low, close, volume, price_source, fetched_at) VALUES (?1, date(?2, '-' || ?3 || ' days'), ?4, ?4, ?4, ?4, '1', IIF(instr(?1, '/'), 'alpaca_us', 'sip'), '2026-12-28T21:16:00.000Z')")
    .bind(symbol, session, k, String(k === 0 ? last : 100))));
};
const verdicts = async (run: Run, symbol: string, signals: string, { score = 7, bullish = 62, above = '12', quiet = null as number | null } = {}): Promise<void> => {
  const add = (check: string, signal: string, s: number | null, b: number | null, a: string | null): D1PreparedStatement =>
    env.DB.prepare("INSERT INTO verdicts (id, run_id, symbol, check_name, signal, label, score, bullish_pct, above_200d_pct, agent_call_id, created_at) VALUES (?1, ?2, ?3, ?4, ?5, 'x', ?6, ?7, ?8, IIF(?4 = 'technicals', NULL, ?1), 't')").bind(`${run.runId}:${symbol}:${check}`, run.runId, symbol, check, signal, s, b, a);
  const [f, s, t] = signals.split(' ') as [string, string, string];
  const call = (check: string): D1PreparedStatement =>
    env.DB.prepare("INSERT INTO agent_calls (id, run_id, symbol, agent, model, prompt_version, sheet_hash, outcome, created_at) VALUES (?1 || ':' || ?2 || ':' || ?3, ?1, ?2, ?3, 'm', '1', 'h', 'ok', 't')").bind(run.runId, symbol, check);
  await env.DB.batch([call('fundamentals'), call('sentiment'), add('fundamentals', f, score, null, null), add('sentiment', s, quiet, bullish, null), add('technicals', t, null, null, above)]);
};
type Part = Pick<Broker, 'positions' | 'openOrders' | 'asset'>;
const broker = ({ held = [] as string[], orders = [] as Partial<BrokerOrder>[], refuses = [] as string[] } = {}): Part & { asset: ReturnType<typeof vi.fn> } => ({
  positions: async () => held.map(symbol => ({ symbol, qty: 1_000_000_000n }) as BrokerPosition),
  openOrders: async () => orders as BrokerOrder[],
  asset: vi.fn(async (symbol: string) => (symbol === 'GONE' ? null : { symbol, tradable: !refuses.includes(symbol) })),
}) as never;
const rows = async (run: Run): Promise<Record<string, { agree: number; eligible: number; ineligible_reason: string | null; score: number; shortlisted: number }>> =>
  Object.fromEntries((await env.DB.prepare('SELECT * FROM candidates WHERE run_id = ?').bind(run.runId).all()).results.map(r => [r.symbol, r])) as never;

beforeEach(async () => { await env.DB.batch(['universe_members', 'bars_daily', 'watchlist_items'].map(t => env.DB.prepare(`DELETE FROM ${t}`))); });

test('every member gets a row; only what may be bought is eligible', async () => {
  const run = fresh();
  for (const s of ['GOOD', 'WEAK', 'MINUS', 'MUTE', 'HELD', 'WAITS', 'STOPPED', 'OLD']) await name(s, s === 'OLD' ? { session: '2026-12-24' } : {});
  await name('FAST', { last: 115.01 }); await name('EDGE', { last: 115 }); await name('BTC/USD', { assetClass: 'crypto', last: 125 });
  for (const s of ['GOOD', 'HELD', 'WAITS', 'STOPPED', 'OLD', 'FAST', 'EDGE', 'BTC/USD']) await verdicts(run, s, '+ + +');
  await verdicts(run, 'WEAK', '= = +'); await verdicts(run, 'MINUS', '+ + -');
  const b = broker({ held: ['HELD'], orders: [{ symbol: 'WAITS', side: 'buy', type: 'limit' }, { symbol: 'STOPPED', side: 'sell', type: 'stop' }] });
  expect(await candidatesStep(env, run, b)).toEqual({ items: 11, dropped: 0, costMicroUsd: 0, note: '3 eligible to buy, 4 shown to the manager' });
  const r = await rows(run);
  expect(Object.fromEntries(Object.entries(r).map(([s, x]) => [s, x.ineligible_reason]))).toEqual({
    GOOD: null, EDGE: null, STOPPED: 'An order is already open', 'BTC/USD': null,
    WEAK: 'Too few checks agree', MINUS: 'A check is negative', MUTE: 'Not enough history', HELD: 'Already held', WAITS: 'An order is already open', OLD: 'No fresh price', FAST: 'Rose too fast: waiting',
  });
  expect(r.GOOD).toMatchObject({ agree: 3, eligible: 1, score: 325_800, shortlisted: 1 }); // 300 + 21 + 2.4 + 2.4
  expect(r.HELD).toMatchObject({ eligible: 0, shortlisted: 1 });
  expect(r.WEAK).toMatchObject({ eligible: 0, shortlisted: 0 });
});

test('a grave word to the SEC keeps a share from being bought while it stands, and one whose filings are not known waits (ADR-024)', async () => {
  const run = fresh(), at = '2026-12-01T12:00:00.000Z';
  await name('NONE'); await name('PLAIN', { told: { told: [{ filedAt: at, items: '2.02,9.01' }] } });
  await name('WRONG', { told: { told: [{ filedAt: at, items: '4.02,9.01' }] } });
  await name('LONGAGO', { told: { told: [{ filedAt: '2026-09-29T12:00:00.000Z', items: '4.02' }] } }); // its 90 days ended on 27 December
  await name('BANKRUPT', { told: { told: [{ filedAt: '2025-12-29T12:00:00.000Z', items: '1.03' }] } }); // the last of 365 days: the reader has to look back so far
  await name('NUMBERLESS', { told: { told: [{ filedAt: at, items: null }] } });
  await name('FOREIGN', { told: { files: '6-K' } }); await name('BOTH', { told: { files: '6-K', told: [{ filedAt: at, items: '1.03' }] } });
  await name('UNREAD', { told: 'never read' }); await name('BTC/USD', { assetClass: 'crypto' });
  const all = ['NONE', 'PLAIN', 'WRONG', 'LONGAGO', 'BANKRUPT', 'NUMBERLESS', 'FOREIGN', 'BOTH', 'UNREAD', 'BTC/USD'];
  for (const s of all) await verdicts(run, s, '+ + +');
  // Read, but only after this evening's own moment: not known then.
  for (const s of ['UNREAD', 'NONE']) await filingsRead(env.DB, s, '2026-12-28T21:20:00.001Z');
  expect((await candidatesStep(env, run, broker())).note).toBe('5 eligible to buy, 5 shown to the manager; 3 not to be bought: what the company told the SEC; 2 not to be bought: its filings at the SEC were not read whole of late');
  const r = await rows(run), waits = "Whether the company told the SEC of something grave isn't known, so buying waits.";
  expect(Object.fromEntries(all.map(s => [s, r[s]!.ineligible_reason]))).toEqual({
    NONE: null, PLAIN: null, WRONG: "No buy before 1 Mar 2027: on 1 Dec the company told the SEC that earlier accounts can't be relied on.", LONGAGO: null, BANKRUPT: 'No buy before 29 Dec: on 29 Dec 2025 the company told the SEC of its bankruptcy or receivership.',
    NUMBERLESS: waits, FOREIGN: null, BOTH: 'No buy before 1 Dec 2027: on 1 Dec the company told the SEC of its bankruptcy or receivership.', UNREAD: waits, 'BTC/USD': null,
  });
});

test('negative news behind a burst of good news keeps a name from being bought, and the note counts it (ENG-040)', async () => {
  const run = fresh();
  for (const s of ['BEHIND', 'JUST', 'CLEAR', 'FEW', 'WEAK', 'MINUS']) await name(s);
  await verdicts(run, 'BEHIND', '+ = +', { quiet: 25 }); await verdicts(run, 'JUST', '+ + +', { quiet: 40 }); await verdicts(run, 'CLEAR', '+ = +', { quiet: 41 }); await verdicts(run, 'FEW', '+ = +');
  await verdicts(run, 'WEAK', '= = +', { quiet: 10 }); await verdicts(run, 'MINUS', '+ - +', { quiet: 10 });
  expect(await candidatesStep(env, run, broker())).toMatchObject({ note: '2 eligible to buy, 2 shown to the manager; 2 not to be bought: negative news behind a burst of good news' });
  expect(Object.fromEntries(Object.entries(await rows(run)).map(([s, r]) => [s, r.ineligible_reason]))).toEqual({ BEHIND: 'A check is negative', JUST: 'A check is negative', CLEAR: null, FEW: null, WEAK: 'A check is negative', MINUS: 'A check is negative' });
});

test('a dropped research verdict keeps a name out', async () => {
  const run = fresh();
  await name('A');
  await verdicts(run, 'A', '+ none +');
  await candidatesStep(env, run, broker());
  expect((await rows(run)).A).toMatchObject({ agree: 2, eligible: 0, ineligible_reason: 'No verdict' });
});

test('a coin known only by last night\'s half day cannot be bought', async () => {
  const run = fresh();
  await name('C/USD', { assetClass: 'crypto' }); await verdicts(run, 'C/USD', '+ + +');
  await rewrite(env.DB, 'bars_daily', "UPDATE bars_daily SET close = '5000', fetched_at = '2026-12-27T21:16:00.000Z' WHERE symbol = 'C/USD' AND session_date = '2026-12-27'");
  await candidatesStep(env, run, broker());
  expect((await rows(run))['C/USD']).toMatchObject({ eligible: 0, ineligible_reason: 'No fresh price' });
});

/** The agents' call that a verdict came from. */
const CALL = { run_id: '', symbol: '', agent: '', outcome: 'ok', reject_reason: null as string | null };
const linked = async (run: Run, symbol: string, check: string, call: Partial<typeof CALL> | null, stored = true): Promise<void> => {
  const id = `${run.runId}:${symbol}:${check}:call`;
  const c = { ...CALL, run_id: run.runId, symbol, agent: check, ...call };
  if (call && stored) await env.DB.prepare("INSERT INTO agent_calls (id, run_id, symbol, agent, model, prompt_version, sheet_hash, outcome, reject_reason, created_at) VALUES (?, ?, ?, ?, 'm', '1', 'h', ?, ?, 't')").bind(id, c.run_id, c.symbol, c.agent, c.outcome, c.reject_reason).run();
  await env.DB.prepare("INSERT INTO verdicts (id, run_id, symbol, check_name, signal, label, agent_call_id, created_at) VALUES (?, ?, ?, ?, '+', 'x', ?, 't')").bind(`${run.runId}:${symbol}:${check}`, run.runId, symbol, check, call && id).run();
};

test.each(['fundamentals', 'sentiment'])('a %s verdict counts for a buy only when its call proves that it is today\'s', async check => {
  const run = fresh();
  const other = check === 'sentiment' ? 'fundamentals' : 'sentiment';
  const old = 'A check is from an earlier day';
  const cases: [string, Partial<typeof CALL> | null, string | null, stored?: boolean][] = [
    ['OK', {}, null], ['REUSED', { outcome: 'reused' }, null],
    ['NOCALL', null, old], ['MISSING', {}, old, false], ['YESTERDAY', { run_id: 'the run before' }, old],
    ['ERROR', { outcome: 'error' }, old], ['REJECTED', { outcome: 'rejected', reject_reason: 'a figure is not in the sheet' }, old],
    ['SKIPPED', { outcome: 'skipped_budget' }, old], ['WORDED', { outcome: 'reused', reject_reason: 'budget; carried forward' }, old],
    ['CARRIED', { outcome: 'reused', reject_reason: 'carried forward: the budget is used up' }, old],
    ['OTHERNAME', { symbol: 'OK' }, old], ['OTHERCHECK', { agent: other }, old],
  ];
  for (const [symbol, call, , stored] of cases) {
    await name(symbol);
    await linked(run, symbol, check, call, stored); await linked(run, symbol, other, {}); await linked(run, symbol, 'technicals', null);
  }
  await candidatesStep(env, run, broker());
  const r = await rows(run);
  expect(Object.fromEntries(cases.map(([s]) => [s, r[s]!.ineligible_reason]))).toEqual(Object.fromEntries(cases.map(([s, , why]) => [s, why])));
  expect(r.CARRIED!.agree).toBe(3); // it still counts for a hold or a sell
});

test('a coin\'s leftover under an unknown name is noted like any other holding', async () => {
  const run = fresh();
  await name('A'); await verdicts(run, 'A', '+ + +');
  await env.DB.prepare("INSERT INTO bars_daily (symbol, session_date, open, high, low, close, volume, price_source, fetched_at) VALUES ('AUSD', '2026-12-28', '100', '100', '100', '100', '1', 'alpaca_us', '2026-12-28T21:16:00.000Z')").run();
  const { note } = await candidatesStep(env, run, { ...broker(), positions: async () => [{ symbol: 'AUSD', assetClass: 'crypto', qty: 1n, price: d('100'), valueCents: 0n }] });
  expect(note).toMatch(/so no buys: AUSD$/);
});

test('"No data" needs no call, and only as an equals sign (AGT-012)', async () => {
  const run = fresh();
  for (const [symbol, signal, label, callId] of [['NODATA', '=', 'No data', null], ['PLUS', '+', 'No data', null], ['OTHER', '=', 'Not enough news', null], ['LINKED', '=', 'No data', 'gone']] as const) {
    await name(symbol);
    await linked(run, symbol, 'fundamentals', {}); await linked(run, symbol, 'technicals', null);
    await env.DB.prepare("INSERT INTO verdicts (id, run_id, symbol, check_name, signal, label, agent_call_id, created_at) VALUES (?, ?, ?, 'sentiment', ?, ?, ?, 't')").bind(`${run.runId}:${symbol}:s`, run.runId, symbol, signal, label, callId).run();
  }
  await candidatesStep(env, run, broker());
  const r = await rows(run);
  const old = 'A check is from an earlier day';
  expect(Object.fromEntries(Object.entries(r).map(([s, x]) => [s, x.ineligible_reason]))).toEqual({ NODATA: null, PLUS: old, OTHER: old, LINKED: old });
});

test('what the broker holds or has on order that is not in the universe is noted, and the run goes on', async () => {
  const run = fresh();
  await name('A'); await verdicts(run, 'A', '+ + +');
  const b = broker({ held: ['GHOST'], orders: [{ symbol: 'BTCUSD', side: 'buy', type: 'limit' }, { symbol: 'GHOST', side: 'sell', type: 'stop' }] });
  expect(await candidatesStep(env, run, b)).toEqual({ items: 1, dropped: 0, costMicroUsd: 0, note: '1 eligible to buy, 1 shown to the manager; held or on order under a name that was never in the universe, so no buys: BTCUSD, GHOST' });
});

test('ENG-011: a pinned name that has left the list is researched and is no candidate, however good its signals', async () => {
  const run = fresh();
  await env.DB.prepare("INSERT INTO universe_members (id, universe_version, symbol, name, asset_class, grp, rank, qty_step, valid_from, valid_to) VALUES ('gone', 'v0', 'GONE', 'GONE', 'us_equity', 'us', 1, '0.001', '2025-01-01', '2026-01-01')").run();
  await name('AAA'); await verdicts(run, 'AAA', '+ + +'); await verdicts(run, 'GONE', '+ + +');
  await env.DB.prepare("INSERT INTO watchlist_items VALUES ('a', 1, 'GONE', 't')").run();
  await candidatesStep(env, run, broker());
  expect(Object.keys(await rows(run))).toEqual(['AAA']);
});
test('pinned names are always shown; the top twelve and no more', async () => {
  const run = fresh();
  const names = Array.from({ length: 15 }, (_, k) => `N${String(k).padStart(2, '0')}`);
  for (const [k, s] of names.entries()) { await name(s); await verdicts(run, s, '+ + +', { above: String(20 - k) }); }
  await name('PIN');
  await env.DB.batch([env.DB.prepare("INSERT INTO watchlist_items VALUES ('a', 1, 'PIN', 't')"), env.DB.prepare("INSERT INTO watchlist_items VALUES ('someone-else', 1, 'N14', 't')")]);
  const b = broker({ refuses: ['N03', 'N12'] });
  await candidatesStep(env, run, b);
  const r = await rows(run);
  expect(Object.keys(r).filter(s => r[s]!.shortlisted).sort()).toEqual([...names.filter(s => !['N03', 'N12'].includes(s)).slice(0, 12), 'PIN'].sort());
  expect(r.N03).toMatchObject({ eligible: 0, ineligible_reason: 'Not tradable at the broker' });
  expect(b.asset.mock.calls.map(c => c[0] as string).sort()).toEqual(names.slice(0, 14)); // each once, and only those in line
});

test('ENG-011: what is held stays before the manager when its pin is taken off', async () => {
  const run = fresh();
  await name('MINE'); await verdicts(run, 'MINE', '= = ='); await name('FREE'); await verdicts(run, 'FREE', '= = =');
  await candidatesStep(env, run, broker({ held: ['MINE'] }));
  expect(Object.entries(await rows(run)).map(([s, r]) => [s, r.shortlisted]).sort()).toEqual([['FREE', 0], ['MINE', 1]]);
});

test('any position is a holding, however small, but for a coin\'s leftover', async () => {
  const run = fresh();
  const held = [['DUST', '0.001', '10', 'us_equity'], ['LEFT/USD', '0.0999', '100', 'crypto'], ['TEN/USD', '0.1', '100', 'crypto'], ['SHORT/USD', '-0.001', '100', 'crypto']] as const;
  for (const [s, , , assetClass] of held) { await name(s, { assetClass }); await verdicts(run, s, '+ + +'); }
  for (const s of ['LEFT/USD', 'TEN/USD', 'SHORT/USD']) await env.DB.prepare("INSERT INTO bars_daily (symbol, session_date, open, high, low, close, volume, price_source, fetched_at) VALUES (?, '2026-12-28', '100', '100', '100', '100', '1', 'alpaca_us', '2026-12-28T21:16:00.000Z')").bind(s).run();
  for (const s of ['LEFT/USD', 'TEN/USD']) await bought(env.DB, run.accountId, s, '100');
  const positions = held.map(([symbol, qty, price, assetClass]) => ({ symbol, assetClass, qty: d(qty), price: d(price), valueCents: 999_999n })); // a stated value is never read
  await candidatesStep(env, run, { ...broker(), positions: async () => positions });
  expect(Object.fromEntries(Object.entries(await rows(run)).map(([s, r]) => [s, r.ineligible_reason]))).toEqual({ DUST: 'Already held', 'LEFT/USD': null, 'TEN/USD': 'Already held', 'SHORT/USD': 'Already held' });
});

test('a name the broker does not know is not bought', async () => {
  const run = fresh();
  await name('GONE'); await verdicts(run, 'GONE', '+ + +');
  await candidatesStep(env, run, broker());
  expect((await rows(run)).GONE).toMatchObject({ eligible: 0, ineligible_reason: 'Not tradable at the broker' });
});

test('on a day the US market is closed, coins only', async () => {
  const run = fresh({ usSession: null });
  await name('A'); await name('BTC/USD', { assetClass: 'crypto' });
  await verdicts(run, 'A', '+ + +'); await verdicts(run, 'BTC/USD', '+ + +');
  await candidatesStep(env, run, broker());
  const r = await rows(run);
  expect([r.A!.eligible, r['BTC/USD']!.eligible]).toEqual([0, 1]);
});

test('a second try changes nothing, even when positions and pins have moved on', async () => {
  const run = fresh();
  for (const s of ['A', 'B']) { await name(s); await verdicts(run, s, '+ + +'); }
  const first = await candidatesStep(env, run, broker());
  const before = await rows(run);
  expect(await candidatesStep(env, run, broker({ held: ['A'] }))).toEqual(first);
  expect(await rows(run)).toEqual(before);
});

test('a broker that does not answer stores nothing, so the step can run again', async () => {
  const run = fresh();
  await name('A'); await verdicts(run, 'A', '+ + +');
  const b = { ...broker(), asset: async () => { throw new Error('no answer'); } };
  await expect(candidatesStep(env, run, b)).rejects.toThrow('no answer');
  expect(await rows(run)).toEqual({});
  expect((await candidatesStep(env, run, broker())).items).toBe(1);
});

test('ADR-023: on an evening whose news was not read whole nothing new is to be bought, a share or a coin; a name without a story is no reason to wait', async () => {
  const silent = fresh(), whole = fresh();
  for (const s of ['ONE', 'TWO', 'ADA/USD']) { await name(s, s === 'ADA/USD' ? { assetClass: 'crypto' } : {}); await verdicts(silent, s, '+ + +'); await verdicts(whole, s, '+ + +'); }
  expect((await step(env, silent, broker())).note).toBe("0 eligible to buy, 0 shown to the manager; 3 not to be bought: tonight's news was not read whole");
  expect(new Set(Object.values(await rows(silent)).map(r => r.ineligible_reason))).toEqual(new Set(["Tonight's news could not be read, so buying waits."]));
  expect((await candidatesStep(env, whole, broker(), ['TWO'])).note).toBe("2 eligible to buy, 2 shown to the manager; 1 not to be bought: tonight's news was not read whole");
  expect((await rows(whole)).TWO!.ineligible_reason).toBe("Tonight's news could not be read, so buying waits.");
});

test('ADR-023: a headline counts for a company by the name everybody uses, for every share that has one; a word that is no name does not', async () => {
  const words = [...entities.names.filter(e => e.kind === 'stock')], stops = async (symbol: string, listed: string, headline: string): Promise<boolean> => {
    await story(env.DB, [symbol], headline, '2026-12-28T15:00:00.000Z');
    return (await newsStops(env.DB, [symbol], tradingRules(trading), '2026-12-28T21:00:00.000Z')).has(symbol) && listed !== '';
  };
  onTestFinished(() => noStories(env.DB));
  const missed: string[] = [];
  for (const e of words) if (!(await stops(e.symbol, e.name, `${e.name} under federal investigation`))) missed.push(e.symbol);
  expect(missed).toEqual([]);
  await noStories(env.DB);
  const strict = words.filter(e => e.strict && e.never.length);
  expect(strict.length).toBeGreaterThan(0);
  for (const e of strict) expect(await stops(e.symbol, e.name, `Fraud charges over ${e.never[0]!.toLowerCase()} elsewhere`), e.symbol).toBe(false);
});

test('ADR-023, the news brake: a grave headline about a name stops a new buy of it for some days, a share or a coin; nothing else of the news does', async () => {
  onTestFinished(() => noStories(env.DB));
  const run = fresh(), names = ['CLEAN', 'PROBED', 'MANY', 'NAMED', 'LATER', 'OLDNEWS', 'FIXED', 'POSED', 'FILED', 'TOLDTWO', 'ADA/USD'], at = '2026-12-28T15:00:00.000Z';
  for (const s of names) { await name(s, s === 'ADA/USD' ? { assetClass: 'crypto' } : s === 'TOLDTWO' ? { told: { told: [{ filedAt: '2026-12-01T12:00:00.000Z', items: '4.02' }] } } : {}); await verdicts(run, s, '+ + +'); }
  await story(env.DB, ['PROBED'], 'Regulator widens probe of PROBED', at);
  await story(env.DB, ['CLEAN'], 'Example Files For Chapter 11; 12 Stocks Moving Lower', at); // the other eleven are none of ours, so nothing of them is stored
  await story(env.DB, ['MANY', 'CLEAN', 'NAMED'], 'Stocks to watch: NAMED faces fraud charges', at); // only the one it names
  await story(env.DB, ['LATER'], 'LATER trading halted', '2026-12-28T20:00:00.000Z', { fetchedAt: '2026-12-28T21:20:00.001Z' }); // stored after this run began
  await story(env.DB, ['OLDNEWS'], 'OLDNEWS recalls 900 lamps', '2026-12-25T15:00:00.000Z');
  await story(env.DB, ['FIXED'], 'FIXED files for bankruptcy', at, { of: 'put-right' }); await story(env.DB, ['FIXED'], 'FIXED opens a bank branch', at, { of: 'put-right', fetchedAt: '2026-12-28T18:00:00.000Z' });
  await story(env.DB, ['POSED'], 'POSED files for bankruptcy', at, { source: 'SEC newsroom' });
  await story(env.DB, ['FILED'], 'FILED told of a delisting', at, { provider: 'sec' });
  await story(env.DB, ['TOLDTWO'], 'TOLDTWO recalls 900 lamps', at);
  await story(env.DB, ['ADA/USD'], 'Large exchange to delist ADA', at);
  expect((await candidatesStep(env, run, broker())).note).toBe('7 eligible to buy, 7 shown to the manager; 1 not to be bought: what the company told the SEC; 3 not to be bought: a grave headline');
  const r = await rows(run);
  expect(Object.fromEntries(names.map(s => [s, r[s]!.ineligible_reason]))).toEqual({
    CLEAN: null, MANY: null, LATER: null, OLDNEWS: null, FIXED: null, POSED: null, FILED: null,
    PROBED: 'No buy before 31 Dec: a headline of 28 Dec speaks of an investigation or charges.', NAMED: 'No buy before 2 Jan 2027: a headline of 28 Dec speaks of fraud.', 'ADA/USD': 'No buy before 2 Jan 2027: a headline of 28 Dec speaks of a delisting.',
    TOLDTWO: "No buy before 1 Mar 2027: on 1 Dec the company told the SEC that earlier accounts can't be relied on.",
  });
});
