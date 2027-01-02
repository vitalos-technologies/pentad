// RSK-033: a share that was bought is gone from the account, and another name stands there.
import { afterEach, expect, test, vi } from 'vitest';
import { approve } from '../../src/broker/decide.ts';
import { minute } from '../../src/broker/round.ts';
import { readGateState } from '../../src/broker/state.ts';
import { readBare } from '../../src/broker/bare.ts';
import { all, bench, confirm, db, pid, type Bench } from './bench.ts';
import { d } from './market.ts';

afterEach(() => { vi.restoreAllMocks(); });
const go = async (b: Bench, minutes: number): Promise<void> => { for (let i = 0; i < minutes; i++) { b.clock.now = new Date(Date.parse(b.clock.now) + 60_000).toISOString(); await minute(b.desk, b.account); } };
const PRICES = { NOVA: [{ at: '2026-12-29T14:30:00Z', price: d('412.6') }, { at: '2026-12-30T14:59:00Z', price: d('412.6') }], 'COIN/USD': [{ at: '2026-12-29T14:30:00Z', price: d('183.5') }, { at: '2026-12-29T21:45:00Z', price: d('183.5') }, { at: '2026-12-30T14:59:00Z', price: d('183.5') }] };
const COIN = { symbol: 'COIN/USD', assetClass: 'crypto' as const, qty: '2', limit: '185.34', stop: '168.82', reference: '183.5' };
const holding = async (over: Parameters<Bench['propose']>[1] = {}, prices: typeof PRICES = PRICES): Promise<Bench> => {
  const b = await bench(undefined, { prices });
  await minute(b.desk, b.account);
  const id = pid(), shown = await b.propose(id, over);
  await approve(b.desk, id); await confirm(b.desk, id, shown);
  b.clock.now = '2026-12-30T15:00:00Z';
  b.desk.prices = { latest: async names => new Map(names.map(n => [n, { price: d(n === 'COIN/USD' ? '183.5' : '412.6'), at: b.clock.now }])) };
  await go(b, 3);
  expect(await open(b)).toHaveLength(1);
  return b;
};
/** From here on the account shows its shares under these names, '' for none, and beside them one from elsewhere. */
const shows = (b: Bench, names: Record<string, string>, { as = q => q, beside }: { as?: (qty: bigint) => bigint; beside?: string } = {}): void => {
  const real = b.broker.positions.bind(b.broker), more = beside ? [{ symbol: beside, assetClass: 'us_equity' as const, qty: d('3'), price: d('10'), valueCents: 3_000n }] : [];
  vi.spyOn(b.broker, 'positions').mockImplementation(async () => [...(await real()).flatMap(p => (names[p.symbol] === '' ? [] : [{ ...p, symbol: names[p.symbol] ?? p.symbol, qty: as(p.qty), ...(names[p.symbol] ? { assetId: 'another' } : {}) }])), ...more]);
};
const open = async (b: Bench): Promise<string[]> => (await b.broker.openOrders()).map(o => o.symbol);
const told = (b: Bench): Promise<{ kind: string; title: string; body: string }[]> => all("SELECT kind, title, body FROM notifications WHERE account_id = ? AND dedupe_key LIKE '%:ticker:%' ORDER BY rowid", b.account);
const stops = (b: Bench): Promise<{ symbol: string; status: string }[]> => all("SELECT o.symbol, s.status FROM orders o JOIN v_order_status s ON s.order_id = o.id WHERE o.account_id = ? AND o.purpose = 'stop' ORDER BY o.rowid", b.account);
const stopped = (b: Bench): Promise<{ state: string; cause: string }[]> => all('SELECT state, cause FROM switch_events WHERE account_id = ?', b.account);
const STANDS = "The account shows NEWT. Its stop-loss may not work any more, ends at the next close, and Pentad places no new one. Look in Alpaca's own app.";
const NONE = "The account shows NEWT. It has no stop-loss, and Pentad places no new one. Look in Alpaca's own app.";

test.each([['the same number', (q: bigint) => q], ['another number, as with a split at the same time', (q: bigint) => q * 2n]])('RSK-033: a name that was not bought stands in the place of one that was, with %s: the stop-loss stays, trading stops, and the Owner is told what it is worth', async (_, as) => {
  const b = await holding();
  shows(b, { NOVA: 'NEWT' }, { as });
  await go(b, 4);
  expect([await open(b), await stops(b)]).toEqual([['NOVA'], [{ symbol: 'NOVA', status: 'accepted' }]]);
  expect(await stopped(b)).toEqual([{ state: 'on', cause: 'reconciliation' }]);
  expect(await told(b)).toEqual([{ kind: 'safety', title: 'NOVA may have a new ticker', body: STANDS }]);
  // The close ends it. None follows, under either name, and that is told as well.
  b.clock.now = '2026-12-30T21:00:30Z'; await go(b, 3);
  expect(await open(b)).toEqual([]);
  expect((await stops(b)).map(s => s.symbol)).toEqual(['NOVA']);
  expect((await told(b)).map(t => t.body)).toEqual([STANDS, NONE]);
  const look = (await readBare(db, b.account).first<{ about: string }>())!;
  expect((JSON.parse(look.about) as { bare: unknown }).bare).toEqual([{ symbol: 'NOVA', placing: false }]);
});

test('RSK-033: Alpaca took the stop-loss away with the old name: it is called gone, and nothing says that the next one is on its way', async () => {
  const b = await holding();
  shows(b, { NOVA: 'NEWT' });
  for (const o of await b.broker.openOrders()) await b.broker.cancelOrder(o.brokerOrderId);
  await go(b, 4);
  expect((await told(b)).map(t => t.body)).toEqual([NONE]);
  expect(await all("SELECT title FROM notifications WHERE account_id = ? AND (title LIKE '%cancelled%' OR body LIKE '%places the next%')", b.account)).toEqual([]);
  expect((await stops(b)).every(s => s.symbol === 'NOVA')).toBe(true);
});

test('RSK-033: gone with nothing strange in the account, it was sold: its stop-loss goes', async () => {
  const b = await holding();
  shows(b, { NOVA: '' });
  await go(b, 3);
  expect([await open(b), await told(b)]).toEqual([[], []]);
});

test('RSK-033: sold in Alpaca’s own app beside a share from elsewhere: the list of trades says so, and its stop-loss goes', async () => {
  const b = await holding();
  b.broker.outside({ kind: 'fill', symbol: 'NOVA', side: 'sell', qty: d('9.895'), price: d('412.6'), amountCents: 408_268n });
  shows(b, { NOVA: '' }, { beside: 'OUTS' });
  await go(b, 4);
  expect([await open(b), await told(b)]).toEqual([[], []]);
});

test('RSK-033: a coin has no ticker to change: its stop-loss, which has no end, goes as ever', async () => {
  const b = await holding(COIN);
  shows(b, { 'COIN/USD': '' }, { beside: 'OUTS' });
  await go(b, 3);
  expect([await open(b), await told(b)]).toEqual([[], []]);
});

test.each([['can sell short', { noShorting: false }], ['could not be read', null]])('RSK-033: an account that %s keeps no stop-loss for a name that is gone', async (_, over) => {
  const b = await holding(), account = b.broker.account.bind(b.broker);
  shows(b, { NOVA: 'NEWT' });
  vi.spyOn(b.broker, 'account').mockImplementation(async () => { if (!over) throw Object.assign(new Error('x'), { name: 'BrokerError' }); return { ...await account(), ...over }; });
  await go(b, 3);
  expect(await open(b)).toEqual([]);
  expect((await told(b))[0]!.body).toContain('Pentad cancelled its stop-loss');
});

test('RSK-033: what it cannot find out it does not guess: a round that fails there takes no stop-loss of a share away, and says it was not whole', async () => {
  const b = await holding(), prepare = db.prepare.bind(db);
  shows(b, { NOVA: '' }, { beside: 'OUTS' });
  vi.spyOn(db, 'prepare').mockImplementation(sql => { if (sql.includes('json_each(?2)') && sql.includes("purpose = 'entry'")) throw new Error('x'); return prepare(sql); });
  await go(b, 2);
  expect(await open(b)).toEqual(['NOVA']);
});

test('RSK-033: Alpaca\u2019s list of trades can\u2019t be read: the stop-loss stays and the Owner is told; can the account not be read either, it goes', async () => {
  const b = await holding(), no = (): Promise<never> => Promise.reject(Object.assign(new Error('x'), { name: 'BrokerError' }));
  shows(b, { NOVA: 'NEWT' });
  const list = vi.spyOn(b.broker, 'activities').mockImplementation(no);
  await go(b, 3);
  expect([await open(b), (await told(b)).map(t => t.body)]).toEqual([['NOVA'], [STANDS]]);
  vi.spyOn(b.broker, 'account').mockImplementation(no);
  await go(b, 1);
  expect(list).toHaveBeenCalled();
  expect(await open(b)).toEqual([]);
  expect((await told(b)).at(-1)!.body).toContain('Pentad cancelled its stop-loss');
});

const placed = (b: Bench): Promise<unknown[]> => all("SELECT o.symbol, o.qty, o.stop_price AS stop, s.status FROM orders o JOIN v_order_status s ON s.order_id = o.id WHERE o.account_id = ? AND o.purpose = 'stop' ORDER BY o.rowid", b.account);
const OLD = { symbol: 'NOVA', qty: '9.895', stop: '379.6' }, NEW = { ...OLD, symbol: 'NEWT' };

test('RSK-033: the same share by Alpaca\u2019s own id, and as many of them: the stop-loss moves to the new ticker at its price, and trading goes on', async () => {
  const b = await holding();
  b.broker.newTicker('NOVA', 'NEWT');
  await go(b, 20); // past a comparison of the account
  expect([await open(b), await placed(b)]).toEqual([['NEWT'], [{ ...OLD, status: 'cancelled' }, { ...NEW, status: 'accepted' }]]);
  expect(await told(b)).toEqual([{ kind: 'safety', title: 'NOVA has a new ticker: NEWT', body: 'Pentad places its stop-loss under the new ticker, at the same price.' }]);
  expect(await stopped(b)).toEqual([]);
  expect((JSON.parse((await readBare(db, b.account).first<{ about: string }>())!.about) as { bare: unknown }).bare).toEqual([]);
  expect((await all<{ ok: number }>("SELECT ok FROM job_runs WHERE agent = ? AND step = 'reconcile' ORDER BY rowid DESC LIMIT 1", b.account))[0]).toEqual({ ok: 1 });
  // It ends with its day, and the next one goes out under the new ticker as well.
  b.clock.now = '2026-12-30T21:00:30Z'; await go(b, 3);
  expect((await placed(b)).slice(2)).toEqual([{ ...NEW, status: 'accepted' }]);
  expect([await told(b), await stopped(b)]).toMatchObject([{ length: 1 }, []]);
});

test('RSK-033: under the new ticker the stop-loss sells, and the account still matches', async () => {
  const b = await holding({}, { ...PRICES, NOVA: [...PRICES.NOVA, { at: '2026-12-30T15:10:00Z', price: d('370') }] });
  b.broker.newTicker('NOVA', 'NEWT');
  await go(b, 30);
  expect([await b.broker.positions(), (await placed(b)).slice(1), await stopped(b)]).toEqual([[], [{ ...NEW, status: 'filled' }], []]);
  const rounds = await all<{ ok: number; note: string }>("SELECT ok, note FROM job_runs WHERE agent = ? AND step = 'reconcile' ORDER BY rowid DESC LIMIT 1", b.account);
  expect([rounds[0]!.ok, (JSON.parse(rounds[0]!.note) as { differences: string[] }).differences]).toEqual([1, []]);
});

test.each([
  ['another id', { assetId: 'another' }], ['no id', { assetId: null }], ['another number', { qty: d('19.79') }],
])('RSK-033: with %s no stop-loss is placed by a guess: the Owner gets the message', async (_, over) => {
  const b = await holding(), real = b.broker.positions.bind(b.broker);
  vi.spyOn(b.broker, 'positions').mockImplementation(async () => (await real()).map(p => ({ ...p, symbol: 'NEWT', ...over })));
  await go(b, 4);
  expect([await open(b), (await told(b)).map(t => t.body), await stopped(b)]).toEqual([['NOVA'], [STANDS], [{ state: 'on', cause: 'reconciliation' }]]);
});

test('RSK-033: the old stop-loss can\u2019t be cancelled: none is placed beside it. The gate knows the holding by its new ticker', async () => {
  const b = await holding();
  b.broker.newTicker('NOVA', 'NEWT');
  const cancel = vi.spyOn(b.broker, 'cancelOrder').mockImplementation(async () => undefined);
  await go(b, 2);
  expect(await open(b)).toEqual(['NOVA']);
  cancel.mockRestore(); await go(b, 1);
  expect(await open(b)).toEqual(['NEWT']);
  const bare = async (): Promise<unknown> => (await readGateState(b.desk, b.account)).withoutStop;
  expect(await bare()).toEqual([]);
  for (const o of await b.broker.openOrders()) await b.broker.cancelOrder(o.brokerOrderId);
  expect(await bare()).toEqual(['NEWT']); // no new buy while the holding has none
});

test('RSK-033: sold in Alpaca\u2019s own app under the new ticker: no stop-loss stays behind', async () => {
  const b = await holding();
  b.broker.newTicker('NOVA', 'NEWT');
  await go(b, 2);
  for (const o of await b.broker.openOrders()) await b.broker.cancelOrder(o.brokerOrderId);
  b.broker.outside({ kind: 'fill', symbol: 'NEWT', side: 'sell', qty: d('9.895'), price: d('412.6'), amountCents: 408_268n });
  await go(b, 3);
  expect(await open(b)).toEqual([]);
});

test('RSK-033: a list of trades that holds the buy under neither ticker says nothing of a sale', async () => {
  const b = await holding();
  shows(b, { NOVA: 'NEWT' }, { as: q => q * 2n });
  vi.spyOn(b.broker, 'activities').mockResolvedValue([]);
  await go(b, 2);
  expect([await open(b), (await told(b)).map(t => t.body)]).toEqual([['NOVA'], [STANDS]]);
});
