// ENG-050 to ENG-054, ENG-060, ENG-061, ENG-071 to ENG-073, RSK-002, RSK-010, RSK-040 on the local database.
import { env as bindings } from 'cloudflare:workers';
import { afterAll, afterEach, beforeEach, expect, onTestFinished, test } from 'vitest';
import type { ManagerDecision } from '@pentad/core/manager';
import { parseDecimal as d } from '@pentad/core/decimal';
import type { BrokerAsset, BrokerOrder, BrokerPosition } from '../../src/broker/broker.ts';
import { journalVersion } from '../../src/broker/ledger.ts';
import type { Desk, Filings, GateState, Splits } from '../../src/broker/state.ts';
import { turnOn } from '../../src/broker/switch.ts';
import { publishStep as step, type PublishInput } from '../../src/pipeline/publish.ts';
import type { Run } from '../../src/pipeline/run.ts';
import { heldSymbols, isProtectiveStop, orderedSymbols } from '../../src/pipeline/state.ts';
import { bought, cameFrom, newsRead, rewrite, noStories, story } from '../helpers.ts';
import { breaches, type StoredProposal } from '../../../../scripts/breaches.mjs';
import trading from '../../../../config/trading.json';
import { sayYes } from '../passkeys.ts';

const env = { DB: bindings.DB, TRADING_MODE: 'paper' } as const;
/** The account as a test says it is, in place of what the broker says. */
interface Given { answer: PublishInput['answer']; state: GateState; broker: Pick<Desk['broker'], 'asset'>; whyNoBuys?: string }
/** What the provider lists for any share. Null: it could not be read. */
let splits: Awaited<ReturnType<Splits['of']>> = { readAt: '2026-12-29T21:00:00Z', splits: [] };
/** What any share's company told the SEC. The clock is the machine's own here, so the list is read at the moment it is asked for. */
let filings: Filings['of'] = () => Promise.resolve({ files: '8-K', readAt: new Date().toISOString(), filings: [] });
const deskOf = (broker: Given['broker']): Desk => ({ db: env.DB, broker, tradingMode: 'paper', now: () => new Date().toISOString(), splits: { of: () => Promise.resolve(splits) }, filings: { of: (symbol: string) => filings(symbol) } }) as unknown as Desk;
const publishStep = async (_: typeof env, run: Run, given: Given, read = (): Promise<GateState> => Promise.resolve(given.state)): ReturnType<typeof step> => {
  await runRow(run); // a publication is of a run that exists
  await newsRead(env.DB, run.runId); // and its news came
  return step(deskOf(given.broker), run, { answer: given.answer, whyNoBuys: () => Promise.resolve(given.whyNoBuys ?? null) }, read);
};
let runs = 0;
/** A run of its own for each test, and an account of its own, because the journal cannot be emptied. */
const fresh = (change: Partial<Run> = {}): Run => { runs++; return { runId: `p${runs}`, accountId: `acc${runs}`, londonDate: '2026-12-28', asOf: '2026-12-28T21:20:00.000Z', usSession: '2026-12-28', coinSession: '2026-12-27', universeVersion: 'v1', ...change }; };
const price = (symbol: string, date: string, close: string): Promise<unknown> =>
  env.DB.prepare("INSERT INTO bars_daily (symbol, session_date, open, high, low, close, volume, price_source, fetched_at) VALUES (?1, ?2, ?3, ?3, ?3, ?3, '1', IIF(instr(?1, '/'), 'alpaca_us', 'sip'), '2026-12-28T21:16:00.000Z')").bind(symbol, date, close).run();
const candidates = (run: Run, ...rows: [symbol: string, eligible: boolean][]): Promise<unknown> =>
  env.DB.batch(rows.map(([s, ok]) => env.DB.prepare("INSERT INTO candidates (id, run_id, symbol, agree, eligible, score, shortlisted, created_at) VALUES (?1 || ':' || ?2, ?1, ?2, 3, ?3, 1, 1, 't')").bind(run.runId, s, ok ? 1 : 0)));

const position = (symbol: string, qty: string, at: string, valueCents: bigint, assetClass: BrokerPosition['assetClass'] = 'us_equity'): BrokerPosition => ({ symbol, assetClass, qty: d(qty), price: d(at), valueCents });
const MERI = position('MERI', '40', '196.02', 784_080n);
// The mockup's evening: $102,420.00, of which $84,442.20 is cash, 0.2% down on the day.
const STATE: GateState = {
  mode: 'paper', isSafe: true, cashCents: 8_444_220n, reservedCents: 0n, positions: [MERI], openOrders: [], portfolioValueCents: 10_242_000n, previousCloseValueCents: 10_262_525n,
  netFlowsCents: 0n, buysStopped: false, killSwitchOn: false, approvedBuyIdsToday: [], canTrade: true, clock: null, busySymbols: new Set(), stopSymbols: new Set(), withoutStop: [], unanswered: 0, strangers: [],
};
const COIN: Partial<BrokerAsset> = { assetClass: 'crypto', qtyStep: d('0.0001'), priceStep: d('0.01') };
const asset = (over: Record<string, Partial<BrokerAsset> | null> = {}): Given['broker'] => ({
  asset: async symbol => (over[symbol] === null ? null : { symbol, assetClass: 'us_equity', tradable: true, fractionable: true, qtyStep: null, priceStep: null, minQty: null, ...over[symbol] }),
});
const say = (symbol: string, action: ManagerDecision['action'], weight_pct?: number): ManagerDecision => ({ symbol, action, reason: `Reason for ${symbol}.`, cited: [`${symbol}.T`], ...(weight_pct ? { weight_pct } : {}) });
const input = (decisions: ManagerDecision[] | null, state: Partial<GateState> = {}, assets = asset()): Given => ({ answer: decisions && { decisions, refused: [] }, state: { ...STATE, busySymbols: orderedSymbols(state.openOrders ?? []), stopSymbols: new Set((state.openOrders ?? []).filter(isProtectiveStop).map(o => o.symbol)), ...state }, broker: assets });
const all = async (sql: string, ...values: string[]): Promise<Record<string, unknown>[]> => (await env.DB.prepare(sql).bind(...values).all()).results;
const proposals = (run: Run) => all('SELECT * FROM proposals WHERE run_id = ? ORDER BY symbol', run.runId);
const refusals = async (run: Run) => Object.fromEntries((await all('SELECT symbol, reason FROM rejected_actions WHERE run_id = ?', run.runId)).map(r => [r.symbol, r.reason]));

beforeEach(async () => {
  filings = () => Promise.resolve({ files: '8-K', readAt: new Date().toISOString(), filings: [] });
  splits = { readAt: '2026-12-29T21:00:00Z', splits: [] };
  await env.DB.batch([
    env.DB.prepare('DELETE FROM bars_daily'), env.DB.prepare('DELETE FROM universe_members'),
    env.DB.prepare("INSERT INTO universe_members (id, universe_version, symbol, name, asset_class, grp, rank, qty_step, valid_from) SELECT value, 'v1', value, value, 'us_equity', 'us', 1, '0.001', '2026-01-01' FROM json_each('[\"KNOWN\",\"OPEN\",\"MERI\",\"DUST/USD\",\"S\",\"C/USD\"]')"),
  ]);
});

// The gate of Phase 4 holds stored proposals against the rules again, by code of its own. All that is published here must pass it;
// what a test bought beforehand is not published by anyone.
afterEach(async () => {
  const { results } = await bindings.DB.prepare(`SELECT p.symbol, p.side, p.qty, p.limit_price, p.stop_price, p.reference_price, p.initial_status AS status, (SELECT c.eligible FROM candidates c WHERE c.run_id = p.run_id AND c.symbol = p.symbol) AS eligible,
    v.checks_json AS checks, v.limits_json AS limits, v.portfolio_json AS portfolio FROM proposals p LEFT JOIN risk_reviews v ON v.proposal_id = p.id AND v.stage = 'proposed' WHERE p.id = p.run_id || ':' || p.symbol || ':proposal'`).all<StoredProposal>();
  for (const p of results) expect([p.symbol, p.side, breaches(p, trading)]).toEqual([p.symbol, p.side, []]);
  held += results.length;
});
let held = 0;
afterAll(() => { expect(held).toBeGreaterThan(10); }); // or the reading above proved nothing

test('the mockup\'s evening: buy NOVA at 4%, hold MERI (screens 14, 15, 17)', async () => {
  const run = fresh();
  await candidates(run, ['MERI', false], ['NOVA', true]);
  await price('NOVA', '2026-12-28', '412.60');
  expect(await publishStep(env, run, input([say('NOVA', 'buy', 4), say('MERI', 'hold')]))).toEqual({ items: 2, dropped: 0, costMicroUsd: 0, note: '1 waiting for approval; 0 blocked', whole: true });
  const [p] = await proposals(run);
  expect(p).toMatchObject({
    symbol: 'NOVA', side: 'buy', weight_bps: 400, notional_cents: 409_680, qty: '9.895', order_type: 'limit', limit_price: '414', stop_price: '379.6', max_cost_cents: 409_653,
    reference_price: '412.6', initial_status: 'awaiting_approval', mode: 'paper', call_id: `${run.runId}:NOVA`,
  });
  const [r] = await all('SELECT * FROM risk_reviews WHERE proposal_id = ?', p!.id as string);
  expect([r!.stage, r!.passed]).toEqual(['proposed', 5]);
  expect((JSON.parse(r!.checks_json as string) as { value: string }[]).map(c => c.value)).toEqual(['4% of 10%', '\u22128%', '1 of 3', '0.2% of 2%', 'Off']);
  expect(JSON.parse(r!.limits_json as string)).toEqual({ maxPositionBps: '1000', stopLossBps: '800', maxNewTradesPerDay: 3, dailyLossLimitBps: '200' });
  expect(JSON.parse(r!.portfolio_json as string)).toMatchObject({ portfolioValueCents: '10242000', cashCents: '8444220' });
  // RSK-010: what the pre-checks said is kept when they all pass, too.
  const pre = (JSON.parse(r!.portfolio_json as string) as { prechecks_result: { key: string; ok: boolean }[] }).prechecks_result;
  expect([pre.length, pre.filter(c => !c.ok)]).toEqual([13, []]);
  expect(await all('SELECT symbol, action, weight_bps, reason, cited, held, opened, note FROM calls WHERE run_id = ? ORDER BY symbol', run.runId)).toEqual([
    { symbol: 'MERI', action: 'hold', weight_bps: null, reason: 'Reason for MERI.', cited: '["MERI.T"]', held: 1, opened: 1, note: null },
    { symbol: 'NOVA', action: 'buy', weight_bps: 400, reason: 'Reason for NOVA.', cited: '["NOVA.T"]', held: 0, opened: 1, note: null },
  ]);
});

test('running the step again changes nothing, whatever has moved since', async () => {
  const run = fresh();
  await candidates(run, ['NOVA', true], ['BAD', false]);
  await price('NOVA', '2026-12-28', '412.60');
  const first = await publishStep(env, run, input([say('NOVA', 'buy', 4), say('BAD', 'buy', 4)]));
  const rows = async () => [await proposals(run), await all('SELECT * FROM calls WHERE run_id = ?', run.runId), await all('SELECT * FROM rejected_actions WHERE run_id = ?', run.runId), await all('SELECT r.* FROM risk_reviews r JOIN proposals p ON p.id = r.proposal_id WHERE p.run_id = ?', run.runId)];
  const before = await rows();
  expect(await publishStep(env, run, input([say('NOVA', 'buy', 4), say('BAD', 'buy', 4)], { cashCents: 0n }))).toEqual(first);
  expect(await rows()).toEqual(before);
});

test('a gate failure is a blocked proposal, with its reason; the others are not touched', async () => {
  const run = fresh();
  await candidates(run, ['A', true]);
  await price('A', '2026-12-28', '50');
  for (const [state, title] of [[{ buysStopped: true }, 'Daily loss limit reached'], [{ buysStopped: null }, 'Daily loss not known'], [{ approvedBuyIdsToday: ['x', 'y', 'z'] }, 'Daily trade limit reached'], [{ previousCloseValueCents: null }, 'Daily loss not known']] as [Partial<GateState>, string][]) {
    const one = fresh();
    await candidates(one, ['A', true]);
    expect((await publishStep(env, one, input([say('A', 'buy')], state))).note).toBe(`0 waiting for approval; 1 blocked${Object.values(state).includes(null) ? '; the account could not be read whole' : ''}`);
    const [p] = await proposals(one);
    expect(p!.initial_status).toBe('blocked');
    const checks = JSON.parse((await all('SELECT checks_json FROM risk_reviews WHERE proposal_id = ?', p!.id as string))[0]!.checks_json as string) as { ok: boolean; title?: string }[];
    expect(checks.filter(c => !c.ok).map(c => c.title)).toEqual([title]);
  }
});

test('a pre-check failure never becomes a proposal', async () => {
  const run = fresh();
  await candidates(run, ['CASH', true], ['OPEN', true], ['STALE', true]);
  await price('CASH', '2026-12-28', '50'); await price('OPEN', '2026-12-28', '50'); await price('STALE', '2026-12-24', '50');
  const open = { symbol: 'OPEN', side: 'buy', type: 'limit' } as BrokerOrder;
  const { dropped } = await publishStep(env, run, input([say('CASH', 'buy'), say('OPEN', 'buy'), say('STALE', 'buy')], { cashCents: 500_000n, reservedCents: 90_320n, openOrders: [open] }));
  expect(dropped).toBe(2); // after what is reserved, $4,096.80 is left: exactly CASH's maximum cost
  expect((await proposals(run)).map(p => p.symbol)).toEqual(['CASH']);
  expect(await refusals(run)).toEqual({ OPEN: 'An order for this name is already open.', STALE: 'No fresh price.' });
  const short = fresh(); // one cent less
  await candidates(short, ['CASH', true]);
  await publishStep(env, short, input([say('CASH', 'buy')], { cashCents: 500_000n, reservedCents: 90_321n }));
  expect(await refusals(short)).toEqual({ CASH: 'Not enough cash for the maximum cost.' });
});

test('an order or a holding under a name Pentad does not know stops the buys, and not the sales', async () => {
  await price('A', '2026-12-28', '50'); await price('MERI', '2026-12-28', '196.02');
  const order = (symbol: string, side: 'buy' | 'sell', type: string) => ({ symbol, side, type }) as BrokerOrder;
  for (const [orders, buys, more] of [[[order('BTCUSD', 'buy', 'limit')], 0], [[order('BTCUSD', 'sell', 'market')], 0], [[order('GHOST', 'sell', 'stop')], 1], [[order('KNOWN', 'buy', 'limit')], 1], [[], 0, position('BTCUSD', '0.5', '90000', 4_500_000n, 'crypto')], [[], 1, position('KNOWN', '1', '50', 5000n)]] as [BrokerOrder[], number, BrokerPosition?][]) {
    const one = fresh();
    await candidates(one, ['A', true], ['MERI', false]);
    await publishStep(env, one, input([say('A', 'buy'), say('MERI', 'sell')], { openOrders: orders, positions: [MERI, ...(more ? [more] : [])] }));
    expect((await proposals(one)).map(p => p.symbol)).toEqual(buys ? ['A', 'MERI'] : ['MERI']);
    expect(await refusals(one)).toEqual(buys ? {} : { A: 'Held or on order under a name Pentad does not know: BTCUSD.' });
  }
});

test('a share\'s bar from before the close is not a price to buy at', async () => {
  const run = fresh();
  await candidates(run, ['A', true]);
  await price('A', '2026-12-28', '50');
  await rewrite(env.DB, 'bars_daily', "UPDATE bars_daily SET fetched_at = '2026-12-28T15:00:00.000Z'");
  await publishStep(env, run, input([say('A', 'buy')]));
  expect(await refusals(run)).toEqual({ A: 'No fresh price.' });
});

test('a name that was not eligible to buy is not bought, whatever the manager says', async () => {
  const run = fresh();
  await candidates(run, ['YES', true], ['NO', false]);
  await price('YES', '2026-12-28', '50'); await price('NO', '2026-12-28', '50');
  await publishStep(env, run, input([say('NO', 'buy'), say('YES', 'buy')]));
  expect((await proposals(run)).map(p => p.symbol)).toEqual(['YES']);
  expect(await refusals(run)).toEqual({ NO: 'not eligible to buy' });
});

test('a price fetched after the run is not used, for a share or a coin', async () => {
  const run = fresh();
  await candidates(run, ['A', true], ['C/USD', true], ['LATE', true]);
  for (const s of ['A', 'C/USD']) await price(s, '2026-12-28', '50');
  await env.DB.prepare("INSERT INTO bars_daily (symbol, session_date, open, high, low, close, volume, price_source, fetched_at) SELECT value, '2026-12-28', '99', '99', '99', '99', '1', 'sip', '2026-12-28T21:20:00.001Z' FROM json_each('[\"A\",\"C/USD\",\"LATE\"]')").run();
  await publishStep(env, run, input([say('A', 'buy'), say('C/USD', 'buy'), say('LATE', 'buy')], {}, asset({ 'C/USD': COIN })));
  expect((await proposals(run)).map(p => [p.symbol, p.reference_price])).toEqual([['A', '50'], ['C/USD', '50']]);
  expect(await refusals(run)).toEqual({ LATE: 'No fresh price.' });
});

test('one name the broker cannot describe is refused, and the others go on', async () => {
  const run = fresh();
  await candidates(run, ...['A', 'GONE', 'HALT', 'ZERO/USD'].map(s => [s, true] as [string, boolean]));
  for (const s of ['A', 'GONE', 'HALT', 'ZERO/USD']) await price(s, '2026-12-28', '50');
  await publishStep(env, { ...run }, input([say('GONE', 'buy'), say('HALT', 'buy'), say('ZERO/USD', 'buy')], {}, asset({ GONE: null, HALT: { tradable: false }, 'ZERO/USD': { ...COIN, priceStep: 0n } })));
  expect(await refusals(run)).toEqual({ GONE: 'Not known to the broker.', HALT: 'Not tradable at the broker.', 'ZERO/USD': 'The size of an order could not be worked out.' });
  expect(await proposals(run)).toEqual([]);
});

test('a coin is bought at its price now, with a limit 1% above; yesterday\'s close will not do', async () => {
  const run = fresh();
  await candidates(run, ['ORBT/USD', true], ['OLD/USD', true]);
  await price('ORBT/USD', '2026-12-27', '40'); await price('ORBT/USD', '2026-12-28', '57.30'); await price('OLD/USD', '2026-12-27', '40');
  await publishStep(env, run, input([say('ORBT/USD', 'buy', 4), say('OLD/USD', 'buy', 4)], {}, asset({ 'ORBT/USD': COIN, 'OLD/USD': COIN })));
  // $4,096.80 at a $57.87 limit is 70.7931 coins: $4,096.80 (4,096.7967, rounded up). The stop is 8% below $57.30.
  expect(await proposals(run)).toMatchObject([{ symbol: 'ORBT/USD', order_type: 'limit', reference_price: '57.3', limit_price: '57.87', qty: '70.7931', max_cost_cents: 409_680, stop_price: '52.72' }]);
  expect(await refusals(run)).toEqual({ 'OLD/USD': 'No fresh price.' });
});

test('a sale is the whole position: a share exactly, a coin down to its step', async () => {
  const run = fresh();
  await candidates(run, ['S', false], ['C/USD', false]);
  await price('S', '2026-12-28', '10'); await price('C/USD', '2026-12-28', '57.30');
  const positions = [position('S', '1.000000001', '10', 1000n), position('C/USD', '0.99754321', '57.30', 5716n, 'crypto')];
  const stops = positions.map(p => ({ symbol: p.symbol, side: 'sell', type: 'stop' }) as BrokerOrder);
  await publishStep(env, run, input([say('S', 'sell'), say('C/USD', 'sell')], { positions, openOrders: stops, buysStopped: true }, asset({ 'C/USD': COIN })));
  expect((await proposals(run)).map(p => [p.symbol, p.side, p.qty, p.order_type, p.limit_price, p.max_cost_cents, p.initial_status])).toEqual([
    ['C/USD', 'sell', '0.9975', 'market', null, null, 'awaiting_approval'], ['S', 'sell', '1.000000001', 'market', null, null, 'awaiting_approval'],
  ]);
});

test('what is held is judged now: a stop has sold one name, and a coin may be bought again beside its leftover', async () => {
  const run = fresh();
  await candidates(run, ['SOLD', false], ['DUST/USD', true]);
  await price('DUST/USD', '2026-12-28', '50');
  await bought(env.DB, run.accountId, 'DUST/USD', '50');
  const positions = [position('DUST/USD', '0.00005', '50', 0n, 'crypto'), MERI];
  await publishStep(env, run, input([say('SOLD', 'sell'), say('DUST/USD', 'buy')], { positions }, asset({ 'DUST/USD': COIN })));
  expect((await proposals(run)).map(p => [p.symbol, p.side, p.initial_status])).toEqual([['DUST/USD', 'buy', 'awaiting_approval']]);
  expect(await refusals(run)).toEqual({});
  // MERI is held but was not on the list: it holds, and says why.
  expect(await all('SELECT symbol, action, held, note FROM calls WHERE run_id = ? ORDER BY symbol', run.runId)).toEqual([
    { symbol: 'DUST/USD', action: 'buy', held: 0, note: 'no size given: default used' }, { symbol: 'MERI', action: 'hold', held: 1, note: 'no decision: held by default' }, { symbol: 'SOLD', action: 'sell', held: 0, note: 'not held: nothing to sell' },
  ]);
});

test('a leftover takes two prices that agree: the broker\'s and our own', async () => {
  const run = fresh(), unknown = fresh(), dear = fresh();
  await bought(env.DB, run.accountId, 'C/USD', '100'); await bought(env.DB, dear.accountId, 'C/USD', '200');
  const cases: [why: string, qty: string, broker: string | null, ours: string | null, held: boolean][] = [
    ['both small', '0.05', '100', '100', false],
    ['$4,500, the broker a thousand times too low', '45', '0.1', '100', true],
    ['$4,500, our own a thousand times too low', '45', '100', '0.1', true],
    ['$9 at the broker, $10.08 at our own', '0.09', '100', '112', true],
    ['both small, 25% apart', '0.05', '100', '125', false],
    ['both small, a little over 25% apart', '0.05', '100', '125.01', true],
    ['the other way round', '0.05', '125.01', '100', true],
    ['no stored price', '0.05', '100', null, true],
    ['no price at the broker', '0.05', null, '100', true],
  ];
  for (const [why, qty, broker, ours, held] of cases) {
    await env.DB.prepare('DELETE FROM bars_daily').run();
    await price('C/USD', '2026-12-27', '100'); // yesterday's is not fresh
    if (ours) await price('C/USD', '2026-12-28', ours);
    const p = { ...position('C/USD', qty, '1', 0n, 'crypto'), price: broker === null ? null : d(broker) };
    expect((await heldSymbols(env.DB, run, [p], 1_000n)).has('C/USD'), why).toBe(held);
  }
  // What was paid says so as well, and has to be known.
  await env.DB.prepare('DELETE FROM bars_daily').run(); await price('C/USD', '2026-12-28', '100');
  for (const [one, held] of [[run, false], [unknown, true], [dear, true]] as const) expect((await heldSymbols(env.DB, one, [position('C/USD', '0.05', '100', 0n, 'crypto')], 1_000n)).has('C/USD')).toBe(held);
});

test('a sale that is not made always leaves a reason', async () => {
  const run = fresh();
  await candidates(run, ['BIG/USD', false], ['CRUMB/USD', false], ['GONE', false]);
  await price('BIG/USD', '2026-12-28', '100'); await price('CRUMB/USD', '2026-12-28', '100');
  await bought(env.DB, run.accountId, 'CRUMB/USD', '100');
  const positions = [position('BIG/USD', '45', '0.1', 450n, 'crypto'), position('CRUMB/USD', '0.05', '100', 500n, 'crypto')]; // BIG is really worth $4,500
  await publishStep(env, run, input(['BIG/USD', 'CRUMB/USD', 'GONE'].map(s => say(s, 'sell')), { positions }, asset({ 'BIG/USD': COIN, 'CRUMB/USD': COIN })));
  expect(await proposals(run)).toEqual([]);
  expect(await all('SELECT symbol, held, note FROM calls WHERE run_id = ? ORDER BY symbol', run.runId)).toEqual([
    { symbol: 'BIG/USD', held: 1, note: null }, { symbol: 'CRUMB/USD', held: 0, note: 'what is held is less than the smallest order: it cannot be sold' }, { symbol: 'GONE', held: 0, note: 'not held: nothing to sell' },
  ]);
  expect(await refusals(run)).toEqual({ 'BIG/USD': "Below the broker's minimum order value." });
  const quiet = fresh(); // and with no decision at all, the real holding holds
  await candidates(quiet, ['BIG/USD', false]);
  await bought(env.DB, quiet.accountId, 'CRUMB/USD', '100');
  await publishStep(env, quiet, input([], { positions }));
  expect(await all('SELECT symbol, action, note FROM calls WHERE run_id = ?', quiet.runId)).toEqual([{ symbol: 'BIG/USD', action: 'hold', note: 'no decision: held by default' }]);
});

test('an old stop still open beside a crumb holds up the buy, and no sale', async () => {
  const run = fresh();
  await candidates(run, ['DUST/USD', true]); await price('DUST/USD', '2026-12-28', '50'); await bought(env.DB, run.accountId, 'DUST/USD', '50');
  const stop = { symbol: 'DUST/USD', side: 'sell', type: 'stop_limit' } as BrokerOrder;
  await publishStep(env, run, input([say('DUST/USD', 'buy')], { positions: [position('DUST/USD', '0.00005', '50', 0n, 'crypto')], openOrders: [stop] }, asset({ 'DUST/USD': COIN })));
  expect([await proposals(run), await refusals(run)]).toEqual([[], { 'DUST/USD': 'An order for this name is already open.' }]);
});

test('a coin holding worth the smallest order blocks a buy, and a leftover under an unknown name still stops the buys', async () => {
  await price('DUST/USD', '2026-12-28', '50'); await price('A', '2026-12-28', '50');
  for (const [p, why] of [[position('DUST/USD', '0.2', '50', 0n, 'crypto'), { 'DUST/USD': 'already held' }], [position('DUSTUSD', '0.00005', '50', 0n, 'crypto'), { 'DUST/USD': 'Held or on order under a name Pentad does not know: DUSTUSD.' }]] as const) {
    const run = fresh();
    await candidates(run, ['DUST/USD', true]);
    await publishStep(env, run, input([say('DUST/USD', 'buy')], { positions: [p] }, asset({ 'DUST/USD': COIN })));
    expect(await proposals(run)).toEqual([]);
    expect(await refusals(run)).toEqual(why);
  }
});

test('no answer from the manager: every held name holds, nothing is bought', async () => {
  const run = fresh();
  await candidates(run, ['MERI', false], ['NOVA', true]);
  expect((await publishStep(env, run, input(null))).note).toBe('0 waiting for approval; 0 blocked; no answer from the manager');
  expect(await all('SELECT symbol, action FROM calls WHERE run_id = ?', run.runId)).toEqual([{ symbol: 'MERI', action: 'hold' }]);
});

test('a sale whose reason failed its check is a Hold that says so', async () => {
  const run = fresh();
  await candidates(run, ['MERI', false], ['NOVA', true], ['X', true]);
  const refused = [{ symbol: 'MERI', action: 'sell', reason: 'a figure is not in its sheet' }, { symbol: 'NOVA', action: 'buy', reason: 'banned words' }, { symbol: 'X', action: 'sell', reason: 'banned words' }];
  expect(await publishStep(env, run, { ...input([]), answer: { decisions: [], refused } })).toMatchObject({ items: 1, dropped: 3 });
  expect(await all('SELECT symbol, action, note FROM calls WHERE run_id = ?', run.runId)).toEqual([{ symbol: 'MERI', action: 'hold', note: "asked to sell, but the manager's reason failed its check" }]);
  expect(await refusals(run)).toEqual({ MERI: 'a figure is not in its sheet', NOVA: 'banned words', X: 'banned words' });
  const twice = fresh(); // one that failed and one that did not: decided twice
  await candidates(twice, ['MERI', false]);
  await publishStep(env, twice, { ...input([]), answer: { decisions: [say('MERI', 'sell')], refused: refused.slice(0, 1) } });
  expect(await proposals(twice)).toEqual([]);
  expect((await all('SELECT reason FROM rejected_actions WHERE run_id = ? ORDER BY reason', twice.runId)).map(r => r.reason)).toEqual(['a figure is not in its sheet', 'more than one decision for this name']);
  const bought = fresh(); // a held name whose refused decision was no sale
  await candidates(bought, ['MERI', false]);
  await publishStep(env, bought, { ...input([]), answer: { decisions: [], refused: [{ symbol: 'MERI', action: 'hold', reason: 'banned words' }] } });
  expect(await all('SELECT note FROM calls WHERE run_id = ?', bought.runId)).toEqual([{ note: 'no decision: held by default' }]);
});

test('with the switch on, or unknown, calls are kept and nothing is proposed (ENG-073)', async () => {
  await price('NOVA', '2026-12-28', '412.60');
  for (const [killSwitchOn, note] of [[true, 'trading is stopped: no proposals'], [null, 'the kill switch could not be read: no proposals; the account could not be read whole']] as const) {
    const run = fresh();
    await candidates(run, ['NOVA', true]);
    const result = await publishStep(env, run, input([say('NOVA', 'buy', 4)], { killSwitchOn }));
    expect([result.items, result.note]).toEqual([2, `0 waiting for approval; 0 blocked; ${note}`]);
    expect(await proposals(run)).toEqual([]);
  }
});

test('a new run ends what waited from the last one, and nothing else (ENG-072)', async () => {
  const old = fresh();
  await price('A', '2026-12-28', '50');
  const names = ['WAITS', 'APPROVED', 'FAILED', 'SKIPPED', 'SENT', 'BLOCKED'];
  await Promise.all(names.map(s => cameFrom(env.DB, old.runId, old.accountId, { id: old.runId + s, symbol: s })));
  await env.DB.batch(names.map(s => env.DB.prepare("INSERT INTO proposals (id, run_id, account_id, call_id, symbol, side, qty, order_type, reference_price, initial_status, mode, created_at) VALUES (?1 || ?2, ?1, ?3, ?1 || ?2, ?2, 'buy', '1', 'limit', '1', ?4, 'paper', 't')").bind(old.runId, s, old.accountId, s === 'BLOCKED' ? 'blocked' : 'awaiting_approval')));
  const event = (s: string, status: string) => env.DB.prepare("INSERT INTO proposal_events (id, proposal_id, status, created_at) VALUES (?1 || ?2, ?1, ?2, 't')").bind(old.runId + s, status);
  await env.DB.batch([event('APPROVED', 'approved'), event('FAILED', 'failed_recheck'), event('SKIPPED', 'skipped'), event('SENT', 'approved')]);
  await sayYes(env.DB, `${old.runId}SENT`, 't');
  await event('SENT', 'confirmed').run();
  const other = fresh(); // someone else's account
  await cameFrom(env.DB, 'x', other.accountId);
  await env.DB.prepare("INSERT INTO proposals (id, run_id, account_id, call_id, symbol, side, qty, order_type, reference_price, initial_status, mode, created_at) VALUES ('other', 'x', ?, 'c', 'A', 'buy', '1', 'limit', '1', 'awaiting_approval', 'paper', 't')").bind(other.accountId).run();

  const next = fresh({ accountId: old.accountId });
  await candidates(next, ['A', true]);
  await publishStep(env, next, input([say('A', 'buy')]));
  const status = Object.fromEntries((await all('SELECT symbol, status FROM v_proposal_status WHERE account_id = ?', old.accountId)).map(r => [r.symbol, r.status]));
  expect(status).toEqual({ WAITS: 'expired', APPROVED: 'expired', FAILED: 'expired', SKIPPED: 'skipped', SENT: 'confirmed', BLOCKED: 'blocked', A: 'awaiting_approval' });
  expect(await env.DB.prepare("SELECT status FROM v_proposal_status WHERE proposal_id = 'other'").first('status')).toBe('awaiting_approval');
});

test('a run that fails before it publishes leaves the last proposals alone (ENG-071)', async () => {
  const run = fresh();
  await candidates(run, ['NOVA', true]);
  await price('NOVA', '2026-12-28', '412.60');
  await publishStep(env, run, input([say('NOVA', 'buy', 4)]));
  const next = fresh({ accountId: run.accountId });
  await candidates(next, ['NOVA', true]);
  await expect(publishStep(env, next, { ...input([say('NOVA', 'buy', 4)]), broker: { asset: async () => { throw new Error('no answer'); } } })).rejects.toThrow('no answer');
  expect(await all('SELECT status FROM v_proposal_status WHERE account_id = ?', run.accountId)).toEqual([{ status: 'awaiting_approval' }]);
  expect(await all('SELECT id FROM calls WHERE run_id = ?', next.runId)).toEqual([]);
});

const wholeRun = async (run: Run): Promise<unknown[]> => [
  await proposals(run), ...await Promise.all(['calls', 'rejected_actions', 'publications'].map(t => all(`SELECT * FROM ${t} WHERE ${t === 'publications' ? 'id' : 'run_id'} = ?`, run.runId))),
];
const runRow = (run: Run): Promise<unknown> =>
  env.DB.prepare("INSERT INTO runs (id, account_id, london_date, universe_version, rules_hash, prompt_version, created_at) SELECT ?1, ?2, ?3, 'v1', 'h', '1', 't' WHERE NOT EXISTS (SELECT 1 FROM runs WHERE id = ?1 OR (account_id = ?2 AND london_date = ?3))").bind(run.runId, run.accountId, run.londonDate).run();

test('the switch goes on between the reading and the writing: it starts over, and proposes nothing', async () => {
  const run = fresh();
  await candidates(run, ['NOVA', true]); await price('NOVA', '2026-12-28', '412.60');
  const given = input([say('NOVA', 'buy', 4)]);
  let reads = 0;
  const { note } = await publishStep(env, run, given, async () => {
    if (++reads > 1) return { ...given.state, killSwitchOn: true };
    await turnOn(env.DB, run.accountId, 'owner', 'x', new Date().toISOString()); // after this try has read the switch as off
    return given.state;
  });
  expect([reads, note]).toEqual([2, '0 waiting for approval; 0 blocked; trading is stopped: no proposals']);
  expect(await proposals(run)).toEqual([]);
  expect((await all('SELECT id FROM calls WHERE run_id = ?', run.runId))).toHaveLength(2);
});

test('an order that fills in between starts it over; a journal that never rests fails the step and writes nothing', async () => {
  const run = fresh();
  await candidates(run, ['NOVA', true]); await price('NOVA', '2026-12-28', '412.60');
  await cameFrom(env.DB, `old-${run.runId}`, run.accountId);
  await env.DB.prepare("INSERT INTO proposals (id, run_id, account_id, call_id, symbol, side, qty, order_type, reference_price, initial_status, mode, created_at) VALUES (?1 || 'old', 'old-' || ?1, ?2, 'c', 'OLD', 'buy', '1', 'limit', '1', 'awaiting_approval', 'paper', 't')").bind(run.runId, run.accountId).run();
  const given = input([say('NOVA', 'buy', 4)]);
  let n = 0;
  const event = (): Promise<unknown> => env.DB.prepare("INSERT INTO order_events (id, order_id, status, created_at) VALUES (?, 'o', 'filled', 't')").bind(`${run.runId}-${++n}`).run();
  await expect(publishStep(env, run, given, async () => { await event(); return given.state; })).rejects.toThrow('the journal kept changing');
  expect(await wholeRun(run)).toEqual([[], [], [], []]);
  expect(await all('SELECT status FROM v_proposal_status WHERE account_id = ?', run.accountId)).toEqual([{ status: 'awaiting_approval' }]); // the old one is not expired either
  const before = await journalVersion(env.DB);
  let reads = 0;
  await publishStep(env, run, given, async () => { if (++reads === 1) await event(); return given.state; });
  expect([reads, await journalVersion(env.DB) !== before, (await proposals(run)).length]).toEqual([2, true, 1]);
});

test('two tries at the same moment publish once', async () => {
  const run = fresh();
  await candidates(run, ['NOVA', true], ['BAD', false]); await price('NOVA', '2026-12-28', '412.60');
  const [a, b] = await Promise.all([1, 2].map(k => publishStep(env, run, input([say('NOVA', 'buy', k + 2), say('BAD', 'buy')]))));
  expect(a).toEqual(b);
  expect((await wholeRun(run)).map(rows => (rows as unknown[]).length)).toEqual([1, 3, 1, 1]);
});

test('an evening without a single call is published once too', async () => {
  const run = fresh();
  const first = await publishStep(env, run, input([], { positions: [] }));
  expect(first).toEqual({ items: 0, dropped: 0, costMicroUsd: 0, note: '0 waiting for approval; 0 blocked', whole: true });
  await candidates(run, ['NOVA', true]); await price('NOVA', '2026-12-28', '412.60');
  expect(await publishStep(env, run, input([say('NOVA', 'buy', 4)]))).toEqual(first);
  expect(await proposals(run)).toEqual([]);
});

test('an older run never ends a newer one\'s proposals, whichever comes to publish first', async () => {
  const today = fresh(), yesterday = fresh({ accountId: today.accountId, londonDate: '2026-12-27' });
  await runRow(today); await runRow(yesterday);
  for (const run of [today, yesterday]) await candidates(run, ['NOVA', true]);
  await price('NOVA', '2026-12-28', '412.60');
  await publishStep(env, today, input([say('NOVA', 'buy', 4)]));
  expect(await publishStep(env, yesterday, input([say('NOVA', 'sell'), say('MERI', 'sell')]))).toEqual({ items: 0, dropped: 0, costMicroUsd: 0, note: 'a newer run is already published: nothing was', whole: true });
  expect(await wholeRun(yesterday)).toEqual([[], [], [], []]);
  expect(await all('SELECT symbol, status FROM v_proposal_status WHERE account_id = ?', today.accountId)).toEqual([{ symbol: 'NOVA', status: 'awaiting_approval' }]);
  // The newer run publishes while the older one is at work.
  const newer = fresh(), older = fresh({ accountId: newer.accountId, londonDate: '2026-12-27' });
  await runRow(newer); await runRow(older); await candidates(newer, ['NOVA', true]);
  const { note } = await publishStep(env, older, input([say('MERI', 'sell')]), async () => { await publishStep(env, newer, input([say('NOVA', 'buy', 4)])); return STATE; });
  expect(note).toBe('a newer run is already published: nothing was');
  expect(await all('SELECT symbol, status FROM v_proposal_status WHERE account_id = ?', newer.accountId)).toEqual([{ symbol: 'NOVA', status: 'awaiting_approval' }]);
});

test('what is not known blocks a buy, and says so; without the positions nothing is published', async () => {
  await price('A', '2026-12-28', '50');
  for (const [state, reason] of [[{ cashCents: null }, 'The cash could not be read.'], [{ openOrders: null, busySymbols: null, reservedCents: null }, 'The open orders could not be read.'], [{ reservedCents: null }, 'Not enough cash for the maximum cost.'], [{ portfolioValueCents: null }, "The portfolio's value could not be worked out."],
    [{ busySymbols: null }, 'An order for this name is already open.'], [{ mode: null }, 'The account is not the kind the trading mode says.'], [{ canTrade: null }, 'Not tradable at the broker.'], [{ canTrade: false }, 'Not tradable at the broker.']] as [Partial<GateState>, string][]) {
    const run = fresh();
    await candidates(run, ['A', true]);
    await publishStep(env, run, input([say('A', 'buy', 4)], state));
    expect([await refusals(run), await proposals(run)], Object.keys(state)[0]).toEqual([{ A: reason }, []]);
  }
  const run = fresh();
  await expect(publishStep(env, run, input([], { positions: null }))).rejects.toThrow('the positions could not be read');
  expect(await wholeRun(run)).toEqual([[], [], [], []]);
});

test('settings that allow no buy: buys are refused with the reason, sales go on', async () => {
  const run = fresh();
  await candidates(run, ['A', true], ['MERI', false]);
  await price('A', '2026-12-28', '50'); await price('MERI', '2026-12-28', '196.02');
  const { note } = await publishStep(env, run, { ...input([say('A', 'buy', 4), say('MERI', 'sell')]), whyNoBuys: 'Settings: X is not set' });
  expect(note).toBe('1 waiting for approval; 0 blocked; no buys: Buying is off. Settings: X is not set');
  expect([(await proposals(run)).map(p => p.symbol), await refusals(run)]).toEqual([['MERI'], { A: 'Buying is off. Settings: X is not set' }]);
});

test('a call opens only when the action on a name changes (docs/34)', async () => {
  const one = fresh();
  let day = 28;
  const next = (): Run => fresh({ accountId: one.accountId, londonDate: `2026-12-${++day}` });
  const opened: unknown[] = [];
  for (const [run, action] of [[one, 'hold'], [next(), 'hold'], [next(), 'sell'], [next(), 'sell'], [next(), 'hold']] as const) {
    await candidates(run, ['MERI', false]);
    await price('MERI', '2026-12-28', '196.02').catch(() => undefined);
    await publishStep(env, run, input([say('MERI', action)]));
    opened.push((await all('SELECT opened FROM calls WHERE run_id = ?', run.runId))[0]!.opened);
  }
  expect(opened).toEqual([1, 0, 1, 0, 1]);
});

test('a day the US market is closed proposes no share, neither to buy nor to sell; a coin as ever (ARC-004)', async () => {
  const run = fresh({ usSession: null });
  await candidates(run, ['NOVA', true], ['C/USD', true], ['MERI', false]);
  await price('NOVA', '2026-12-24', '412.60'); await price('MERI', '2026-12-24', '196.02'); await price('C/USD', '2026-12-28', '50');
  await publishStep(env, run, input([say('NOVA', 'buy', 4), say('MERI', 'sell'), say('C/USD', 'buy', 4)], {}, asset({ 'C/USD': COIN })));
  expect((await proposals(run)).map(p => [p.symbol, p.side])).toEqual([['C/USD', 'buy']]);
  expect(await refusals(run)).toEqual({ MERI: 'No fresh price.', NOVA: 'No fresh price.' });
});

test('RSK-033: no buy of a share is proposed with a split coming, or while that cannot be read; a coin and a sale are not asked about', async () => {
  const day = (n: number): string => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10), split = (exDate: string): void => { splits = { readAt: '2026-12-29T21:00:00Z', splits: [{ exDate, factor: 2, kind: 'forward_split' }] }; };
  for (const [prepare, reason] of [[() => { split(day(3)); }, /^NOVA splits on /], [() => { splits = null; }, /^Whether a split is coming could not be read\.$/], [() => { split(day(30)); }, null]] as const) {
    prepare();
    const run = fresh();
    await candidates(run, ['MERI', false], ['NOVA', true], ['COIN/USD', true]);
    await env.DB.prepare('DELETE FROM bars_daily').run();
    await price('NOVA', '2026-12-28', '412.60');
    await price('MERI', '2026-12-28', '196.02');
    await price('COIN/USD', '2026-12-28', '183.5');
    await publishStep(env, run, input([say('NOVA', 'buy', 4), say('COIN/USD', 'buy', 4), say('MERI', 'sell')], {}, asset({ 'COIN/USD': COIN })));
    expect((await proposals(run)).map(p => p.symbol)).toEqual(reason === null ? ['COIN/USD', 'MERI', 'NOVA'] : ['COIN/USD', 'MERI']);
    expect((await refusals(run)).NOVA ?? null).toEqual(reason === null ? null : expect.stringMatching(reason));
  }
});

test('ADR-024: no buy of a share is proposed after a grave word to the SEC, or while its filings are not known; a coin and a sale are not asked about', async () => {
  const now = (): string => new Date().toISOString(), told = (item: string): Filings['of'] => () => Promise.resolve({ files: '8-K', readAt: now(), filings: [{ filedAt: now(), items: [item] }] });
  for (const [answer, reason] of [[told('4.02'), /^No buy before .* earlier accounts can't be relied on\.$/], [() => Promise.resolve(null), /^Whether the company told the SEC .* buying waits\.$/], [() => Promise.reject(new Error('down')), /buying waits\.$/], [told('2.02'), null]] as const) {
    const asked: string[] = [];
    filings = symbol => { asked.push(symbol); return answer(symbol); };
    const run = fresh();
    await candidates(run, ['MERI', false], ['NOVA', true], ['COIN/USD', true]);
    await env.DB.prepare('DELETE FROM bars_daily').run();
    await price('NOVA', '2026-12-28', '412.60'); await price('MERI', '2026-12-28', '196.02'); await price('COIN/USD', '2026-12-28', '183.5');
    await publishStep(env, run, input([say('NOVA', 'buy', 4), say('COIN/USD', 'buy', 4), say('MERI', 'sell')], {}, asset({ 'COIN/USD': COIN })));
    expect((await proposals(run)).map(p => p.symbol)).toEqual(reason === null ? ['COIN/USD', 'MERI', 'NOVA'] : ['COIN/USD', 'MERI']);
    expect((await refusals(run)).NOVA ?? null).toEqual(reason === null ? null : expect.stringMatching(reason));
    expect(asked).toEqual(['NOVA']);
  }
});

test('a sale after a move nobody has listed a split for says so beside it, for the Owner (DAT-013)', async () => {
  const run = fresh(), days = ['2026-12-22', '2026-12-23', '2026-12-24', '2026-12-28'], OPEN = position('OPEN', '10', '50', 50_000n);
  await candidates(run, ['MERI', false], ['OPEN', false]);
  for (const [k, day] of days.entries()) { await price('MERI', day, k < 2 ? '400' : '196.02'); await price('OPEN', day, '50'); }
  await candidates(run, ['KNOWN', true]);
  for (const [k, day] of days.entries()) await price('KNOWN', day, k < 2 ? '400' : '196.02'); // the same fall, and a buy
  await publishStep(env, run, input([say('MERI', 'sell'), say('OPEN', 'sell'), say('KNOWN', 'buy', 4)], { positions: [MERI, OPEN] }));
  const said = await all("SELECT p.symbol, r.portfolio_json ->> 'reasons' AS reasons, r.portfolio_json ->> 'cashCents' AS cash FROM risk_reviews r JOIN proposals p ON p.id = r.proposal_id WHERE p.run_id = ? ORDER BY p.symbol", run.runId);
  expect(said).toEqual([
    { symbol: 'KNOWN', cash: '8444220', reasons: null },
    { symbol: 'MERI', cash: '8444220', reasons: JSON.stringify(['MERI fell 51% on Thursday, 24 Dec, and no listed split explains it. Check whether it was a split before you approve.']) },
    { symbol: 'OPEN', cash: '8444220', reasons: null },
  ]);
});

test('ADR-023: publish asks anew whether the news of the evening was read; a sale goes on without', async () => {
  const run = fresh(), given = input([say('NOVA', 'buy', 4), say('MERI', 'sell')]);
  await candidates(run, ['MERI', false], ['NOVA', true]);
  await price('NOVA', '2026-12-28', '412.60'); await price('MERI', '2026-12-28', '196.02');
  await runRow(run);
  await step(deskOf(given.broker), run, { answer: given.answer, whyNoBuys: () => Promise.resolve(null) }, () => Promise.resolve(given.state));
  expect([(await proposals(run)).map(p => p.symbol), await refusals(run)]).toEqual([['MERI'], { NOVA: "Tonight's news could not be read, so buying waits." }]);
});

test('ADR-023: no buy is proposed after a grave headline that came since the names were chosen; a sale goes on', async () => {
  onTestFinished(() => noStories(env.DB));
  const run = fresh(), now = new Date().toISOString();
  await candidates(run, ['MERI', false], ['NOVA', true], ['COIN/USD', true]);
  await env.DB.prepare('DELETE FROM bars_daily').run();
  await price('NOVA', '2026-12-28', '412.60'); await price('MERI', '2026-12-28', '196.02'); await price('COIN/USD', '2026-12-28', '183.5');
  for (const symbol of ['NOVA', 'MERI']) await story(env.DB, [symbol], `${symbol} files for Chapter 11`, now);
  await publishStep(env, run, input([say('NOVA', 'buy', 4), say('COIN/USD', 'buy', 4), say('MERI', 'sell')], {}, asset({ 'COIN/USD': COIN })));
  expect((await proposals(run)).map(p => p.symbol)).toEqual(['COIN/USD', 'MERI']);
  expect((await refusals(run)).NOVA).toMatch(/^No buy before .*: a headline of .* speaks of a bankruptcy\.$/);
});
