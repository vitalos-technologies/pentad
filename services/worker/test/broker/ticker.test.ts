// RSK-033: a share that was bought is gone from the account, and another name stands there.
import { afterEach, expect, test, vi } from 'vitest';
import { approve } from '../../src/broker/decide.ts';
import { minute } from '../../src/broker/round.ts';
import { readBare } from '../../src/broker/bare.ts';
import { all, bench, confirm, db, pid, type Bench } from './bench.ts';
import { d } from './market.ts';

afterEach(() => { vi.restoreAllMocks(); });
const go = async (b: Bench, minutes: number): Promise<void> => { for (let i = 0; i < minutes; i++) { b.clock.now = new Date(Date.parse(b.clock.now) + 60_000).toISOString(); await minute(b.desk, b.account); } };
const PRICES = { NOVA: [{ at: '2026-12-29T14:30:00Z', price: d('412.6') }, { at: '2026-12-30T14:59:00Z', price: d('412.6') }], 'COIN/USD': [{ at: '2026-12-29T14:30:00Z', price: d('183.5') }, { at: '2026-12-29T21:45:00Z', price: d('183.5') }, { at: '2026-12-30T14:59:00Z', price: d('183.5') }] };
const COIN = { symbol: 'COIN/USD', assetClass: 'crypto' as const, qty: '2', limit: '185.34', stop: '168.82', reference: '183.5' };
const holding = async (over: Parameters<Bench['propose']>[1] = {}): Promise<Bench> => {
  const b = await bench(undefined, { prices: PRICES });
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
  vi.spyOn(b.broker, 'positions').mockImplementation(async () => [...(await real()).flatMap(p => (names[p.symbol] === '' ? [] : [{ ...p, symbol: names[p.symbol] ?? p.symbol, qty: as(p.qty) }])), ...more]);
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

test('RSK-033: a list of trades that does not hold the buy says nothing of a sale', async () => {
  const b = await holding();
  shows(b, { NOVA: 'NEWT' });
  vi.spyOn(b.broker, 'activities').mockResolvedValue([]);
  await go(b, 2);
  expect([await open(b), (await told(b)).map(t => t.body)]).toEqual([['NOVA'], [STANDS]]);
});
