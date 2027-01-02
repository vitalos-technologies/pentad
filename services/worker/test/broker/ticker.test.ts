// RSK-033: a share that was bought is gone from the account, and another name stands there.
import { afterEach, expect, test, vi } from 'vitest';
import { approve } from '../../src/broker/decide.ts';
import { minute } from '../../src/broker/round.ts';
import { BrokerError } from '../../src/broker/broker.ts';
import { keepStops } from '../../src/broker/stops.ts';
import { switchState, turnOff } from '../../src/broker/switch.ts';
import { watch } from '../../src/broker/watch.ts';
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
  vi.spyOn(b.broker, 'positions').mockImplementation(async () => (await real()).map(p => (renamed ? { ...p, symbol: 'NEWT' } : p)));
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
