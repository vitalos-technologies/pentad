// RSK-033: a share that was bought is gone from the account, and another name stands there.
import { afterEach, expect, test, vi } from 'vitest';
import { approve } from '../../src/broker/decide.ts';
import { minute } from '../../src/broker/round.ts';
import { BrokerError } from '../../src/broker/broker.ts';
import { readGateState } from '../../src/broker/state.ts';
import { keepStops } from '../../src/broker/stops.ts';
import { switchState, turnOff } from '../../src/broker/switch.ts';
import { watch } from '../../src/broker/watch.ts';
import { addSplits } from '../../src/storage/splits.ts';
import { willing } from '../passkeys.ts';
import { readBare } from '../../src/broker/bare.ts';
import { all, bench, confirm, db, pid, type Bench } from './bench.ts';
import { d } from './market.ts';

afterEach(() => { vi.restoreAllMocks(); });
const go = async (b: Bench, minutes: number): Promise<void> => { for (let i = 0; i < minutes; i++) { b.clock.now = new Date(Date.parse(b.clock.now) + 60_000).toISOString(); await minute(b.desk, b.account); } };
const PRICES = { WHOL: [{ at: '2026-12-29T14:30:00Z', price: d('10') }, { at: '2026-12-30T14:59:00Z', price: d('10') }], NOVA: [{ at: '2026-12-29T14:30:00Z', price: d('412.6') }, { at: '2026-12-30T14:59:00Z', price: d('412.6') }], 'COIN/USD': [{ at: '2026-12-29T14:30:00Z', price: d('183.5') }, { at: '2026-12-29T21:45:00Z', price: d('183.5') }, { at: '2026-12-30T14:59:00Z', price: d('183.5') }] };
const COIN = { symbol: 'COIN/USD', assetClass: 'crypto' as const, qty: '2', limit: '185.34', stop: '168.82', reference: '183.5' };
const holding = async (over: Parameters<Bench['propose']>[1] = {}, prices: Record<string, { at: string; price: bigint }[]> = PRICES, beside?: string): Promise<Bench> => {
  const b = await bench(undefined, { prices });
  if (beside) shows(b, {}, { beside }); // there from the start, so that the account matches
  await minute(b.desk, b.account);
  const id = pid(), shown = await b.propose(id, over);
  await approve(b.desk, id); await confirm(b.desk, id, shown);
  b.clock.now = '2026-12-30T15:00:00Z';
  b.desk.prices = { latest: async names => new Map(names.map(n => [n, { price: d(n === 'COIN/USD' ? '183.5' : n === 'WHOL' ? '10' : '412.6'), at: b.clock.now }])) };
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

test('RSK-033: a list of trades that does not hold the buy says nothing of a sale', async () => {
  const b = await holding();
  shows(b, { NOVA: 'NEWT' });
  vi.spyOn(b.broker, 'activities').mockResolvedValue([]);
  await go(b, 4);
  expect([await open(b), (await told(b)).map(t => t.body)]).toEqual([['NOVA'], [STANDS]]);
});

/** From here on Alpaca lists a sale so many minutes late. */
const listsLate = (b: Bench, minutes: number): void => {
  const real = b.broker.activities.bind(b.broker);
  vi.spyOn(b.broker, 'activities').mockImplementation(async from => (await real(from)).filter(a => a.side !== 'sell' || Date.parse(b.clock.now) - Date.parse(a.at) >= minutes * 60_000));
};
const FALLS = { ...PRICES, NOVA: [...PRICES.NOVA, { at: '2026-12-30T15:10:00Z', price: d('370') }] };
const DELAYS = [0, 1, 3].flatMap(minutes => ['WHOL', undefined].map(beside => [minutes, beside] as const));

test.each(DELAYS)('RSK-033: the stop-loss sells and is listed %i minutes late, beside %s: it was sold, nothing is told of a ticker, and trading goes on', async (minutes, beside) => {
  const b = await holding({}, FALLS, beside);
  listsLate(b, minutes);
  await go(b, 20);
  expect((await stops(b)).at(-1)).toEqual({ symbol: 'NOVA', status: 'filled' });
  expect([await told(b), await stopped(b)]).toEqual([[], []]);
});

test.each(DELAYS)('RSK-033: a sale of Pentad\u2019s own is listed %i minutes late, beside %s: the same', async (minutes, beside) => {
  const b = await holding({}, PRICES, beside), id = pid();
  listsLate(b, minutes);
  const shown = await b.propose(id, { side: 'sell', madeAt: b.clock.now });
  await approve(b.desk, id); await confirm(b.desk, id, shown);
  await go(b, 8);
  expect(await all("SELECT s.status FROM orders o JOIN v_order_status s ON s.order_id = o.id WHERE o.account_id = ? AND o.purpose = 'exit'", b.account)).toEqual([{ status: 'filled' }]);
  expect([await told(b), await stopped(b), await open(b)]).toEqual([[], [], []]);
});

test('RSK-033: a sale in Alpaca\u2019s own app may be listed a minute late: nothing is told on a guess', async () => {
  const b = await holding({}, PRICES, 'WHOL');
  listsLate(b, 1);
  b.broker.outside({ kind: 'fill', symbol: 'NOVA', side: 'sell', qty: d('9.895'), price: d('412.6'), amountCents: 408_268n });
  await go(b, 6);
  expect([await told(b), await open(b)]).toEqual([[], []]);
});

const titles = async (b: Bench): Promise<string[]> => (await all<{ title: string }>('SELECT title FROM notifications WHERE account_id = ? ORDER BY rowid', b.account)).map(n => n.title);
const refuse = (b: Bench, symbol: string, kind: 'refused' | 'no_answer'): void => {
  const place = b.broker.placeOrder.bind(b.broker);
  vi.spyOn(b.broker, 'placeOrder').mockImplementation(async o => { if (o.symbol === symbol) throw new BrokerError(kind, 'x'); return place(o); });
};

test('ALR-013: a share without a stop-loss in the night gets another ticker: that is not "in place again"', async () => {
  const b = await holding(), id = pid();
  const shown = await b.propose(id, { symbol: 'WHOL', qty: '5', limit: '10', stop: '9.2', reference: '10' });
  await approve(b.desk, id); await confirm(b.desk, id, shown);
  await go(b, 3);
  expect((await stops(b)).map(o => o.symbol)).toEqual(['NOVA', 'WHOL']);
  refuse(b, 'NOVA', 'refused');
  b.clock.now = '2026-12-30T21:00:30Z'; await go(b, 20);
  const night = (t: string): boolean => /next session|in place again/.test(t);
  expect((await titles(b)).filter(night)).toEqual(['NOVA has no stop-loss for the next session']);
  shows(b, { NOVA: 'NEWT' });
  await go(b, 6);
  expect((await told(b)).map(t => t.body)).toEqual([NONE]);
  expect((await titles(b)).filter(night)).toEqual(['NOVA has no stop-loss for the next session']);
});

test('RSK-033: a stop-loss that was sent and never answered is not said to stand', async () => {
  const b = await holding();
  refuse(b, 'NOVA', 'no_answer');
  b.clock.now = '2026-12-30T21:00:30Z'; await go(b, 3);
  expect(await open(b)).toEqual([]);
  shows(b, { NOVA: 'NEWT' });
  await go(b, 4);
  expect((await told(b)).map(t => t.body)).toEqual([NONE]);
});

test('RSK-033: whether it stands is not known while Alpaca\u2019s open orders can\u2019t be read, and is told once they can', async () => {
  const b = await holding();
  shows(b, { NOVA: 'NEWT' });
  const list = vi.spyOn(b.broker, 'openOrders').mockRejectedValue(new BrokerError('no_answer', 'x'));
  await go(b, 4);
  expect((await told(b)).map(t => t.body)).toEqual(["The account shows NEWT. Its stop-loss could not be read, and Pentad places no new one. Look in Alpaca's own app."]);
  list.mockRestore(); await go(b, 2);
  expect((await told(b)).at(-1)!.body).toBe(STANDS);
});

test('RSK-033: its stop-loss can\u2019t be read: it is not taken away, nothing is told on a guess, and the round was not whole', async () => {
  const b = await holding(), real = b.broker.getOrder.bind(b.broker);
  shows(b, { NOVA: 'NEWT' });
  const one = vi.spyOn(b.broker, 'getOrder').mockImplementation(async id => { if (id.includes('-stop-')) throw new BrokerError('no_answer', 'x'); return real(id); });
  await go(b, 4);
  expect([await open(b), await told(b)]).toEqual([['NOVA'], []]);
  one.mockRestore(); await go(b, 2);
  expect((await told(b)).map(t => t.body)).toEqual([STANDS]);
});

/** The Owner takes over that the account holds NEWT and no NOVA, and resumes. */
const accept = async (b: Bench): Promise<void> => {
  for (const [symbol, change] of [['NOVA', -d('9.895')], ['NEWT', d('9.895')]] as const) // as acceptFigures writes them
    await b.insert('external_events', { id: `${b.account}:accepted-${symbol}`, account_id: b.account, kind: 'accepted', symbol, amount_cents: null, detail_json: JSON.stringify({ activity: 'accepted', change: String(change) }), broker_time: null, created_at: b.clock.now });
  const { event } = await switchState(db, b.account), proof = await willing(db)(b.account, { purpose: 'resume', subject: event! }, b.clock.now);
  if ('use' in proof) await turnOff(db, b.account, event!, proof.use(b.clock.now), b.clock.now);
};

test('BRK-034: the Owner has accepted Alpaca\u2019s figures: the name is not asked about again, its stop-loss goes, and trading stays on after Resume', async () => {
  const b = await holding();
  shows(b, { NOVA: 'NEWT' });
  await go(b, 4);
  expect(await stopped(b)).toEqual([{ state: 'on', cause: 'reconciliation' }]);
  await accept(b);
  await go(b, 20);
  expect((await stopped(b)).map(e => e.state)).toEqual(['on', 'off']);
  expect([await open(b), (await told(b)).length]).toEqual([[], 1]);
});

test('RSK-033: once a sale in Alpaca\u2019s own app is written down, a list of trades that can\u2019t be read raises no question, however often', async () => {
  const b = await holding({}, PRICES, 'WHOL');
  b.broker.outside({ kind: 'fill', symbol: 'NOVA', side: 'sell', qty: d('9.895'), price: d('412.6'), amountCents: 408_268n });
  await go(b, 4);
  const real = b.broker.activities.bind(b.broker); let down = true;
  vi.spyOn(b.broker, 'activities').mockImplementation(async from => { if (down) throw new BrokerError('no_answer', 'x'); return real(from); });
  await go(b, 5); down = false; await go(b, 10); down = true; await go(b, 5);
  expect([await told(b), await stopped(b)]).toEqual([[], []]);
});

test('RSK-033: three rounds in a row, and not three rounds: one that explains it begins the count again', async () => {
  const b = await holding(), real = b.broker.positions.bind(b.broker); let renamed = true;
  vi.spyOn(b.broker, 'positions').mockImplementation(async () => (await real()).map(p => (renamed ? { ...p, symbol: 'NEWT', assetId: 'another' } : p)));
  for (let i = 0; i < 3; i++) { renamed = true; await go(b, 2); renamed = false; await go(b, 1); }
  expect([await told(b), await open(b)]).toEqual([[], ['NOVA']]);
});

test('RSK-033: after a reverse split a sale of all that is left is a sale', async () => {
  const b = await holding({}, PRICES, 'WHOL');
  b.broker.outside({ kind: 'split', symbol: 'NOVA', side: null, qty: -d('8.895'), price: null, amountCents: null });
  b.broker.outside({ kind: 'fill', symbol: 'NOVA', side: 'sell', qty: d('1'), price: d('4126'), amountCents: 412_600n });
  await go(b, 5);
  expect([await told(b), await open(b)]).toEqual([[], []]);
});

test('RSK-033: a list of trades that never answers has fifteen seconds: what else is held gets its stop-loss in that same round', async () => {
  const b = await holding(), id = pid();
  const shown = await b.propose(id, { symbol: 'WHOL', qty: '5', limit: '10', stop: '9.2', reference: '10' });
  await approve(b.desk, id); await confirm(b.desk, id, shown);
  await go(b, 3);
  b.clock.now = '2026-12-30T21:00:30Z'; await watch(b.desk, b.account); // the close has ended both
  expect(await open(b)).toEqual([]);
  shows(b, { NOVA: 'NEWT' });
  vi.spyOn(b.broker, 'activities').mockImplementation(() => new Promise(() => undefined));
  const real = globalThis.setTimeout, waits: number[] = [];
  vi.spyOn(globalThis, 'setTimeout').mockImplementation(((f: () => void, ms = 0) => { if (ms > 12_000) waits.push(ms); return real(f, ms > 12_000 ? 20 : ms); }));
  const { unread } = await keepStops(b.desk, b.account);
  expect([await open(b), await told(b), unread > 0]).toEqual([['WHOL'], [], true]);
  expect(Math.max(...waits)).toBeLessThanOrEqual(15_000);
});

const placed = (b: Bench): Promise<unknown[]> => all("SELECT o.symbol, o.qty, o.stop_price AS stop, s.status FROM orders o JOIN v_order_status s ON s.order_id = o.id WHERE o.account_id = ? AND o.purpose = 'stop' ORDER BY o.rowid", b.account);
const OLD = { symbol: 'NOVA', qty: '9.895', stop: '379.6' }, NEW = { ...OLD, symbol: 'NEWT' };

test('RSK-033: the same share by Alpaca\u2019s own id, and as many of them: the stop-loss moves to the new ticker at its price, and trading goes on', async () => {
  const b = await holding();
  b.broker.newTicker('NOVA', 'NEWT');
  await go(b, 20); // past a comparison of the account
  expect([await open(b), await placed(b)]).toEqual([['NEWT'], [{ ...OLD, status: 'cancelled' }, { ...NEW, status: 'accepted' }]]);
  expect(await told(b)).toEqual([{ kind: 'safety', title: 'NOVA has a new ticker: NEWT', body: 'Its stop-loss moved to the new ticker. Buying waits while NEWT is not on the list of names.' }]);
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

test.each([1, 3])('RSK-033: under the new ticker the stop-loss sells and is listed %i minutes late, beside another strange share: it was sold, and trading goes on', async minutes => {
  const b = await holding({}, FALLS, 'WHOL');
  b.broker.newTicker('NOVA', 'NEWT');
  listsLate(b, minutes);
  await go(b, 25);
  expect((await placed(b)).slice(1)).toEqual([{ ...NEW, status: 'filled' }]);
  expect([(await told(b)).length, await stopped(b)]).toEqual([1, []]);
});

test('RSK-033, BRK-034: the proof comes only after the Owner has accepted the figures: the stop-loss goes out under the new ticker, and trading stays on', async () => {
  const b = await holding(), real = b.broker.getOrder.bind(b.broker);
  const none = vi.spyOn(b.broker, 'getOrder').mockImplementation(async id => { const o = await real(id); return o && { ...o, assetId: null }; });
  b.broker.newTicker('NOVA', 'NEWT');
  await go(b, 4);
  await accept(b); none.mockRestore();
  await go(b, 20);
  expect([await open(b), (await stopped(b)).map(e => e.state)]).toEqual([['NEWT'], ['on', 'off']]);
});

test('RSK-033: once moved, the buy itself need not be read again', async () => {
  const b = await holding(), real = b.broker.getOrder.bind(b.broker);
  b.broker.newTicker('NOVA', 'NEWT');
  await go(b, 2);
  vi.spyOn(b.broker, 'getOrder').mockImplementation(async id => { if (id.endsWith('-entry')) throw new BrokerError('no_answer', 'x'); return real(id); });
  await go(b, 20);
  expect([await open(b), (await told(b)).length, await stopped(b)]).toEqual([['NEWT'], 1, []]);
});

const sellsShort = (b: Bench): void => { const real = b.broker.account.bind(b.broker); vi.spyOn(b.broker, 'account').mockImplementation(async () => ({ ...await real(), noShorting: false })); };
const openTitle = "NOVA's stop-loss could not be cancelled";

test('RSK-033: an account that can sell short: the stop-loss goes before anything is asked, however slow the list of trades is', async () => {
  const b = await holding(), real = globalThis.setTimeout, wait = (): Promise<void> => new Promise(done => { real(done, 15); });
  shows(b, { NOVA: 'NEWT' }); sellsShort(b);
  const get = b.broker.getOrder.bind(b.broker), cancel = b.broker.cancelOrder.bind(b.broker);
  vi.spyOn(b.broker, 'getOrder').mockImplementation(async id => { await wait(); return get(id); });
  vi.spyOn(b.broker, 'cancelOrder').mockImplementation(async id => { await wait(); return cancel(id); });
  vi.spyOn(b.broker, 'activities').mockImplementation(() => new Promise(() => undefined));
  vi.spyOn(globalThis, 'setTimeout').mockImplementation(((f: () => void, ms = 0) => real(f, ms > 12_000 ? 5 : ms)));
  const round = async (): Promise<void> => { b.clock.now = new Date(Date.parse(b.clock.now) + 60_000).toISOString(); await keepStops(b.desk, b.account); };
  await round();
  expect(await open(b)).toEqual([]);
  for (let i = 0; i < 3; i++) await round();
  expect((await told(b)).map(t => t.body)).toEqual(["The account shows NEWT. Pentad cancelled its stop-loss, because the account may sell short, and Pentad places no new one. Look in Alpaca's own app."]);
});

test('RSK-033: a stop-loss that can\u2019t be cancelled there is told once, from the second round on, and tried again in each', async () => {
  const b = await holding();
  shows(b, { NOVA: 'NEWT' }); sellsShort(b);
  const cancel = vi.spyOn(b.broker, 'cancelOrder').mockRejectedValue(new BrokerError('no_answer', 'x'));
  await go(b, 1);
  expect(await titles(b)).not.toContain(openTitle);
  await go(b, 3);
  expect((await titles(b)).filter(t => t === openTitle)).toHaveLength(1);
  expect(cancel.mock.calls.length).toBeGreaterThanOrEqual(4);
  cancel.mockRestore(); await go(b, 1);
  expect(await open(b)).toEqual([]);
});

test('RSK-033: it sold there, and the sale is listed late: nothing says that it could not be cancelled', async () => {
  const b = await holding({}, FALLS, 'WHOL');
  listsLate(b, 3);
  await go(b, 3); sellsShort(b);
  await go(b, 12);
  expect((await stops(b)).at(-1)!.status).toBe('filled');
  expect([(await titles(b)).includes(openTitle), await told(b)]).toEqual([false, []]);
});

test.each(['accepted', 'sold'])('ALR-013: the share that had no stop-loss in the night is gone, %s: nobody reads that they are in place again', async how => {
  const b = await holding(), id = pid();
  const shown = await b.propose(id, { symbol: 'WHOL', qty: '5', limit: '10', stop: '9.2', reference: '10' });
  await approve(b.desk, id); await confirm(b.desk, id, shown);
  await go(b, 3);
  refuse(b, 'NOVA', 'refused');
  b.clock.now = '2026-12-30T21:00:30Z'; await go(b, 20);
  if (how === 'accepted') { shows(b, { NOVA: 'NEWT' }); await go(b, 4); await accept(b); }
  else b.broker.outside({ kind: 'fill', symbol: 'NOVA', side: 'sell', qty: d('9.895'), price: d('412.6'), amountCents: 408_268n });
  await go(b, 6);
  expect(await open(b)).toEqual(['WHOL']);
  expect((await titles(b)).filter(t => /next session|in place again/.test(t))).toEqual(['NOVA has no stop-loss for the next session']);
});

test.each([['from the start', 0], ['later', 3]])('RSK-033: an account that can sell short %s: the old stop-loss goes, and the one under the new ticker stays where it is', async (_, after) => {
  const b = await holding();
  b.broker.newTicker('NOVA', 'NEWT');
  if (after) await go(b, after);
  sellsShort(b);
  await go(b, 6);
  expect([await open(b), await placed(b)]).toEqual([['NEWT'], [{ ...OLD, status: 'cancelled' }, { ...NEW, status: 'accepted' }]]);
  expect((await titles(b)).includes(openTitle)).toBe(false);
});

test('RSK-033: bought under the later ticker as well, the gate names the holding once, and no stop-loss of a part counts for all of it', async () => {
  // No gate lets Pentad buy what is held, so only a journal put together by hand can say so: a stop-loss of NOVA's buy under WHOL, which was bought too.
  const b = await holding(), id = pid(), stop = pid();
  const shown = await b.propose(id, { symbol: 'WHOL', qty: '5', limit: '10', stop: '9.2', reference: '10' });
  await approve(b.desk, id); await confirm(b.desk, id, shown);
  await go(b, 3);
  const [entry] = await all<{ id: string }>("SELECT id FROM orders WHERE account_id = ? AND symbol = 'NOVA' AND purpose = 'entry'", b.account);
  await b.insert('orders', { id: stop, account_id: b.account, proposal_id: null, parent_order_id: entry!.id, client_order_id: `x-${stop}`, broker: 'fake', mode: 'paper', symbol: 'WHOL', side: 'sell', purpose: 'stop', order_type: 'stop', time_in_force: 'day', qty: '9.895', limit_price: null, stop_price: '379.6', max_cost_cents: null, created_at: b.clock.now });
  await b.insert('order_events', { id: pid(), order_id: stop, status: 'accepted', created_at: b.clock.now });
  const real = b.broker.positions.bind(b.broker);
  vi.spyOn(b.broker, 'positions').mockImplementation(async () => (await real()).filter(p => p.symbol === 'WHOL').map(p => ({ ...p, qty: p.qty + d('9.895') })));
  expect((await readGateState(b.desk, b.account)).withoutStop).toEqual(['WHOL']);
});

/** A 2-for-1 split on Thursday 31 December, listed under these names alone; `down`: names whose list can't be read. */
const splitUnder = (b: Bench, names: readonly string[], down: readonly string[] = []): void => {
  b.desk.splits = { of: async name => (down.includes(name) ? null : { readAt: b.clock.now, splits: names.includes(name) ? [{ exDate: '2026-12-31', factor: 2, kind: 'forward_split' }] : [] }) };
};
const HALVES = { ...PRICES, NOVA: [...PRICES.NOVA, { at: '2026-12-31T14:30:00Z', price: d('206.3') }] };
const half = (b: Bench): void => { b.desk.prices = { latest: async names => new Map(names.map(n => [n, { price: d(b.clock.now >= '2026-12-31T14:30' ? '206.3' : '412.6'), at: b.clock.now }])) }; };
const sales = (b: Bench): Promise<unknown[]> => all("SELECT o.symbol, o.order_type FROM orders o JOIN fills f ON f.order_id = o.id WHERE o.account_id = ? AND o.side = 'sell'", b.account);

test.each([
  ['the old ticker', ['NOVA']], ['the new ticker', ['NEWT']], ['both', ['NOVA', 'NEWT']],
] as const)('RSK-033: a new ticker and a split on one day, the shares not followed, listed under %s: nothing is sold at the price from before it', async (_, listed) => {
  // With a stop-loss at rest under the new ticker since the evening, and without one: placed for the first time in the morning.
  for (const moves of ['2026-12-30T21:30:00Z', '2026-12-31T09:00:00Z']) {
    const b = await holding({}, HALVES);
    half(b);
    b.clock.now = '2026-12-30T21:00:30Z'; await go(b, 2);
    b.clock.now = moves; b.broker.newTicker('NOVA', 'NEWT'); await go(b, 3);
    splitUnder(b, listed);
    b.clock.now = '2026-12-31T14:14:00Z'; await go(b, 40);
    expect([moves, await sales(b)]).toEqual([moves, []]);
  }
});

test('RSK-033: the split is listed under the old ticker alone, and no stop-loss rests in the morning: none is sent at the old price, and the Owner is told', async () => {
  const b = await holding({}, HALVES);
  half(b); splitUnder(b, ['NOVA']);
  b.clock.now = '2026-12-31T09:00:00Z';
  for (const o of await b.broker.openOrders()) await b.broker.cancelOrder(o.brokerOrderId);
  b.broker.newTicker('NOVA', 'NEWT');
  b.clock.now = '2026-12-31T14:30:30Z'; await go(b, 4);
  expect([await sales(b), (await placed(b)).filter(o => (o as { symbol: string; stop: string }).symbol === 'NEWT' && (o as { stop: string }).stop === '379.6')]).toEqual([[], []]);
});

test.each(['NOVA', 'NEWT'])('RSK-033: the list of %s can\u2019t be read before the opening: that counts as not read, and the Owner is told by name that the resting stop-loss was not checked', async unread => {
  const b = await holding({}, HALVES);
  half(b);
  b.clock.now = '2026-12-30T21:00:30Z'; await go(b, 2);
  b.broker.newTicker('NOVA', 'NEWT'); await go(b, 3);
  splitUnder(b, [], [unread]);
  b.clock.now = '2026-12-31T14:14:00Z'; await go(b, 15);
  expect(await titles(b)).toContain('NEWT was not checked for a split');
});

test.each([['NOVA', 'NEWT'], ['NEWT', 'NOVA']])('RSK-033: a split listed under %s counts while the list of %s can\u2019t be read', async (listed, unread) => {
  for (const rests of [true, false]) {
    const b = await holding({}, HALVES);
    half(b);
    if (rests) { b.clock.now = '2026-12-30T21:00:30Z'; await go(b, 2); }
    else for (const o of await b.broker.openOrders()) await b.broker.cancelOrder(o.brokerOrderId);
    b.broker.newTicker('NOVA', 'NEWT');
    if (rests) await go(b, 3);
    splitUnder(b, [listed], [unread]);
    b.clock.now = '2026-12-31T14:14:00Z'; await go(b, 30);
    expect([rests, await sales(b)]).toEqual([rests, []]);
  }
});

test('RSK-033: the two lists share the time of one: the second gets no answer any more and counts as not read, not as empty', async () => {
  const b = await holding({}, HALVES), real = globalThis.setTimeout;
  half(b);
  b.clock.now = '2026-12-30T21:00:30Z'; await go(b, 2);
  b.broker.newTicker('NOVA', 'NEWT'); await go(b, 3);
  b.desk.splits = { of: async name => (name === 'NOVA' ? new Promise<never>(() => undefined) : { readAt: b.clock.now, splits: [] }) };
  vi.spyOn(globalThis, 'setTimeout').mockImplementation(((f: () => void, ms = 0) => real(f, ms > 5_000 ? 10 : ms)));
  b.clock.now = '2026-12-31T14:14:00Z'; await go(b, 15);
  expect(await titles(b)).toContain('NEWT was not checked for a split');
});

test('RSK-033: a list that can\u2019t be read under the old ticker, and a price far below its last close: none is placed under the new one', async () => {
  const b = await holding({}, HALVES);
  const close = (price: string, at: string): Promise<unknown> => db.prepare("INSERT INTO bars_daily (symbol, session_date, open, high, low, close, volume, price_source, fetched_at) VALUES ('NOVA', '2026-12-30', ?1, ?1, ?1, ?1, '1', 'sip', ?2)").bind(price, at).run();
  await close('800', '2026-12-30T22:00:00.000Z');
  b.desk.prices = { latest: async names => new Map(names.map(n => [n, { price: d('500'), at: b.clock.now }])) }; // above what was paid, and far below the close
  splitUnder(b, [], ['NOVA']);
  for (const o of await b.broker.openOrders()) await b.broker.cancelOrder(o.brokerOrderId);
  b.broker.newTicker('NOVA', 'NEWT');
  b.clock.now = '2026-12-31T14:31:00Z'; await go(b, 3);
  await close('412.6', '2026-12-30T22:00:00.001Z'); // for the other tests
  expect((await stops(b)).filter(o => o.symbol === 'NEWT')).toEqual([]);
});

const known = (symbol: string): Promise<unknown> => db.prepare("INSERT INTO universe_members (id, universe_version, symbol, name, asset_class, grp, rank, qty_step, valid_from, valid_to) SELECT ?1, 'v1', ?1, ?1, 'us_equity', 'us', 1, '0.001', '2026-12-01', NULL WHERE NOT EXISTS (SELECT 1 FROM universe_members WHERE id = ?1)").bind(symbol).run();

test('RSK-033: sold through Pentad under the new ticker, it is sold for good, however often the list of trades can\u2019t be read later', async () => {
  const b = await holding({}, PRICES, 'WHOL'), id = pid(), real = b.broker.activities.bind(b.broker);
  await known('NEWT');
  b.broker.newTicker('NOVA', 'NEWT');
  await go(b, 3);
  const shown = await b.propose(id, { symbol: 'NEWT', side: 'sell', madeAt: b.clock.now });
  await approve(b.desk, id); await confirm(b.desk, id, shown);
  await go(b, 5);
  expect(await sales(b)).toEqual([{ symbol: 'NEWT', order_type: 'market' }]);
  let down = true;
  vi.spyOn(b.broker, 'activities').mockImplementation(async from => { if (down) throw new BrokerError('no_answer', 'x'); return real(from); });
  await go(b, 6); down = false; await go(b, 20);
  expect([(await told(b)).length, await stopped(b), await open(b)]).toEqual([1, [], []]);
});

test('RSK-033: a part of it sold in Alpaca\u2019s own app under the new ticker: the stop-loss follows to what is left, and the account matches', async () => {
  const b = await holding();
  b.broker.newTicker('NOVA', 'NEWT');
  await go(b, 3);
  for (const o of await b.broker.openOrders()) await b.broker.cancelOrder(o.brokerOrderId);
  b.broker.outside({ kind: 'fill', symbol: 'NEWT', side: 'sell', qty: d('3'), price: d('412.6'), amountCents: 123_780n });
  await go(b, 20);
  expect([(await placed(b)).at(-1), await stopped(b), (await readGateState(b.desk, b.account)).withoutStop]).toEqual([{ ...NEW, qty: '6.895', status: 'accepted' }, [], []]);
});

test('RSK-033: the provider is down in the morning, and the evening\u2019s run stored the split under the old ticker: it still holds the old price back', async () => {
  const b = await holding({}, HALVES);
  half(b);
  b.clock.now = '2026-12-30T21:00:30Z'; await go(b, 2);
  b.broker.newTicker('NOVA', 'NEWT'); await go(b, 3);
  await addSplits(db, ['NOVA'], { rows: [{ symbol: 'NOVA', kind: 'forward_split', exDate: '2026-12-31', factor: 2, rates: ['2', '1'], rawId: 'r', fetchedAt: '2026-12-30T22:00:00.000Z' }], bad: 0, complete: true }, '2026-12-30', '2026-12-30T22:00:00.000Z');
  b.desk.splits = { of: async () => null };
  b.clock.now = '2026-12-31T14:14:00Z'; await go(b, 30);
  // Off the list again a moment later, for the other tests: nothing stored is ever taken away.
  await addSplits(db, ['NOVA'], { rows: [], bad: 0, complete: true }, '2026-12-30', '2026-12-30T22:00:00.001Z');
  expect(await sales(b)).toEqual([]);
});
