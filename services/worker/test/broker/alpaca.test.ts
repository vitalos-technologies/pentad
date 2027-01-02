// BRK-001, BRK-003, BRK-010, BRK-012, BRK-014, SEC-004: the Alpaca adapter against sample answers. The samples follow the
// shapes in Alpaca's API reference (read 29 Dec 2026): FROM THE DOCUMENTATION, NOT RECORDED from an account. They prove how
// the adapter reads these shapes, not that Alpaca sends them. The probe checks that (BRK-050).
import { beforeEach, expect, test, vi } from 'vitest';
import { AlpacaReads, symbolOf } from '../../src/broker/alpaca.ts';
import { REPLACED } from '../../src/broker/broker.ts';
import { d } from './market.ts';

const ACCOUNT = { account_number: 'PA0000000000', status: 'ACTIVE', trading_blocked: false, account_blocked: false, trade_suspended_by_user: false, multiplier: '1', cash: '84442.2', equity: '102420.00', shorting_enabled: false };
const SETTINGS = { no_shorting: true, max_margin_multiplier: '1', fractional_trading: true, suspend_trade: false };
const ORDER = {
  id: '61e69015-8549-4bfd-b9e4-000000000001', client_order_id: 'pentad-p1-entry', created_at: '2026-12-29T21:46:00.123456789Z', submitted_at: '2026-12-29T21:46:00.223456789Z', asset_class: 'us_equity', symbol: 'NOVA',
  notional: null, qty: '9.895', filled_qty: '0', filled_avg_price: null, type: 'limit', side: 'buy', time_in_force: 'day', limit_price: '414', stop_price: null, status: 'accepted', extended_hours: false,
};
/** Another order's id, in Alpaca's form. */
const OTHER = '61e69015-8549-4bfd-b9e4-000000000002';
const NO_ANSWER = { name: 'BrokerError', kind: 'no_answer' }, REFUSED = { name: 'BrokerError', kind: 'refused' };

type Reply = object | Response | Error;
interface Sent { method: string; path: string; query: Record<string, string>; body: unknown; request: Request }
/** Answers by "METHOD path"; a list answers in turn, and its last one goes on. Anything not listed fails the test. */
const alpaca = (replies: Record<string, Reply | Reply[]> = {}): { broker: AlpacaReads; sent: Sent[] } => {
  const sent: Sent[] = [], all: Record<string, Reply | Reply[]> = { 'GET /v2/account': ACCOUNT, 'GET /v2/account/configurations': SETTINGS, ...replies };
  const transport = async (request: Request): Promise<Response> => {
    const url = new URL(request.url), key = `${request.method} ${url.pathname}`, text = await request.text();
    sent.push({ method: request.method, path: url.pathname, query: Object.fromEntries(url.searchParams), body: text ? JSON.parse(text) : null, request });
    const listed = all[key], reply = Array.isArray(listed) ? (listed.length > 1 ? listed.shift() : listed[0]) : listed;
    if (reply === undefined) throw new Error(`the test has no answer for ${key}`);
    if (reply instanceof Error) throw reply;
    return reply instanceof Response ? reply.clone() : Response.json(reply);
  };
  return { broker: new AlpacaReads({ setting: 'alpaca', mode: 'paper', keyId: 'the-key-id', secretKey: 'the-secret', transport }), sent };
};
const no = (status: number, body: object = { code: 40310000, message: 'account PA0000000000 has too little' }): Response => Response.json(body, { status });
const NONE = no(404, { code: 40410000, message: 'order not found for PA0000000000' });
const BY_ID = 'GET /v2/orders:by_client_order_id';

let logged: string[] = [];
beforeEach(() => { logged = []; vi.restoreAllMocks(); vi.spyOn(console, 'warn').mockImplementation((line: string) => { logged.push(line); }); });

test('live is refused before anything is asked, and so are missing keys', () => {
  expect(() => new AlpacaReads({ setting: 'alpaca', mode: 'live', keyId: 'k', secretKey: 's' })).toThrow('live trading is locked');
  for (const keys of [{ keyId: '', secretKey: 's' }, { keyId: 'k', secretKey: '' }]) expect(() => new AlpacaReads({ setting: 'alpaca', mode: 'paper', ...keys })).toThrow('keys');
});

const READS: ((b: AlpacaReads) => Promise<unknown>)[] = [b => b.account(), b => b.positions(), b => b.clock(), b => b.asset('NOVA'), b => b.getOrder('x'), b => b.getOrderById(OTHER), b => b.openOrders(), b => b.isBlocked(), b => b.activities('2026-12-29T00:00:00Z')];
test('with BROKER fake nothing is asked, although the keys are there', async () => {
  const transport = vi.fn(async () => Response.json({})), b = new AlpacaReads({ setting: 'fake', mode: 'paper', keyId: 'k', secretKey: 's', transport });
  for (const call of READS) await expect(call(b)).rejects.toMatchObject(REFUSED);
  expect(transport).not.toHaveBeenCalled();
});

test('it can only read: no method for an order, and every request of every method is a GET without a body', async () => {
  const transport = vi.fn<(request: Request) => Promise<Response>>(async () => Response.json({})), b = new AlpacaReads({ setting: 'alpaca', mode: 'paper', keyId: 'k', secretKey: 's', transport });
  expect(Object.getOwnPropertyNames(AlpacaReads.prototype).sort()).toEqual(['account', 'activities', 'asset', 'clock', 'constructor', 'getOrder', 'getOrderById', 'isBlocked', 'openOrders', 'positions']);
  for (const call of READS) await call(b).catch(() => undefined);
  expect(transport.mock.calls.length).toBeGreaterThanOrEqual(READS.length);
  for (const [q] of transport.mock.calls) expect([q.method, q.body]).toEqual(['GET', null]);
});

test('silence in every form is no answer, and a refused key says so for the account', async () => {
  for (const reply of [new Error('the line dropped'), no(500), no(503), no(429), no(408), new Response(null, { status: 302, headers: { location: 'https://example.invalid/' } }), new Response('<html>'), new Response('{"id":'), Response.json({ id: 1 })]) {
    const { broker, sent } = alpaca({ [BY_ID]: reply });
    await expect(broker.getOrder('pentad-p1-entry')).rejects.toMatchObject(NO_ANSWER);
    expect(sent).toHaveLength(1); // asked once
  }
  const { broker } = alpaca({ [BY_ID]: [NONE, no(401), no(500)] });
  expect(await broker.getOrder('pentad-p1-entry')).toBeNull(); // only this means that there is none
  for (let i = 0; i < 2; i++) await expect(broker.getOrder('pentad-p1-entry')).rejects.toMatchObject(NO_ANSWER);
  for (const status of [401, 403]) await expect(alpaca({ 'GET /v2/account': no(status) }).broker.account()).rejects.toMatchObject({ ...REFUSED, message: 'the keys were refused' });
});

test('"there is none" is believed only in Alpaca\'s own form: any other 404 is no answer, for an order and for an asset', async () => {
  for (const reply of [new Response('<html>Not Found</html>', { status: 404 }), new Response(null, { status: 404 }), new Response('{"code":404', { status: 404 }), no(404, { code: 40010001, message: 'endpoint not found' }), no(404, { message: 'Not Found' }), no(404, { code: '40410000' }), no(404, [])]) {
    const { broker } = alpaca({ [BY_ID]: reply, [`GET /v2/orders/${OTHER}`]: reply, 'GET /v2/assets/NOVA': reply });
    for (const ask of [broker.getOrder('pentad-p1-entry'), broker.getOrderById(OTHER), broker.asset('NOVA')]) await expect(ask).rejects.toMatchObject(NO_ANSWER);
  }
});

test('an answer about another order, or without what an order must have, is no answer', async () => {
  const { broker } = alpaca({ [BY_ID]: ORDER, [`GET /v2/orders/${OTHER}`]: ORDER });
  await expect(broker.getOrder('pentad-p2-entry')).rejects.toMatchObject(NO_ANSWER);
  await expect(broker.getOrderById(OTHER)).rejects.toMatchObject(NO_ANSWER);
  for (const odd of [{ qty: null }, { limit_price: null }, { type: 'stop_limit', stop_price: null }, { type: 'stop', stop_price: null }, { status: 'filled' }, { filled_qty: undefined }, { status: 'partially_filled', filled_qty: '4' }]) {
    await expect(alpaca({ [BY_ID]: { ...ORDER, ...odd } }).broker.getOrder('pentad-p1-entry'), JSON.stringify(odd)).rejects.toMatchObject(NO_ANSWER);
  }
  // Made elsewhere for an amount of money: no quantity until it fills.
  expect(await alpaca({ [BY_ID]: { ...ORDER, type: 'market', limit_price: null, qty: null, notional: '50' } }).broker.getOrder('pentad-p1-entry')).toMatchObject({ qty: 0n });
});

test('every request goes to the paper host, with the keys in the headers only, and follows no redirect', async () => {
  const { broker, sent } = alpaca({ 'GET /v2/positions': [[]], 'GET /v2/orders': [[]] });
  await Promise.all([broker.account(), broker.positions(), broker.openOrders()]);
  expect(sent).toHaveLength(4);
  for (const { request } of sent) {
    expect([request.method, request.body]).toEqual(['GET', null]);
    expect(new URL(request.url).host).toBe('paper-api.alpaca.markets');
    expect(request.redirect).toBe('manual');
    expect([request.headers.get('apca-api-key-id'), request.headers.get('apca-api-secret-key')]).toEqual(['the-key-id', 'the-secret']);
    expect(request.url).not.toMatch(/the-key-id|the-secret/);
  }
});

test('the account, to the cent; a number that is not a paper account\'s is refused', async () => {
  expect(await alpaca().broker.account()).toEqual({ mode: 'paper', canTrade: true, noShorting: true, marginMultiplier: d('1'), cashCents: 8_444_220n, equityCents: 10_242_000n, fractions: true });
  await expect(alpaca({ 'GET /v2/account': { ...ACCOUNT, account_number: '123456789' } }).broker.account()).rejects.toMatchObject(REFUSED);
  for (const blocked of [{ status: 'ACCOUNT_CLOSED' }, { trading_blocked: true }, { account_blocked: true }, { trade_suspended_by_user: true }, { trading_blocked: undefined }]) {
    expect((await alpaca({ 'GET /v2/account': { ...ACCOUNT, ...blocked } }).broker.account()).canTrade).toBe(false);
  }
  await expect(alpaca({ 'GET /v2/account': { ...ACCOUNT, cash: undefined } }).broker.account()).rejects.toMatchObject(NO_ANSWER);
});

test('positions: exact, a coin under Pentad\'s name, a short one below zero, and no price is no price', async () => {
  const p = { asset_id: OTHER, asset_class: 'us_equity', symbol: 'NOVA', qty: '9.895', side: 'long', current_price: '412.6', market_value: '4082.677' };
  const { broker } = alpaca({ 'GET /v2/positions': [[p, { ...p, asset_class: 'crypto', symbol: 'BTCUSD', qty: '0.000000001' }, { ...p, side: 'short', qty: '-3' }, { ...p, current_price: null, market_value: null }, { ...p, asset_class: 'us_option' }]] });
  expect(await broker.positions()).toMatchObject([
    { symbol: 'NOVA', assetClass: 'us_equity', qty: d('9.895'), price: d('412.6'), valueCents: 408_268n, assetId: OTHER }, { symbol: 'BTC/USD', assetClass: 'crypto', qty: 1n }, { qty: d('-3') }, { price: null, valueCents: null }, { assetClass: 'other' }]);
  expect([symbolOf('BTC/USD', true), symbolOf('SHIBUSDT', true), symbolOf('ETHBTC', true), symbolOf('BTCUSD', false)]).toEqual(['BTC/USD', 'SHIB/USDT', 'ETH/BTC', 'BTCUSD']);
  expect(() => symbolOf('BTCEUR', true)).toThrow();
});

test('an open order for a coin is found under Pentad\'s name in either spelling, and an unknown name is an error, never passed on', async () => {
  const coin = { ...ORDER, asset_class: 'crypto', time_in_force: 'gtc' };
  expect((await alpaca({ 'GET /v2/orders': [[{ ...coin, symbol: 'BTCUSD' }, { ...coin, symbol: 'BTC/USD' }]] }).broker.openOrders()).map(o => o.symbol)).toEqual(['BTC/USD', 'BTC/USD']);
  await expect(alpaca({ 'GET /v2/orders': [[{ ...coin, symbol: 'BTCEUR' }]] }).broker.openOrders()).rejects.toMatchObject(NO_ANSWER);
  await expect(alpaca({ 'GET /v2/positions': [[{ asset_class: 'crypto', symbol: 'BTCEUR', qty: '1', side: 'long', current_price: '1', market_value: '1' }]] }).broker.positions()).rejects.toMatchObject(NO_ANSWER);
});

test('the clock in UTC, and an asset with a coin\'s own steps', async () => {
  const coin = { class: 'crypto', symbol: 'BTC/USD', status: 'active', tradable: true, fractionable: true, min_order_size: '0.0001', min_trade_increment: '0.0001', price_increment: '1' };
  const { broker, sent } = alpaca({
    'GET /v2/clock': { timestamp: '2026-12-29T16:46:00.123456789-05:00', is_open: false, next_open: '2026-12-30T09:30:00-05:00', next_close: '2026-12-30T16:00:00-05:00' },
    'GET /v2/assets/BTC%2FUSD': coin, 'GET /v2/assets/NOVA': { class: 'us_equity', symbol: 'NOVA', status: 'inactive', tradable: true, fractionable: true }, 'GET /v2/assets/NONE': NONE, 'GET /v2/assets/ODD': { ...coin, symbol: 'ETH/USD' },
  });
  expect(await broker.clock()).toEqual({ at: '2026-12-29T21:46:00.123Z', isOpen: false, nextOpen: '2026-12-30T14:30:00.000Z', nextClose: '2026-12-30T21:00:00.000Z' });
  expect(await broker.asset('BTC/USD')).toEqual({ symbol: 'BTC/USD', assetClass: 'crypto', tradable: true, fractionable: true, qtyStep: d('0.0001'), priceStep: d('1'), minQty: d('0.0001') });
  expect(await broker.asset('NOVA')).toMatchObject({ tradable: false, qtyStep: null, priceStep: null });
  expect(await broker.asset('NONE')).toBeNull();
  await expect(broker.asset('ODD')).rejects.toMatchObject(NO_ANSWER);
  expect(sent[1]!.request.url).toContain('BTC%2FUSD');
});

test('every state Alpaca lists', async () => {
  const state = async (status: string, filled = '0'): Promise<string> => (await alpaca({ [BY_ID]: { ...ORDER, status, filled_qty: status === 'filled' ? '9.895' : filled, filled_avg_price: '413' } }).broker.getOrder('pentad-p1-entry'))!.status;
  const of = (names: string[], filled?: string): Promise<string[]> => Promise.all(names.map(n => state(n, filled)));
  expect(await of(['new', 'accepted', 'pending_new', 'pending_cancel', 'accepted_for_bidding', 'held'])).toEqual(Array(6).fill('accepted'));
  expect(await of(['partially_filled', 'pending_cancel', 'new'], '4')).toEqual(Array(3).fill('partially_filled'));
  expect(await of(['filled', 'canceled', 'expired', 'rejected'])).toEqual(['filled', 'cancelled', 'expired', 'rejected']);
  expect(await of(['replaced', 'pending_replace', 'done_for_day', 'stopped', 'suspended', 'calculated', 'pending_review', 'something new'])).toEqual(Array(8).fill('other'));
});

test('an order changed at Alpaca has ended and the new one names it; one that a corporate action touched has no successor and stays open', async () => {
  const stop = { ...ORDER, side: 'sell', type: 'stop', limit_price: null, stop_price: '379.6' }, next = { ...stop, id: OTHER, client_order_id: 'made-by-alpaca', stop_price: '100', replaces: ORDER.id };
  const { broker } = alpaca({ [BY_ID]: [{ ...stop, status: 'replaced', replaced_by: OTHER }, { ...stop, status: 'replaced', replaced_by: null }], 'GET /v2/orders': [[next]] });
  expect(await broker.getOrder('pentad-p1-entry')).toMatchObject({ status: 'cancelled', reason: REPLACED });
  expect(await broker.getOrder('pentad-p1-entry')).toMatchObject({ status: 'other', reason: null });
  expect(await broker.openOrders()).toMatchObject([{ clientOrderId: 'made-by-alpaca', replaces: ORDER.id, stopPrice: d('100') }]);
  // Read by Alpaca's own id, for one that was changed in its turn.
  const by = alpaca({ [`GET /v2/orders/${OTHER}`]: [next, NONE, no(500)] }).broker;
  expect(await by.getOrderById(OTHER)).toMatchObject({ replaces: ORDER.id });
  expect(await by.getOrderById(OTHER)).toBeNull();
  await expect(by.getOrderById(OTHER)).rejects.toMatchObject(NO_ANSWER);
});

test('a list of open orders that fills its page was cut short, and counts as not read', async () => {
  await expect(alpaca({ 'GET /v2/orders': [Array.from({ length: 500 }, (_, i) => ({ ...ORDER, id: `o${i}` }))] }).broker.openOrders()).rejects.toMatchObject(NO_ANSWER);
});

test('activities: every page, oldest first, from the time asked for, and what each kind does', async () => {
  const fill = (n: number): object => ({ id: `f${n}`, activity_type: 'FILL', order_id: ORDER.id, price: '412.6', qty: '1', side: 'sell', symbol: 'NOVA', transaction_time: '2026-12-29T15:00:00.5Z', type: 'fill' });
  const other = (id: string, activity_type: string, more: object): object => ({ id, activity_type, created_at: '2026-12-29T16:00:00Z', date: '2026-12-29', ...more });
  const { broker, sent } = alpaca({ 'GET /v2/account/activities': [
    [{ ...fill(0), transaction_time: '2026-12-29T14:59:59.9Z' }, ...Array.from({ length: 99 }, (_, i) => fill(i + 1))],
    [other('a', 'DIV', { symbol: 'NOVA', net_amount: '1.02', qty: '2' }), other('b', 'CFEE', { symbol: 'BTCUSD', qty: '-0.000195', net_amount: '0' }), other('c', 'CSD', { net_amount: '500' }), other('d', 'CSW', { net_amount: '-20' }), other('e', 'JNLC', { net_amount: '-7.5' }),
      other('f', 'SPLIT', { symbol: 'NOVA', qty: '9.895' }), other('g', 'ACATS', { symbol: 'KITE', qty: '3' }), { ...fill(200), symbol: 'BTCUSD' }],
  ] });
  const all = await broker.activities('2026-12-29T15:00:00Z');
  expect(all).toHaveLength(107);
  expect(all[0]).toEqual({ id: 'f1', kind: 'fill', at: '2026-12-29T15:00:00.500Z', symbol: 'NOVA', brokerOrderId: ORDER.id, side: 'sell', qty: d('1'), price: d('412.6'), amountCents: null });
  expect(all.slice(99).map(a => [a.kind, a.symbol, a.qty, a.amountCents])).toEqual([
    ['dividend', 'NOVA', null, 102n], ['fee', 'BTC/USD', d('-0.000195'), 0n], ['deposit', null, null, 50_000n], ['withdrawal', null, null, -2_000n], ['withdrawal', null, null, -750n], ['split', 'NOVA', d('9.895'), null], ['other', 'KITE', d('3'), null], ['fill', 'BTC/USD', d('1'), null]]);
  expect(sent.map(s => [s.query.after, s.query.page_token, s.query.direction])).toEqual([['2026-12-28T23:59:59Z', undefined, 'asc'], ['2026-12-28T23:59:59Z', 'f99', 'asc']]);
  // With a date and no time a row belongs to its day, whatever the time asked for, and says so.
  const dated = alpaca({ 'GET /v2/account/activities': [[{ id: 'y', activity_type: 'CSD', date: '2026-12-28', net_amount: '1' }, { id: 'z', activity_type: 'CSD', date: '2026-12-29', net_amount: '2', status: 'executed' }, { id: 'zz', activity_type: 'DIV', date: '2026-12-29', net_amount: '3', status: 'canceled' }]] });
  expect(await dated.broker.activities('2026-12-29T15:00:00Z')).toEqual([{ id: 'z', kind: 'deposit', at: '2026-12-29T00:00:00.000Z', dated: true, symbol: null, brokerOrderId: null, side: null, qty: null, price: null, amountCents: 200n }]);
  await expect(alpaca({ 'GET /v2/account/activities': [Array.from({ length: 100 }, (_, i) => fill(i))] }).broker.activities('2026-12-29T15:00:00Z')).rejects.toMatchObject(NO_ANSWER); // twenty full pages: not all of it was read
});

test('SEC-013: a log line holds the status and Alpaca\'s code, and nothing of the answer or the keys', async () => {
  expect(await alpaca({ [BY_ID]: NONE }).broker.getOrder('pentad-p1-entry')).toBeNull();
  await expect(alpaca({ 'GET /v2/positions': new Error('PA0000000000') }).broker.positions()).rejects.toBeDefined();
  expect(logged.map(l => JSON.parse(l) as object)).toEqual([{ at: 'alpaca', part: 'order', answer: 404, code: 40410000 }, { at: 'alpaca', part: 'positions', answer: 0 }]);
  expect(logged.join()).not.toMatch(/PA0000000000|the-key-id|the-secret|pentad-p1/);
});

test('the id of the share is on an order as well, and one that is not there is none', async () => {
  const ids = async (order: object): Promise<unknown> => (await alpaca({ 'GET /v2/orders': [[order]] }).broker.openOrders())[0]!.assetId;
  expect([await ids({ ...ORDER, asset_id: OTHER }), await ids({ ...ORDER, asset_id: '' }), await ids({ ...ORDER, asset_id: 7 })]).toEqual([OTHER, null, null]);
});
