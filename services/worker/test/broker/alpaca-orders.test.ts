// BRK-003, BRK-010, BRK-012, BRK-014, SEC-004: placing and cancelling at Alpaca, against sample answers. The samples follow Alpaca's API
// reference (read 29 Dec 2026): FROM THE DOCUMENTATION, NOT RECORDED from an account. The probe checks the real one (BRK-050).
import { beforeEach, expect, test, vi } from 'vitest';
import { AlpacaBroker } from '../../src/broker/alpaca-orders.ts';
import type { OrderRequest } from '../../src/broker/broker.ts';
import { d } from './market.ts';

const ACCOUNT = { account_number: 'PA0000000000', status: 'ACTIVE', trading_blocked: false, account_blocked: false, trade_suspended_by_user: false, multiplier: '1', cash: '84442.2', equity: '102420.00', shorting_enabled: false };
const SETTINGS = { no_shorting: true, max_margin_multiplier: '1', fractional_trading: true, suspend_trade: false };
const ORDER = {
  id: '61e69015-8549-4bfd-b9e4-000000000001', client_order_id: 'pentad-p1-entry', created_at: '2026-12-29T21:46:00.123456789Z', submitted_at: '2026-12-29T21:46:00.223456789Z', asset_class: 'us_equity', symbol: 'NOVA',
  notional: null, qty: '9.895', filled_qty: '0', filled_avg_price: null, type: 'limit', side: 'buy', time_in_force: 'day', limit_price: '414', stop_price: null, status: 'accepted', extended_hours: false,
};
const ENTRY: OrderRequest = { clientOrderId: 'pentad-p1-entry', symbol: 'NOVA', assetClass: 'us_equity', qty: d('9.895'), purpose: 'entry', limitPrice: d('414'), maxCostCents: 409_653n };
const NO_ANSWER = { name: 'BrokerError', kind: 'no_answer' }, REFUSED = { name: 'BrokerError', kind: 'refused' };

type Reply = object | Response | Error;
interface Sent { method: string; path: string; query: Record<string, string>; body: unknown; request: Request }
/** Answers by "METHOD path"; a list answers in turn, and its last one goes on. Anything not listed fails the test. */
const alpaca = (replies: Record<string, Reply | Reply[]> = {}): { broker: AlpacaBroker; sent: Sent[] } => {
  const sent: Sent[] = [], all: Record<string, Reply | Reply[]> = { 'GET /v2/account': ACCOUNT, 'GET /v2/account/configurations': SETTINGS, ...replies };
  const transport = async (request: Request): Promise<Response> => {
    const url = new URL(request.url), key = `${request.method} ${url.pathname}`, text = await request.text();
    sent.push({ method: request.method, path: url.pathname, query: Object.fromEntries(url.searchParams), body: text ? JSON.parse(text) : null, request });
    const listed = all[key], reply = Array.isArray(listed) ? (listed.length > 1 ? listed.shift() : listed[0]) : listed;
    if (reply === undefined) throw new Error(`the test has no answer for ${key}`);
    if (reply instanceof Error) throw reply;
    return reply instanceof Response ? reply.clone() : Response.json(reply);
  };
  return { broker: new AlpacaBroker({ setting: 'alpaca', mode: 'paper', keyId: 'the-key-id', secretKey: 'the-secret', transport }), sent };
};
const no = (status: number, body: object = { code: 40310000, message: 'account PA0000000000 has too little' }): Response => Response.json(body, { status });
const NONE = no(404, { code: 40410000, message: 'order not found for PA0000000000' });
const BY_ID = 'GET /v2/orders:by_client_order_id';

let logged: string[] = [];
beforeEach(() => { logged = []; vi.restoreAllMocks(); vi.spyOn(console, 'warn').mockImplementation((line: string) => { logged.push(line); }); });

test('live, missing keys, and BROKER fake: nothing is sent', async () => {
  expect(() => new AlpacaBroker({ setting: 'alpaca', mode: 'live', keyId: 'k', secretKey: 's' })).toThrow('live trading is locked');
  const transport = vi.fn(async () => Response.json({})), b = new AlpacaBroker({ setting: 'fake', mode: 'paper', keyId: 'k', secretKey: 's', transport });
  for (const call of [b.cancelOrder(ORDER.id), b.account()]) await expect(call).rejects.toMatchObject(REFUSED);
  await expect(b.placeOrder(ENTRY)).rejects.toMatchObject(NO_ANSWER);
  expect(transport).not.toHaveBeenCalled();
});

test('an order and a cancel go to the paper host, with the keys in the headers only, and follow no redirect', async () => {
  const { broker, sent } = alpaca({ 'POST /v2/orders': ORDER, [`DELETE /v2/orders/${ORDER.id}`]: new Response(null, { status: 204 }) });
  await broker.placeOrder(ENTRY); await broker.cancelOrder(ORDER.id);
  expect(sent.map(s => s.method).sort()).toEqual(['DELETE', 'GET', 'GET', 'POST']);
  for (const { request } of sent) {
    expect([new URL(request.url).host, request.redirect, request.headers.get('apca-api-key-id'), request.headers.get('apca-api-secret-key')]).toEqual(['paper-api.alpaca.markets', 'manual', 'the-key-id', 'the-secret']);
    expect(request.url).not.toMatch(/the-key-id|the-secret/);
  }
});

test('every order of the spec as it is written to Alpaca', async () => {
  const coin = { symbol: 'BTC/USD', assetClass: 'crypto', qty: d('0.5') } as const, share = { symbol: 'NOVA', assetClass: 'us_equity', qty: d('9.895') } as const;
  const write = async (order: OrderRequest): Promise<unknown> => {
    const { broker, sent } = alpaca({ 'POST /v2/orders': no(422), [BY_ID]: NONE });
    await expect(broker.placeOrder(order)).rejects.toMatchObject(REFUSED);
    return sent.find(s => s.method === 'POST')!.body;
  };
  expect(await write(ENTRY)).toEqual({ symbol: 'NOVA', qty: '9.895', side: 'buy', type: 'limit', time_in_force: 'day', limit_price: '414', client_order_id: 'pentad-p1-entry', extended_hours: false, position_intent: 'buy_to_open' });
  expect(await write({ ...share, clientOrderId: 'e', purpose: 'exit' })).toEqual({ symbol: 'NOVA', qty: '9.895', side: 'sell', type: 'market', time_in_force: 'day', client_order_id: 'e', extended_hours: false, position_intent: 'sell_to_close' });
  expect(await write({ ...share, clientOrderId: 's', purpose: 'stop', stopPrice: d('379.6') })).toMatchObject({ side: 'sell', type: 'stop', time_in_force: 'day', stop_price: '379.6', position_intent: 'sell_to_close' });
  expect(await write({ ...coin, clientOrderId: 'c', purpose: 'entry', limitPrice: d('100'), maxCostCents: 5_000n })).toEqual({ symbol: 'BTC/USD', qty: '0.5', side: 'buy', type: 'limit', time_in_force: 'gtc', limit_price: '100', client_order_id: 'c', extended_hours: false });
  expect(await write({ ...coin, clientOrderId: 'cs', purpose: 'stop', stopPrice: d('92'), limitPrice: d('91.08') })).toMatchObject({ type: 'stop_limit', time_in_force: 'gtc', stop_price: '92', limit_price: '91.08' });
});

test('an order is taken; its answer is read exactly', async () => {
  const { broker } = alpaca({ 'POST /v2/orders': ORDER });
  expect(await broker.placeOrder(ENTRY)).toEqual({
    brokerOrderId: ORDER.id, clientOrderId: 'pentad-p1-entry', symbol: 'NOVA', side: 'buy', type: 'limit', timeInForce: 'day', limitPrice: d('414'), stopPrice: null, qty: d('9.895'), status: 'accepted', filledQty: 0n, avgFillPrice: null,
    submittedAt: '2026-12-29T21:46:00.223Z', reason: null, replaces: null, assetId: null });
});

test('nothing is sent when the order costs more than its maximum, or the account may short, borrow or is blocked', async () => {
  for (const [replies, order] of [
    [{}, { ...ENTRY, maxCostCents: 409_652n }], [{}, { ...ENTRY, qty: 0n }],
    [{ 'GET /v2/account/configurations': { ...SETTINGS, no_shorting: false } }, ENTRY], [{ 'GET /v2/account/configurations': {} }, ENTRY], [{ 'GET /v2/account': { ...ACCOUNT, multiplier: '2' } }, ENTRY],
    [{ 'GET /v2/account': { ...ACCOUNT, trading_blocked: true } }, ENTRY], [{ 'GET /v2/account': { ...ACCOUNT, account_number: 'X1' } }, ENTRY],
  ] as [Record<string, Reply>, OrderRequest][]) {
    const { broker, sent } = alpaca(replies);
    await expect(broker.placeOrder(order)).rejects.toMatchObject(order === ENTRY ? NO_ANSWER : REFUSED); // what the account does not pass is no refusal of Alpaca's
    expect(sent.some(s => s.method === 'POST')).toBe(false);
  }
  // The account could not be read: nothing was sent, but it may be tried again, so it is not a refusal.
  const { broker, sent } = alpaca({ 'GET /v2/account': [no(500), ACCOUNT], 'POST /v2/orders': ORDER });
  await expect(broker.placeOrder(ENTRY)).rejects.toMatchObject(NO_ANSWER);
  await broker.placeOrder(ENTRY);
  expect(sent.filter(s => s.method === 'POST')).toHaveLength(1);
});

test('RSK-021: a stop-loss and a sale go out on an account that may short or borrow, or that cannot be read at all; not on one that says it is blocked or no paper account', async () => {
  const STOP: OrderRequest = { clientOrderId: 'pentad-p1-stop-1', symbol: 'NOVA', assetClass: 'us_equity', qty: d('9.895'), purpose: 'stop', stopPrice: d('379.6') }, EXIT: OrderRequest = { clientOrderId: 'pentad-p2-exit', symbol: 'NOVA', assetClass: 'us_equity', qty: d('9.895'), purpose: 'exit' };
  const taken = { ...ORDER, side: 'sell', limit_price: null }, answers = new Map<OrderRequest, object>([[STOP, { ...taken, client_order_id: STOP.clientOrderId, type: 'stop', stop_price: '379.6' }], [EXIT, { ...taken, client_order_id: EXIT.clientOrderId, type: 'market' }]]);
  for (const [order, answer] of answers) {
    for (const odd of [{ 'GET /v2/account/configurations': { ...SETTINGS, no_shorting: false } }, { 'GET /v2/account/configurations': no(500) }, { 'GET /v2/account': { ...ACCOUNT, multiplier: '2' } }] as Record<string, Reply>[]) {
      const { broker, sent } = alpaca({ ...odd, 'POST /v2/orders': answer });
      await expect(broker.placeOrder(ENTRY)).rejects.toBeDefined(); // a buy waits, and does not stand in the way of a sale
      expect(await broker.placeOrder(order), order.purpose).toMatchObject({ side: 'sell' });
      await expect(broker.placeOrder(ENTRY)).rejects.toBeDefined(); // nor does the sale open the way for a buy
      expect(sent.filter(s => s.method === 'POST')).toHaveLength(1);
    }
    for (const silence of [no(500), no(429), new Response('<html>'), new Error('the line dropped')]) {
      const { broker, sent } = alpaca({ 'GET /v2/account': [silence, silence, { ...ACCOUNT, trading_blocked: true }], 'POST /v2/orders': answer });
      expect(await broker.placeOrder(order), order.purpose).toMatchObject({ side: 'sell' });
      await expect(broker.placeOrder(ENTRY)).rejects.toMatchObject(NO_ANSWER); // a buy waits for an answer
      await expect(broker.placeOrder(order)).rejects.toBeDefined(); // asked again, and now it says that it is blocked
      expect(new Set(sent.map(q => new URL(q.request.url).host))).toEqual(new Set(['paper-api.alpaca.markets']));
      expect(sent.filter(s => s.method === 'POST')).toHaveLength(1);
    }
    for (const bad of [{ ...ACCOUNT, trading_blocked: true }, { ...ACCOUNT, account_number: 'X1' }, no(401)]) {
      const { broker, sent } = alpaca({ 'GET /v2/account': bad, 'POST /v2/orders': answer });
      await expect(broker.placeOrder(order)).rejects.toBeDefined();
      expect(sent.some(s => s.method === 'POST')).toBe(false);
    }
  }
});

test('an id goes into an address only in Alpaca\'s own form: anything else could be the address of all orders', async () => {
  for (const id of ['', '.', '..', '../orders', ' ', `${ORDER.id}/..`, `${ORDER.id}\n`, 'x']) {
    const { broker, sent } = alpaca();
    await expect(broker.cancelOrder(id), JSON.stringify(id)).rejects.toMatchObject(REFUSED);
    await expect(broker.getOrderById(id), JSON.stringify(id)).rejects.toMatchObject(REFUSED);
    expect(sent).toEqual([]);
  }
});

test('a refusal: the first order when the id was used already, no when there is none, not known when that cannot be read', async () => {
  const again = alpaca({ 'POST /v2/orders': no(422, { code: 40010001, message: 'client_order_id must be unique' }), [BY_ID]: { ...ORDER, status: 'filled', filled_qty: '9.895', filled_avg_price: '412.6' } });
  expect(await again.broker.placeOrder(ENTRY)).toMatchObject({ brokerOrderId: ORDER.id, status: 'filled', avgFillPrice: d('412.6') });
  expect(again.sent.at(-1)).toMatchObject({ query: { client_order_id: 'pentad-p1-entry' } });

  await expect(alpaca({ 'POST /v2/orders': no(403), [BY_ID]: NONE }).broker.placeOrder(ENTRY)).rejects.toMatchObject({ ...REFUSED, message: 'Alpaca refused (403, 40310000)' });
  // The id is used, and there is no such order: one of the two is not so.
  await expect(alpaca({ 'POST /v2/orders': no(422, { code: 40010001, message: 'client_order_id must be unique' }), [BY_ID]: NONE }).broker.placeOrder(ENTRY)).rejects.toMatchObject(NO_ANSWER);
  // A 404 that is not Alpaca's own does not make the refusal sure.
  await expect(alpaca({ 'POST /v2/orders': no(403), [BY_ID]: new Response('<html>', { status: 404 }) }).broker.placeOrder(ENTRY)).rejects.toMatchObject(NO_ANSWER);
  await expect(alpaca({ 'POST /v2/orders': no(403), [BY_ID]: no(500) }).broker.placeOrder(ENTRY)).rejects.toMatchObject(NO_ANSWER);
  for (const other of [{ qty: '9.896' }, { symbol: 'KITE' }, { side: 'sell' }, { type: 'market' }, { limit_price: '415' }, { time_in_force: 'gtc' }, { stop_price: '1' }, { client_order_id: 'x' }]) {
    await expect(alpaca({ 'POST /v2/orders': { ...ORDER, ...other } }).broker.placeOrder(ENTRY), JSON.stringify(other)).rejects.toMatchObject(NO_ANSWER);
  }
});

test('silence in every form is never a no, and nothing is sent twice from here', async () => {
  for (const reply of [new Error('the line dropped'), no(500), no(503), no(429), no(408), new Response(null, { status: 302, headers: { location: 'https://example.invalid/' } }), new Response('<html>'), new Response('{"id":'), Response.json({ id: 1 })]) {
    // Not even when a look for the order would find none: it may still be on its way.
    const { broker, sent } = alpaca({ 'POST /v2/orders': reply, [BY_ID]: NONE });
    await expect(broker.placeOrder(ENTRY)).rejects.toMatchObject(NO_ANSWER);
    expect(sent.filter(s => s.method === 'POST')).toHaveLength(1);
  }
  const { broker } = alpaca({ [BY_ID]: [NONE, no(401), no(500), new Error('x')] });
  expect(await broker.getOrder('pentad-p1-entry')).toBeNull(); // only this means that there is none
  for (let i = 0; i < 3; i++) await expect(broker.getOrder('pentad-p1-entry')).rejects.toMatchObject(NO_ANSWER);
});

test('a cancel: taken, no longer possible, and no answer', async () => {
  const cancel = (reply: Reply): Promise<void> => alpaca({ [`DELETE /v2/orders/${ORDER.id}`]: reply }).broker.cancelOrder(ORDER.id);
  await expect(cancel(new Response(null, { status: 204 }))).resolves.toBeUndefined();
  await expect(cancel(no(422))).rejects.toMatchObject(REFUSED);
  await expect(cancel(no(504))).rejects.toMatchObject(NO_ANSWER);
});

test('SEC-013: a refused order leaves the status and Alpaca\'s own number in the log, and nothing of the answer, the order or the keys', async () => {
  await expect(alpaca({ 'POST /v2/orders': no(403), [BY_ID]: NONE }).broker.placeOrder(ENTRY)).rejects.toBeDefined();
  expect(logged.map(l => JSON.parse(l) as object)).toEqual([{ at: 'alpaca', part: 'orders', answer: 403, code: 40310000 }, { at: 'alpaca', part: 'order', answer: 404, code: 40410000 }]);
  expect(logged.join()).not.toMatch(/PA0000000000|the-key-id|the-secret|pentad-p1|NOVA/);
});
