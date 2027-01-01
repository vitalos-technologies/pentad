// RSK-002, RSK-003, BRK-010 to BRK-012, API-010, JRN-005: approve, confirm and skip.
import { expect, onTestFinished, test, vi } from 'vitest';
import { approve, skip, type Confirmed, type Decided } from '../../src/broker/decide.ts';
import { check } from '../../src/broker/check.ts';
import { portfolioValue, type Desk } from '../../src/broker/state.ts';
import { loadOrders, loadProposal, writeOrderEvent } from '../../src/broker/ledger.ts';
import { reconcile } from '../../src/broker/reconcile.ts';
import { clearOrder, sendOrder } from '../../src/broker/send.ts';
import { cancel, tick } from '../../src/broker/watch.ts';
import { noStories, story } from '../helpers.ts';
import { EVENING, all, bench, db, pid, quoted, type Bench, confirm } from './bench.ts';
import { d } from './market.ts';

const orders = (b: Bench): Promise<unknown[]> => all('SELECT client_order_id FROM orders WHERE account_id = ?', b.account);
const events = async (id: string): Promise<string[]> => (await all<{ status: string }>('SELECT status FROM proposal_events WHERE proposal_id = ? ORDER BY rowid', id)).map(r => r.status);
const orderEvents = async (id: string): Promise<string[]> => (await all<{ status: string }>('SELECT e.status FROM order_events e JOIN orders o ON o.id = e.order_id WHERE o.proposal_id = ? ORDER BY e.rowid', id)).map(r => r.status);
const failed = (r: Decided<{ checked: Confirmed['checked'] }>): string[] => ('refused' in r ? [r.refused] : [...r.checked!.risk.checks, ...r.checked!.prechecks.checks].filter(c => !c.ok).map(c => c.key));
const approved = async (b: Bench, id: string, over = {}): Promise<Awaited<ReturnType<Bench['propose']>>> => {
  const shown = await b.propose(id, over);
  expect(failed(await approve(b.desk, id))).toEqual([]);
  return shown;
};

test('approve, then confirm: one order at the broker with the proposal\'s own terms, and every step in the journal', async () => {
  const b = await bench(), id = pid();
  const shown = await b.propose(id);
  const first = await approve(b.desk, id);
  expect(first).toMatchObject({ proposal: { status: 'approved' }, checked: { ok: true, risk: { passed: 5 }, availableCashCents: 10_000_000n, clock: { isOpen: false } } });
  expect(await orders(b)).toEqual([]);

  const sent = await confirm(b.desk, id, shown);
  expect(sent).toMatchObject({ outcome: 'accepted', checked: { ok: true } });
  expect(await b.broker.openOrders()).toMatchObject([{ clientOrderId: `pentad-${id}-entry`, symbol: 'NOVA', side: 'buy', type: 'limit', timeInForce: 'day', qty: d('9.895'), limitPrice: d('414') }]);
  expect(await events(id)).toEqual(['approved', 'confirmed']);
  expect(await orderEvents(id)).toEqual(['created', 'accepted']);
  expect(await all('SELECT stage, passed FROM risk_reviews WHERE proposal_id = ? ORDER BY rowid', id)).toEqual([{ stage: 'approved', passed: 5 }, { stage: 'confirmed', passed: 5 }]);
  expect(await all('SELECT action, shown_json FROM owner_actions WHERE subject_id = ? ORDER BY rowid', id)).toMatchObject([{ action: 'approve' }, { action: 'confirm', shown_json: expect.stringContaining('409653') }]);
  expect(await all('SELECT broker, mode, purpose, order_type, time_in_force, qty, limit_price, stop_price, max_cost_cents FROM orders WHERE proposal_id = ?', id)).toEqual([
    { broker: 'fake', mode: 'paper', purpose: 'entry', order_type: 'limit', time_in_force: 'day', qty: '9.895', limit_price: '414', stop_price: '379.6', max_cost_cents: 409_653 }]);
});

test('JRN-005: approve, skip, confirm and cancel are each a row with the time and what was shown', async () => {
  const b = await bench(), bought = pid(), skipped = pid(), shown = await b.propose(bought), terms = { qty: '9895000000', limitPrice: '414000000000', stopPrice: '379600000000', maxCostCents: '409653' };
  await b.propose(skipped);
  await skip(b.desk, skipped);
  await approve(b.desk, bought);
  const { orderId } = await confirm(b.desk, bought, shown) as { orderId: string };
  b.clock.now = '2026-12-29T21:50:00Z';
  await cancel(b.desk, orderId);
  expect((await all<{ action: string; about: string; at: string; shown: string }>('SELECT action, subject_id AS about, created_at AS at, shown_json AS shown FROM owner_actions WHERE account_id = ? ORDER BY rowid', b.account)).map(r => [r.action, r.about, r.at, JSON.parse(r.shown)])).toEqual([
    ['skip', skipped, EVENING, terms], ['approve', bought, EVENING, terms], ['confirm', bought, EVENING, terms], ['cancel', orderId, '2026-12-29T21:50:00Z', { status: 'accepted', filledQty: '0' }],
  ]);
});

test('two taps at once, twice over: one order', async () => {
  const b = await bench(), id = pid();
  const shown = await b.propose(id);
  const taps = await Promise.all([approve(b.desk, id), approve(b.desk, id)]);
  expect(taps.map(failed)).toEqual([[], []]);
  const confirms = await Promise.all([confirm(b.desk, id, shown), confirm(b.desk, id, shown), confirm(b.desk, id, shown)]);
  expect(confirms.every(c => 'outcome' in c && ['accepted', 'created'].includes(c.outcome))).toBe(true);
  expect(await orders(b)).toHaveLength(1);
  expect(await b.broker.openOrders()).toHaveLength(1);
  expect(await events(id)).toEqual(['approved', 'approved', 'confirmed']);
  expect(await confirm(b.desk, id, shown)).toMatchObject({ outcome: 'accepted', checked: null }); // a fifth, later
  expect(await b.broker.openOrders()).toHaveLength(1);
});

test('a second confirm while the first is still talking to the broker gets the first one\'s order, and sends nothing', async () => {
  const b = await bench(), id = pid();
  const shown = await approved(b, id);
  const place = b.broker.placeOrder.bind(b.broker);
  let answer = (): void => {}, reached = (): void => {};
  const slow = new Promise<void>(r => { answer = r; }), atBroker = new Promise<void>(r => { reached = r; });
  const calls: string[] = [];
  b.broker.placeOrder = async o => { calls.push(o.clientOrderId); reached(); await slow; return place(o); };
  const first = confirm(b.desk, id, shown);
  await atBroker;
  const second = await confirm(b.desk, id, shown);
  expect(second).toMatchObject({ outcome: 'created', orderId: expect.any(String) });
  answer();
  expect(await first).toMatchObject({ outcome: 'accepted', orderId: (second as Confirmed).orderId });
  expect(await confirm(b.desk, id, shown)).toMatchObject({ outcome: 'accepted', orderId: (second as Confirmed).orderId });
  expect([calls, await orders(b)]).toMatchObject([[`pentad-${id}-entry`], [{ client_order_id: `pentad-${id}-entry` }]]);
});

test('confirm needs the approval, and the figures that were on the screen', async () => {
  const b = await bench(), id = pid();
  const shown = await b.propose(id);
  expect(await confirm(b.desk, id, shown)).toEqual({ refused: 'not_approved' });
  await approve(b.desk, id);
  for (const other of [{ qty: d('9.896') }, { limitPrice: d('414.1') }, { limitPrice: null }, { stopPrice: d('379.5') }, { maxCostCents: 409_654n }]) {
    expect(await confirm(b.desk, id, { ...shown, ...other })).toEqual({ refused: 'screen_differs' });
  }
  expect(await orders(b)).toEqual([]);
  expect(await b.broker.openOrders()).toEqual([]);
});

test('a proposal that is blocked, skipped, expired or not there cannot be approved or confirmed', async () => {
  const b = await bench();
  const blocked = pid(), skipped = pid(), expired = pid();
  const shown = await b.propose(blocked, { status: 'blocked' });
  await b.insert('proposal_events', { id: `e-${blocked}`, proposal_id: blocked, status: 'approved', created_at: EVENING }); // not even then (RSK-002)
  await b.propose(skipped);
  expect([await skip(b.desk, skipped), await skip(b.desk, skipped)]).toEqual([{ skipped: true }, { skipped: true }]);
  expect(await events(skipped)).toEqual(['skipped']);
  await approved(b, expired);
  await b.insert('proposal_events', { id: `e-${expired}`, proposal_id: expired, status: 'expired', created_at: EVENING });
  for (const id of [blocked, skipped, expired]) {
    expect(await approve(b.desk, id)).toEqual({ refused: 'not_waiting' });
    expect(await confirm(b.desk, id, shown)).toEqual({ refused: 'not_waiting' });
  }
  expect(await approve(b.desk, 'none')).toEqual({ refused: 'not_found' });
  expect(await b.broker.openOrders()).toEqual([]);
});

test('once confirmed it can be neither approved again nor skipped', async () => {
  const b = await bench(), id = pid();
  await confirm(b.desk, id, await approved(b, id));
  expect([await approve(b.desk, id), await skip(b.desk, id)]).toEqual([{ refused: 'already_sent' }, { refused: 'already_sent' }]);
});

const LATER: [string, string[], (b: Bench) => Promise<unknown>][] = [
  ['the switch is turned on', ['kill_switch'], b => b.insert('switch_events', { id: `s-${b.account}`, account_id: b.account, state: 'on', cause: 'owner', created_at: EVENING })],
  ['a loss day', ['daily_loss'], b => b.lossDay('2026-12-29')],
  ['the price ran away', ['limit_near_last'], async b => { b.desk.prices = quoted(d('423'), '2026-12-29T20:59:00Z'); }],
  ['the price is from an earlier session', ['fresh_price'], async b => { b.desk.prices = quoted(d('412'), '2026-12-28T20:59:00Z'); }],
  ['the price is from the future', ['fresh_price'], async b => { b.desk.prices = quoted(d('412'), '2026-12-29T21:46:01Z'); }],
  ['no price at all', ['fresh_price', 'limit_near_last'], async b => { b.desk.prices = { latest: () => Promise.reject(new Error('down')) }; }],
  ['the broker gives no account', ['position_limit', 'daily_loss', 'tradable', 'cash', 'account'], async b => b.broker.misbehave('account', 'lost_answer')],
  ['the broker gives no positions', ['position_limit', 'daily_loss', 'holding'], async b => b.broker.misbehave('positions', 'lost_answer')],
  ['another holding has no price', ['position_limit', 'daily_loss'], async b => { b.broker.positions = async () => [{ symbol: 'NONE', assetClass: 'us_equity', qty: d('1'), price: null, valueCents: null }]; }],
  ['the broker\'s own figure for the account is far from ours', ['position_limit', 'daily_loss'], async b => { const read = b.broker.account.bind(b.broker); b.broker.account = async () => ({ ...(await read()), equityCents: 9_900_000n }); }],
  ['this name is held', ['holding'], async b => { b.broker.positions = async () => [{ symbol: 'NOVA', assetClass: 'us_equity', qty: d('0.001'), price: null, valueCents: null }]; }],
  ['the broker gives no open orders', ['cash', 'open_order'], async b => b.broker.misbehave('openOrders', 'lost_answer')],
  ['the broker does not say what was paid in', ['daily_loss'], async b => b.broker.misbehave('activities', 'lost_answer')],
  ['the broker does not know the name', ['stop_loss', 'tradable', 'fractionable'], async b => b.broker.misbehave('asset', 'lost_answer')],
  ['the broker gives no clock', ['fresh_price'], async b => b.broker.misbehave('clock', 'lost_answer')],
  ['an order for the name was made in the broker\'s own app', ['open_order'], b => b.broker.placeOrder({ clientOrderId: 'theirs', symbol: 'NOVA', assetClass: 'us_equity', qty: d('1'), purpose: 'entry', limitPrice: d('300'), maxCostCents: 100_000n })],
];
test.each(LATER)('RSK-003: approved, and then %s: nothing is sent', async (_, keys, happen) => {
  const b = await bench(), id = pid();
  const shown = await approved(b, id);
  await happen(b);
  const result = await confirm(b.desk, id, shown);
  expect(result).toMatchObject({ outcome: 'blocked', orderId: null });
  expect(failed(result)).toEqual(keys);
  expect(await orders(b)).toEqual([]);
  expect((await b.broker.openOrders()).filter(o => o.clientOrderId !== 'theirs')).toEqual([]);
  expect(await events(id)).toEqual(['approved', 'failed_recheck']);
  expect(await confirm(b.desk, id, shown)).toEqual({ refused: 'not_approved' }); // it takes a new approval
});

test('a name that has left the universe is not bought but still known, and one that joined later was not in it yet', async () => {
  const symbol = `M${pid().replace(/\W/g, '')}`;
  const over = { assets: [{ symbol, assetClass: 'us_equity', tradable: true, fractionable: true, qtyStep: null, priceStep: null, minQty: null }], prices: { [symbol]: [{ at: '2026-12-29T14:30:00Z', price: d('412.6') }] } } as const;
  // `next` is the day a version without the name replaces the one with it.
  for (const [from, next, bought, known] of [['2026-12-01', null, true, true], ['2026-12-01', '2026-12-29', false, true], ['2026-12-01', '2026-12-30', true, true], ['2027-01-02', null, false, false]] as const) {
    await db.prepare('DELETE FROM universe_members').run();
    const b = await bench(EVENING, over, { from, to: next });
    if (next) await db.prepare("INSERT INTO universe_members (id, universe_version, symbol, name, asset_class, grp, rank, qty_step, valid_from) VALUES ('other', 'v2', 'OTHER', 'OTHER', 'us_equity', 'us', 1, '0.001', ?)").bind(next).run();
    const id = pid();
    await b.propose(id, { symbol });
    // A holding of it can be sold only while its class is known.
    expect(await loadProposal(db, id, EVENING, '21:15'), `${from} ${next}`).toMatchObject({ inUniverseNow: bought, assetClass: known ? 'us_equity' : null });
    expect(failed(await approve(b.desk, id)).includes('universe'), `${from} ${next}`).toBe(!bought);
  }
  await db.prepare('DELETE FROM universe_members').run(); // the next bench builds its own
});

test('the portfolio\'s value is worked out here, and is unknown when a holding, its price or the broker\'s own figure does not fit', () => {
  const now = '2026-12-30T15:00:00Z', closed = { at: now, isOpen: false, nextOpen: now, nextClose: now }, open = { ...closed, isOpen: true };
  const account = { mode: 'paper', canTrade: true, noShorting: true, marginMultiplier: d('1'), cashCents: 100_000n, equityCents: 200_000n } as const;
  const share = { symbol: 'NOVA', assetClass: 'us_equity', qty: d('2'), price: null, valueCents: null } as const, coin = { ...share, assetClass: 'crypto' } as const;
  const at = (iso: string, price = '500'): Map<string, { price: bigint; at: string }> => new Map([['NOVA', { price: d(price), at: iso }]]);
  const fresh = '2026-12-30T14:45:00Z', old = '2026-12-30T14:44:59Z';
  expect(portfolioValue(account, [share], at(fresh), open, now)).toBe(200_000n);
  expect(portfolioValue(account, [share], at(old), open, now)).toBeNull();
  expect(portfolioValue(account, [share], at('2026-12-30T15:00:00.001Z'), open, now)).toBeNull(); // from the future
  expect(portfolioValue(account, [share], at('2026-12-26T15:00:00Z'), closed, now)).toBe(200_000n);
  expect(portfolioValue(account, [share], at('2026-12-26T14:59:59Z'), closed, now)).toBeNull();
  expect(portfolioValue(account, [share], at(fresh), null, now)).toBeNull();
  expect(portfolioValue(account, [coin], at(old), closed, now)).toBeNull(); // a coin always trades
  expect(portfolioValue(account, [share], new Map(), open, now)).toBeNull();
  for (const wrong of [{ qty: 0n }, { qty: d('-2') }, { assetClass: 'other' }] as const) expect(portfolioValue(account, [{ ...share, ...wrong }], at(fresh), open, now)).toBeNull();
  // Half a percent of 200,000 is 1,000 cents: 2 shares at 505 are exactly that much more, and at 505.01 too much.
  for (const [price, value] of [['505', 201_000n], ['505.01', null], ['495', 199_000n], ['494.99', null]] as const) expect(portfolioValue(account, [share], at(fresh, price), open, now), price).toBe(value);
  expect(portfolioValue({ ...account, cashCents: 0n, equityCents: 0n }, [], new Map(), open, now)).toBeNull();
});

test('a failed check may pass later: approve again', async () => {
  const b = await bench(), id = pid();
  const shown = await b.propose(id);
  b.broker.misbehave('account', 'lost_answer');
  expect(await approve(b.desk, id)).toMatchObject({ proposal: { status: 'failed_recheck' } });
  expect(await approve(b.desk, id)).toMatchObject({ proposal: { status: 'approved' } });
  expect(await confirm(b.desk, id, shown)).toMatchObject({ outcome: 'accepted' });
});

test('no close to measure the day\'s loss from: blocked', async () => {
  const b = await bench('2026-12-28T21:46:00Z'), id = pid(); // the only close is today's own
  await b.propose(id);
  expect(failed(await approve(b.desk, id))).toContain('daily_loss');
});

test('RSK-025: buys start again when the evening run of a later day has completed, and not before', async () => {
  const b = await bench('2026-12-30T21:46:00Z'), run = `later-${b.account}`;
  b.desk.prices = quoted(d('413'), '2026-12-30T20:59:00Z');
  await b.lossDay('2026-12-29');
  const lossCheck = (runId: string, ok: number): Promise<void> => b.insert('job_runs', { id: pid(), run_id: runId, step: 'loss_check', ok, started_at: EVENING, created_at: EVENING });
  await b.insert('run_events', { id: `r0-${b.account}`, run_id: `run-${b.account}`, status: 'complete', created_at: EVENING }); // the loss day's own run
  await lossCheck(`run-${b.account}`, 1);
  await b.insert('runs', { id: run, account_id: b.account, london_date: '2026-12-30', us_session_date: '2026-12-30', universe_version: 'v1', rules_hash: 'h', prompt_version: 'p', created_at: '2026-12-30T21:15:00Z' });
  const id = pid();
  await b.propose(id, { madeAt: '2026-12-30T21:42:00Z' });
  const stopped = async (): Promise<boolean> => failed(await approve(b.desk, id)).includes('daily_loss');
  const status = (s: string): Promise<void> => b.insert('run_events', { id: pid(), run_id: run, status: s, created_at: '2026-12-30T21:20:00Z' });
  await status('complete');
  expect(await stopped(), 'complete, but its loss check is missing').toBe(true);
  await lossCheck(run, 0);
  expect(await stopped(), 'its loss check failed').toBe(true);
  await lossCheck(run, 1);
  for (const [s, is] of [['running', true], ['failed', true], ['degraded', false], ['complete', false]] as const) {
    await status(s);
    expect(await stopped(), s).toBe(is);
  }
});

test('the third buy of the day passes and the fourth does not, also when both are approved at once', async () => {
  const symbols = ['AAA', 'BBB', 'CCC', 'DDD'];
  const b = await bench(EVENING, {
    assets: symbols.map(symbol => ({ symbol, assetClass: 'us_equity', tradable: true, fractionable: true, qtyStep: null, priceStep: null, minQty: null })),
    prices: Object.fromEntries(symbols.map(s => [s, [{ at: '2026-12-29T14:30:00Z', price: d('412.6') }]])),
  });
  const ids = symbols.map(() => pid());
  for (const [i, id] of ids.entries()) await b.propose(id, { symbol: symbols[i]! });
  for (const id of ids.slice(0, 2)) expect(failed(await approve(b.desk, id))).toEqual([]);
  const last = await Promise.all(ids.slice(2).map(id => approve(b.desk, id)));
  expect(last.map(failed).sort()).toEqual([[], ['new_trades']]);
});

test('cash that another approved buy may take is not spent twice', async () => {
  const b = await bench(EVENING, { cashCents: 500_000n, assets: ['NOVA', 'OTHR'].map(symbol => ({ symbol, assetClass: 'us_equity', tradable: true, fractionable: true, qtyStep: null, priceStep: null, minQty: null })), prices: Object.fromEntries(['NOVA', 'OTHR'].map(s => [s, [{ at: '2026-12-29T14:30:00Z', price: d('412.6') }]])) });
  // The loss and the position limit have their own tests: here only cash matters.
  await b.insert('equity_snapshots', { id: `c2-${b.account}`, account_id: b.account, taken_at: '2026-12-28T21:00:01Z', reason: 'close', value_cents: 500_000, cash_cents: 500_000, invested_cents: 0, positions_json: '[]', created_at: EVENING });
  const [one, two] = [pid(), pid()];
  await b.propose(one, { qty: '1' });
  await b.propose(two, { qty: '1', symbol: 'OTHR' });
  expect(await approve(b.desk, one)).toMatchObject({ checked: { ok: true, availableCashCents: 500_000n } });
  expect(await approve(b.desk, two)).toMatchObject({ checked: { ok: true, availableCashCents: 458_600n } });
  await confirm(b.desk, one, { qty: d('1'), limitPrice: d('414'), stopPrice: d('379.6'), maxCostCents: 41_400n });
  expect(await approve(b.desk, two)).toMatchObject({ checked: { ok: true, availableCashCents: 458_600n } }); // now an open order, counted once
});

test('BRK-012: the send is lost, late or answered with silence; no road leads to a second order', async () => {
  for (const [faults, first, second] of [
    [['lost_answer'], 'accepted', 'accepted'], // the look-up finds it
    [['lost_request'], 'unknown', 'accepted'], // a second tap, a minute later, sends it
    [['late'], 'unknown', 'accepted'], // it turned up after "no such order"
  ] as const) {
    const b = await bench(), id = pid();
    const shown = await approved(b, id);
    for (const f of faults) b.broker.misbehave('placeOrder', f);
    expect(await confirm(b.desk, id, shown), faults[0]).toMatchObject({ outcome: first });
    b.clock.now = '2026-12-29T21:47:00Z';
    expect(await confirm(b.desk, id, shown), faults[0]).toMatchObject({ outcome: second });
    expect(await b.broker.openOrders()).toHaveLength(1);
    expect(await orders(b)).toHaveLength(1);
  }
});

test('silence on the send and on the look-up: not known, and left alone for a minute before it may go again', async () => {
  const b = await bench(), id = pid();
  const shown = await approved(b, id);
  b.broker.misbehave('placeOrder', 'lost_request');
  b.broker.misbehave('getOrder', 'lost_answer');
  expect(await confirm(b.desk, id, shown)).toMatchObject({ outcome: 'unknown' });
  b.clock.now = '2026-12-29T21:46:59Z';
  expect(await confirm(b.desk, id, shown)).toMatchObject({ outcome: 'unknown' });
  expect(await b.broker.openOrders()).toEqual([]);
  b.clock.now = '2026-12-29T21:47:00Z';
  expect(await confirm(b.desk, id, shown)).toMatchObject({ outcome: 'accepted' });
  expect(await orderEvents(id)).toEqual(['created', 'unknown', 'not_sent', 'created', 'accepted']);
  expect(await b.broker.openOrders()).toHaveLength(1);
});

test('sending again passes the checks again', async () => {
  const b = await bench(), id = pid();
  const shown = await approved(b, id);
  b.broker.misbehave('placeOrder', 'lost_request');
  expect(await confirm(b.desk, id, shown)).toMatchObject({ outcome: 'unknown' });
  b.clock.now = '2026-12-29T21:47:00Z';
  await b.insert('switch_events', { id: `s-${b.account}`, account_id: b.account, state: 'on', cause: 'owner', created_at: EVENING });
  const again = await confirm(b.desk, id, shown);
  expect([failed(again), again]).toMatchObject([['kill_switch'], { outcome: 'blocked', orderId: expect.any(String) }]);
  expect(await b.broker.openOrders()).toEqual([]);
});

test('a rejection and the end of its proposal are written together or not at all', async () => {
  const b = await bench(), id = pid();
  await confirm(b.desk, id, await approved(b, id));
  const [order] = await loadOrders(b.desk.db, 'o.proposal_id = ?', id);
  const row = { id: pid(), order_id: order!.id, status: 'rejected', created_at: EVENING }, closes = { proposalId: id, note: 'rejected by the broker' };
  expect(await writeOrderEvent(b.desk.db, order!.seen - 1, row, closes)).toBe(false); // something came between
  expect(await events(id)).toEqual(['approved', 'confirmed']);
  await expect(writeOrderEvent(b.desk.db, order!.seen, row, { ...closes, note: undefined as unknown as string })).rejects.toThrow();
  expect([await events(id), await orderEvents(id)]).toEqual([['approved', 'confirmed'], ['created', 'accepted']]);
  expect(await writeOrderEvent(b.desk.db, order!.seen, row, closes)).toBe(true);
  expect([await events(id), await orderEvents(id)]).toEqual([['approved', 'confirmed', 'closed'], ['created', 'accepted', 'rejected']]);
});

test('the broker says no: closed, and never sent again', async () => {
  const b = await bench(), id = pid();
  const shown = await approved(b, id);
  b.broker.misbehave('placeOrder', 'refused');
  expect(await confirm(b.desk, id, shown)).toMatchObject({ outcome: 'rejected' });
  expect(await confirm(b.desk, id, shown)).toMatchObject({ outcome: 'rejected' });
  expect(await events(id)).toEqual(['approved', 'confirmed', 'closed']);
  expect(await b.broker.openOrders()).toEqual([]);
});

test('the switch goes on while the checks run: nothing is sent', async () => {
  const b = await bench(), id = pid();
  const shown = await approved(b, id);
  const latest = b.desk.prices.latest.bind(b.desk.prices);
  let first = true;
  b.desk.prices = { latest: async symbols => {
    if (first) { first = false; await new Promise(r => { setTimeout(r, 20); }); await b.insert('switch_events', { id: `s-${b.account}`, account_id: b.account, state: 'on', cause: 'owner', created_at: EVENING }); }
    return latest(symbols);
  } };
  expect(failed(await confirm(b.desk, id, shown))).toEqual(['kill_switch']);
  expect(await b.broker.openOrders()).toEqual([]);
});

test('the switch goes on after the decision is written: the order is not sent', async () => {
  const b = await bench(), id = pid();
  const shown = await approved(b, id), db = b.desk.db, place = vi.spyOn(b.broker, 'placeOrder');
  // The last thing written before the send is the order's `created` event, in a batch: turn the switch on right after it.
  b.desk.db = new Proxy(db, { get: (target, key) => {
    const value: unknown = Reflect.get(target, key);
    if (key === 'batch') return async (s: D1PreparedStatement[]) => { const r = await target.batch(s); if (s.length > 3) await b.insert('switch_events', { id: pid(), account_id: b.account, state: 'on', cause: 'owner', created_at: EVENING }); return r; };
    return typeof value === 'function' ? (value.bind(target) as unknown) : value;
  } });
  expect(await confirm(b.desk, id, shown)).toMatchObject({ outcome: 'not_sent' });
  expect(place).not.toHaveBeenCalled();
  expect(await orderEvents(id)).toEqual(['created', 'not_sent']);
});

test('the switch cannot be read right before the send: that counts as on, and nothing leaves', async () => {
  const b = await bench(), id = pid();
  const shown = await approved(b, id), db = b.desk.db, place = vi.spyOn(b.broker, 'placeOrder');
  let decided = false;
  b.desk.db = new Proxy(db, { get: (target, key) => {
    const value: unknown = Reflect.get(target, key);
    if (key === 'batch') return async (s: D1PreparedStatement[]) => { const r = await target.batch(s); decided ||= s.length > 3; return r; };
    if (key === 'prepare') return (sql: string) => { if (decided && sql.includes('v_switch_state')) throw new Error('the database did not answer'); return target.prepare(sql); };
    return typeof value === 'function' ? (value.bind(target) as unknown) : value;
  } });
  expect(await confirm(b.desk, id, shown)).toMatchObject({ outcome: 'not_sent' });
  expect([decided, place.mock.calls]).toEqual([true, []]);
});

test('a buy that was lost in the evening and is sent the next day is one of that day\'s trades as well', async () => {
  const symbols = ['AAA', 'BBB', 'CCC', 'DDD'];
  const b = await bench('2026-12-29T23:50:00Z', {
    assets: symbols.map(symbol => ({ symbol, assetClass: 'us_equity', tradable: true, fractionable: true, qtyStep: null, priceStep: null, minQty: null })),
    prices: Object.fromEntries(symbols.map(s => [s, [{ at: '2026-12-29T14:30:00Z', price: d('412.6') }]])),
  });
  const lost = pid(), shown = await approved(b, lost, { symbol: 'AAA', qty: '1' });
  b.broker.misbehave('placeOrder', 'lost_request');
  await confirm(b.desk, lost, shown);
  b.clock.now = '2026-12-30T00:05:00Z';
  expect(await confirm(b.desk, lost, shown)).toMatchObject({ outcome: 'accepted' });
  for (const symbol of ['BBB', 'CCC']) { const id = pid(); await confirm(b.desk, id, await approved(b, id, { symbol, qty: '1' })); }
  const fourth = pid();
  await b.propose(fourth, { symbol: 'DDD', qty: '1' });
  expect(failed(await approve(b.desk, fourth))).toEqual(['new_trades']);
});

test('a journal that never stops moving: busy, and nothing is sent', async () => {
  const b = await bench(), id = pid();
  const shown = await approved(b, id);
  const latest = b.desk.prices.latest.bind(b.desk.prices);
  b.desk.prices = { latest: async symbols => { await b.insert('switch_events', { id: pid(), account_id: 'someone-else', state: 'on', cause: 'x', created_at: EVENING }); return latest(symbols); } };
  expect(await confirm(b.desk, id, shown)).toEqual({ refused: 'busy' });
  expect(await b.broker.openOrders()).toEqual([]);
  expect(await events(id)).toEqual(['approved']);
});

test('an approval lasts ten minutes; after that it has to be reviewed again, and it holds no cash', async () => {
  const b = await bench(), id = pid(), other = pid();
  const shown = await approved(b, id);
  await b.propose(other, { symbol: 'WHOL', qty: '1', limit: '10', stop: '9.2', reference: '10' });
  const cash = async (): Promise<unknown> => { const r = await approve(b.desk, other); return 'refused' in r ? r : [r.checked.availableCashCents, r.checked.risk.checks[2]!.value]; };
  b.clock.now = '2026-12-29T21:56:00Z';
  expect(await cash()).toEqual([10_000_000n - 409_653n, '2 of 3']);
  b.clock.now = '2026-12-29T21:56:00.001Z';
  expect(await confirm(b.desk, id, shown)).toEqual({ refused: 'approval_lapsed' });
  expect(await cash()).toEqual([10_000_000n, '1 of 3']);
  expect(await b.broker.openOrders()).toEqual([]);
  await approve(b.desk, id);
  expect(await confirm(b.desk, id, shown)).toMatchObject({ outcome: 'accepted' });
});

test('approving again starts the ten minutes again', async () => {
  const b = await bench(), id = pid();
  const shown = await approved(b, id);
  b.clock.now = '2026-12-29T21:55:00Z';
  await approve(b.desk, id);
  b.clock.now = '2026-12-29T22:04:00Z';
  expect(await confirm(b.desk, id, shown)).toMatchObject({ outcome: 'accepted' });
});

test('a proposal is good until the next evening run is due, whether or not that run finishes', async () => {
  for (const [now, refused] of [['2026-12-30T21:14:59Z', false], ['2026-12-30T21:15:00Z', true]] as const) {
    const b = await bench(now), id = pid();
    await b.propose(id);
    expect('refused' in await approve(b.desk, id), now).toBe(refused);
    if (refused) expect(await approve(b.desk, id)).toEqual({ refused: 'expired' });
  }
  const summer = await bench('2027-06-30T20:15:00Z'), id = pid(); // 21:15 in London
  await summer.propose(id, { madeAt: '2027-06-30T20:14:00Z' });
  expect(await approve(summer.desk, id)).toEqual({ refused: 'expired' });
});

test('approved before midnight and confirmed after it: a trade of the new day', async () => {
  const b = await bench('2026-12-29T23:55:00Z'), id = pid(), next = pid();
  const shown = await approved(b, id);
  b.clock.now = '2026-12-30T00:01:00Z';
  expect(await confirm(b.desk, id, shown)).toMatchObject({ outcome: 'accepted' });
  await b.propose(next, { symbol: 'WHOL', qty: '1', limit: '10', stop: '9.2', reference: '10' });
  expect(await approve(b.desk, next)).toMatchObject({ checked: { risk: { checks: { 2: { value: '2 of 3' } } } } });
});

test('an account that could sell short or borrow: no buy, but a sale and the stop-loss go on, and the Owner is told what changed (BRK-014, RSK-021)', async () => {
  for (const unsafe of [{ noShorting: false }, { marginMultiplier: d('2') }]) {
    const b = await bench(), id = pid(), account = b.broker.account.bind(b.broker);
    b.broker.account = async () => ({ ...(await account()), ...unsafe });
    await b.propose(id);
    expect(failed(await approve(b.desk, id))).toEqual(['account']);

    const h = await bench(EVENING, { prices: { NOVA: [{ at: '2026-12-29T20:59:00Z', price: d('412.6') }] } }), buy = pid(), sell = pid(), its = h.broker.account.bind(h.broker);
    await reconcile(h.desk, h.account);
    await confirm(h.desk, buy, await approved(h, buy));
    h.broker.account = async () => ({ ...(await its()), ...unsafe });
    h.clock.now = '2026-12-30T15:00:00Z';
    h.desk.prices = quoted(d('412.6'), '2026-12-30T14:59:00Z');
    await tick(h.desk, h.account);
    expect((await h.broker.openOrders()).map(o => o.type)).toEqual(['stop']);
    await reconcile(h.desk, h.account); await reconcile(h.desk, h.account);
    expect(await all("SELECT title FROM notifications WHERE account_id = ? AND kind = 'safety'", h.account)).toEqual([{ title: 'A setting at Alpaca has changed' }]);
    const shown = await approved(h, sell, { side: 'sell', madeAt: '2026-12-29T21:42:00Z' });
    expect(await confirm(h.desk, sell, shown)).toMatchObject({ outcome: 'accepted' });
  }
});

test('a coin buy: the coin\'s own steps, a limit order until cancelled, at any hour', async () => {
  const b = await bench('2026-12-29T23:05:00Z'), id = pid();
  const shown = await approved(b, id, { symbol: 'COIN/USD', qty: '2', limit: '185.34', stop: '168.82', reference: '183.5' });
  expect(await confirm(b.desk, id, shown)).toMatchObject({ outcome: 'accepted' });
  expect(await b.broker.getOrder(`pentad-${id}-entry`)).toMatchObject({ type: 'limit', timeInForce: 'gtc', status: 'filled', avgFillPrice: d('183.5') });
  b.clock.now = '2026-12-29T23:20:00Z';
  const stale = pid();
  await b.propose(stale, { symbol: 'COIN/USD', qty: '2', limit: '185.34', stop: '168.82', reference: '183.5' });
  expect(failed(await approve(b.desk, stale))).toEqual(['position_limit', 'daily_loss', 'fresh_price', 'open_order', 'holding']); // 20 minutes old, so its value is unknown too, held by now, and the journal has not heard of the fill
});

test('a sell: the whole holding at market, also on a loss day', async () => {
  const b = await bench(), buy = pid(), sell = pid();
  await confirm(b.desk, buy, await approved(b, buy));
  b.clock.now = '2026-12-30T15:00:00Z';
  await tick(b.desk, b.account);
  await b.lossDay('2026-12-30');
  b.desk.prices = quoted(d('413'), '2026-12-30T14:59:00Z');
  const part = pid();
  await b.propose(part, { side: 'sell', qty: '5' });
  expect(failed(await approve(b.desk, part))).toEqual(['holding']);
  const shown = await b.propose(sell, { side: 'sell' });
  expect(failed(await approve(b.desk, sell))).toEqual([]);
  expect(await confirm(b.desk, sell, shown)).toMatchObject({ outcome: 'accepted' });
  expect(await b.broker.positions()).toEqual([]);
});

test('the door opens only to an order that was cleared on its own terms', async () => {
  const b = await bench(), id = pid();
  await confirm(b.desk, id, await approved(b, id));
  const [order] = await loadOrders(b.desk.db, 'o.proposal_id = ?', id), checked = await check(b.desk, (await loadProposal(b.desk.db, id, EVENING, '21:15'))!);
  expect(checked.ok).toBe(true);
  expect(clearOrder(order!, checked).request.qty).toBe(d('9.895'));
  for (const other of [{ qty: d('98.95') }, { limitPrice: d('500') }, { side: 'sell' }, { purpose: 'external' }] as const) expect(() => clearOrder({ ...order!, ...other }, checked)).toThrow();
  expect(() => clearOrder(order!, { ...checked, ok: false })).toThrow();
  await expect(sendOrder(b.desk, { ...clearOrder(order!, checked) })).rejects.toThrow('not cleared'); // a copy is not the real thing
});

test('SEC-005: an order leaves from one place, and only confirm leads there', () => {
  const files = import.meta.glob<string>('../../src/**/*.ts', { query: '?raw', import: 'default', eager: true });
  const calls = (pattern: RegExp): string[] => Object.entries(files).flatMap(([file, code]) => Array.from(code.matchAll(pattern), () => file.replace('../../src/', '')));
  expect(Object.keys(files).length).toBeGreaterThan(10);
  expect(calls(/\bplaceOrder\s*\(/g).sort()).toEqual(['broker/alpaca-orders.ts', 'broker/broker.ts', 'broker/fake.ts', 'broker/send.ts']); // Alpaca's and the fake one themselves, the interface, the one caller
  // Alpaca is written to from its own file only, and only the desk makes that one, behind the lock (connect.ts).
  expect(calls(/\bexchange\([\w.#]+, '(?:POST|DELETE)'/g)).toEqual(['broker/alpaca-orders.ts', 'broker/alpaca-orders.ts']);
  expect(calls(/new AlpacaBroker\(/g)).toEqual(['broker/desk.ts']);
  // Whoever opens the lock changes this line too, and that is seen.
  expect(files['../../src/broker/connect.ts']!.split('\n').filter(l => /\bCONNECTED\b[^!=]*=(?!=)/.test(l) && !/if \(/.test(l))).toEqual(['const CONNECTED: boolean = false;']);
  // By name, however they are called: who has the way to Alpaca, and who has the keys to it.
  const importers = (name: string): string[] => Object.entries(files).filter(([, code]) => new RegExp(`(?:import|export)\\s*(?:type\\s*)?\\{[^}]*\\b${name}\\b[^}]*\\}\\s*from`).test(code)).map(([f]) => f.replace('../../src/', ''));
  expect([importers('exchange'), importers('connection'), importers('optionsFor')]).toEqual([['broker/alpaca-orders.ts'], ['broker/alpaca-orders.ts'], ['broker/desk.ts']]);
  expect(calls(/import \* as \w+ from '[^']*(?:alpaca|connect)[^']*'/g)).toEqual([]);
  // A buy: only `confirm`. A sale: `confirm`, or the same confirmed sale once the name trades. A stop: the keeper, for a new stop and for one to be sent again.
  expect(calls(/\bsendOrder\s*\(/g).sort()).toEqual(['broker/decide.ts', 'broker/send.ts', 'broker/stops.ts', 'broker/stops.ts', 'broker/stops.ts']);
  expect(calls(/\bclearOrder\s*\(/g).sort()).toEqual(['broker/decide.ts', 'broker/send.ts', 'broker/stops.ts']);
  expect(calls(/\bclearStop\s*\(/g).sort()).toEqual(['broker/send.ts', 'broker/stops.ts', 'broker/stops.ts']);
  expect(calls(/purpose: 'entry', limitPrice/g)).toEqual(['broker/send.ts']);
});

test('RSK-033: no share is bought with a split listed in the next nine days, or while the list cannot be read; a coin and a sale are not asked about', async () => {
  const say = async (splits: { exDate: string; factor: number; kind: string }[] | null, over: Parameters<Bench['propose']>[1] = {}): Promise<string[]> => {
    const b = await bench(), id = pid();
    b.desk.splits = { of: async () => splits && { readAt: b.clock.now, splits } };
    await b.propose(id, over);
    const answer = await approve(b.desk, id);
    return 'refused' in answer ? [answer.refused] : answer.checked.reasons;
  };
  expect(await say([])).toEqual([]);
  expect(await say([{ exDate: '2027-01-08', factor: 2, kind: 'forward_split' }, { exDate: '2027-01-05', factor: 2, kind: 'forward_split' }])).toEqual(['NOVA splits on 5 Jan 2027.']);
  expect(await say([{ exDate: '2027-01-07', factor: 2, kind: 'forward_split' }])).toEqual(['NOVA splits on 7 Jan 2027.']);
  expect(await say([{ exDate: '2027-01-08', factor: 2, kind: 'forward_split' }, { exDate: '2026-12-28', factor: 2, kind: 'forward_split' }])).toEqual([]); // later, and before the proposal
  expect(await say(null)).toEqual(['Whether a split is coming could not be read.']);
  expect((await say(null, { side: 'sell' })).join()).not.toContain('split');
  expect((await say(null, { symbol: 'COIN/USD', qty: '2', limit: '185.34', stop: '168.82', reference: '183.5' })).join()).not.toContain('split');
});

test('ADR-024: no share is bought after a grave word to the SEC, told since the evening too; a reading that failed counts as old as the last one is', async () => {
  const say = async (of: (b: Bench) => ReturnType<Desk['filings']['of']>, over: Parameters<Bench['propose']>[1] = {}): Promise<string[]> => {
    const b = await bench(), id = pid();
    b.desk.filings = { of: () => of(b) };
    await b.propose(id, over);
    const answer = await approve(b.desk, id);
    return 'refused' in answer ? [answer.refused] : answer.checked.reasons;
  };
  const list = (b: Bench, item: string, readAt = b.clock.now): ReturnType<Desk['filings']['of']> => Promise.resolve({ files: '8-K', readAt, filings: [{ filedAt: '2026-12-29T21:44:00.000Z', items: [item] }] });
  const waits = "Whether the company told the SEC of something grave isn't known, so buying waits.";
  expect(await say(b => list(b, '9.01'))).toEqual([]);
  expect(await say(b => list(b, '1.03'))).toEqual(['No buy before 29 Dec 2027: on 29 Dec the company told the SEC of its bankruptcy or receivership.']);
  expect(await say(b => list(b, '9.01', '2026-12-26T21:46:00.000Z'))).toEqual([]); // three days old to the second
  for (const of of [(b: Bench) => list(b, '9.01', '2026-12-26T21:45:59.000Z'), () => Promise.resolve(null), () => Promise.reject(new Error('down'))]) expect(await say(of)).toEqual([waits]);
  expect((await say(b => list(b, '1.03'), { side: 'sell' })).join()).not.toMatch(/SEC/);
  expect((await say(() => Promise.resolve(null), { symbol: 'COIN/USD', qty: '2', limit: '185.34', stop: '168.82', reference: '183.5' })).join()).not.toMatch(/SEC/);
});

test('confirm asks again: what the company told the SEC after the approval stops the order', async () => {
  const b = await bench(), id = pid(), shown = await b.propose(id);
  expect(await approve(b.desk, id)).toMatchObject({ checked: { ok: true } });
  b.desk.filings = { of: () => Promise.resolve({ files: '8-K', readAt: b.clock.now, filings: [{ filedAt: b.clock.now, items: ['3.01'] }] }) };
  expect(JSON.stringify(await confirm(b.desk, id, shown), (_, v: unknown) => (typeof v === 'bigint' ? String(v) : v))).toMatch(/possible delisting/);
  expect(await all('SELECT id FROM orders WHERE proposal_id = ?', id)).toEqual([]);
});

test('a proposal made for the other kind of account is never approved', async () => {
  const b = await bench(), id = pid();
  await b.propose(id);
  b.desk.tradingMode = 'live';
  expect(await approve(b.desk, id)).toMatchObject({ checked: { ok: false, reasons: expect.arrayContaining(['This proposal was not made for the account in use.']) } });
  // One from before migration 0007 has no mode. The database takes no new one like it, so it is read that way here.
  const old = await bench(), its = pid();
  await old.propose(its);
  old.desk.db = new Proxy(old.desk.db, { get: (db, key) => {
    if (key === 'prepare') return (sql: string) => db.prepare(sql.replace('p.mode, p.created_at', 'NULL AS mode, p.created_at'));
    const value: unknown = Reflect.get(db, key);
    return typeof value === 'function' ? (value.bind(db) as unknown) : value;
  } });
  expect(await approve(old.desk, its)).toMatchObject({ checked: { ok: false, reasons: ['This proposal is from an older version. Skip it; the next run makes a new one.'] } });
});

test('ADR-023: a grave headline since the evening stops a buy at approve and again at confirm, and never a sale', async () => {
  onTestFinished(() => noStories(db));
  const b = await bench(), id = pid(), shown = await b.propose(id);
  expect(await approve(b.desk, id)).toMatchObject({ checked: { ok: true } });
  await story(db, ['NOVA'], 'NOVA faces criminal investigation', b.clock.now);
  expect(JSON.stringify(await confirm(b.desk, id, shown), (_, v: unknown) => (typeof v === 'bigint' ? String(v) : v))).toMatch(/speaks of an investigation/);
  expect(await all('SELECT id FROM orders WHERE proposal_id = ?', id)).toEqual([]);
  const say = async (over: Parameters<Bench['propose']>[1]): Promise<unknown> => { const next = pid(); await b.propose(next, over); return approve(b.desk, next); };
  expect(JSON.stringify(await say({}), (_, v: unknown) => (typeof v === 'bigint' ? String(v) : v))).toMatch(/speaks of an investigation/);
  expect(JSON.stringify(await say({ side: 'sell' }), (_, v: unknown) => (typeof v === 'bigint' ? String(v) : v))).not.toMatch(/headline/);
});
