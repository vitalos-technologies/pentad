// Trade ledger (APP-230): every fill once, the parts of one order beside each other, fees by the day, and an export of what is shown.
import { env as bindings } from 'cloudflare:workers';
import { beforeEach, expect, test, vi } from 'vitest';
import { Trades } from '@pentad/shared/schemas';
import { ask, makeEnv, serveKeys } from './helpers.ts';

let me = '', made = 0, n = 0;
const db = bindings.DB, live = makeEnv({ DATA_SOURCE: 'live' });
const at = (day: number, clock = '15:00'): string => `2026-12-${String(day).padStart(2, '0')}T${clock}:00Z`;
const add = (table: string, row: Record<string, unknown>): Promise<unknown> => db.prepare(`INSERT INTO ${table} (${Object.keys(row).join(', ')}) VALUES (${Object.keys(row).map(() => '?').join(', ')})`).bind(...Object.values(row)).run();
// The ledger doesn't look at an order's purpose. This one needs no proposal, which the database asks of every other buy.
const order = async (symbol: string, side: 'buy' | 'sell', over: object = {}): Promise<string> => {
  const id = `${me}-o${n++}`;
  await add('orders', { id, account_id: me, client_order_id: id, broker: 'fake', mode: 'paper', symbol, side, purpose: 'external', order_type: 'limit', time_in_force: 'day', qty: '10', created_at: at(1), ...over });
  return id;
};
const fill = (id: string, when: string, qty: string, price: string, cents: number): Promise<unknown> => add('fills', { id: `${me}-f${n}`, order_id: id, broker_fill_id: `${me}-b${n++}`, qty, price, amount_cents: cents, filled_at: when, created_at: when });
const outside = (kind: string, over: { symbol?: string; cents?: number; detail?: object; time?: string }): Promise<unknown> =>
  add('external_events', { id: `${me}-x${n++}`, account_id: me, kind, symbol: over.symbol ?? null, amount_cents: over.cents ?? null, detail_json: JSON.stringify(over.detail ?? {}), broker_time: over.time ?? null, created_at: at(28) });
const list = async (query = ''): Promise<Trades> => Trades.parse(await (await ask(`/api/trades${query}`, { env: live })).json());
const csv = async (query = ''): Promise<string[]> => (await (await ask(`/api/trades/export.csv${query}`, { env: live })).text()).trimEnd().split('\r\n');

beforeEach(async () => {
  await db.prepare('DELETE FROM accounts').run(); vi.restoreAllMocks(); serveKeys();
  me = `led${++made}`; await add('accounts', { id: me, owner_email: 'owner@example.invalid', created_at: at(1) });
});

/** One order in two parts, a sale, two fees, a trade in the broker's own app, and what is no trade. */
async function some(): Promise<{ parts: string; sale: string }> {
  const parts = await order('NOVA', 'buy'), sale = await order('KITE', 'sell');
  await fill(parts, at(3, '15:01'), '4', '412.5', 165_000); await fill(parts, at(3, '15:09'), '6', '412.75', 247_650);
  await fill(sale, at(5), '100', '25.1', 251_000);
  await outside('fee', { cents: -12, detail: { change: null, day: '2026-12-05' } });
  await outside('fee', { symbol: 'BTC/USD', detail: { change: '-2500000', day: '2026-12-04' } });
  await outside('trade', { symbol: 'WHOL', cents: -3_000, time: at(6), detail: { side: 'buy', change: '3000000000', price: '10000000000' } });
  await outside('dividend', { symbol: 'WHOL', cents: 247, time: at(6) }); await outside('transfer', { cents: 50_000, time: at(6) }); await outside('order', { symbol: 'WHOL', time: at(6), detail: { side: 'buy', change: '1000000000' } });
  return { parts, sale };
}

test('every fill stands once; two parts stay two lines of one order; a fee has its day and no time', async () => {
  const { parts, sale } = await some(), { items, next } = await list();
  expect(items.map(r => [r.kind, r.name?.symbol ?? null, r.side, r.qty, r.unit, r.price, r.amount_cents, r.day_only, r.order_id, r.part])).toEqual([
    ['fill', 'WHOL', 'buy', '3', 'shares', '10', 3_000, false, null, null],
    ['fill', 'KITE', 'sell', '100', 'shares', '25.1', 251_000, false, sale, null],
    ['fee', null, null, null, null, null, 12, true, null, null],
    ['fee', 'BTC/USD', null, '0.0025', 'units', null, null, true, null, null],
    ['fill', 'NOVA', 'buy', '6', 'shares', '412.75', 247_650, false, parts, { n: 2, of: 2 }],
    ['fill', 'NOVA', 'buy', '4', 'shares', '412.5', 165_000, false, parts, { n: 1, of: 2 }],
  ]);
  expect(items[2]!.at).toBe('2026-12-05T00:00:00.000Z');
  expect(next).toBeNull();
});

test('the filter and the name are looked for over all of it, and every name is listed whatever is asked for', async () => {
  await some();
  const symbols = async (q: string): Promise<(string | null)[]> => (await list(q)).items.map(r => r.name?.symbol ?? null);
  expect(await symbols('?filter=buys')).toEqual(['WHOL', 'NOVA', 'NOVA']);
  expect(await symbols('?filter=sells')).toEqual(['KITE']);
  expect(await symbols('?filter=fees')).toEqual([null, 'BTC/USD']);
  expect(await symbols('?name=BTC%2FUSD')).toEqual(['BTC/USD']);
  expect(await symbols('?filter=buys&name=NOVA')).toEqual(['NOVA', 'NOVA']);
  expect(await symbols('?name=NOV')).toEqual([]); // a ticker, and no part of one
  expect((await list('?filter=sells&name=KITE')).names.map(n => n.symbol)).toEqual(['BTC/USD', 'KITE', 'NOVA', 'WHOL']);
});

test('the export has what the screen shows, every page of it, and no cell that a spreadsheet would run', async () => {
  const { parts } = await some();
  expect(await csv('?filter=buys')).toEqual([
    'date_utc,kind,order_id,part,symbol,side,quantity,unit,price_usd,amount_usd',
    `${at(6)},trade_outside,,,WHOL,buy,3,shares,10,30.00`, `${at(3, '15:09')},fill,${parts},2 of 2,NOVA,buy,6,shares,412.75,2476.50`, `${at(3, '15:01')},fill,${parts},1 of 2,NOVA,buy,4,shares,412.5,1650.00`,
  ]);
  expect((await csv('?filter=fees')).slice(1)).toEqual(['2026-12-05,fee,,,,out,,,,0.12', '2026-12-04,fee,,,BTC/USD,out,0.0025,units,,']);
  await outside('fee', { cents: 5, detail: { change: null, day: '2026-12-02' } });
  expect((await csv('?filter=fees')).at(-1)).toBe('2026-12-02,fee,,,,in,,,,0.05');
  expect((await list('?filter=fees')).items.at(-1)).toMatchObject({ returned: true, amount_cents: 5 });
  for (const cell of (await csv()).flatMap(l => l.split(','))) expect(cell).not.toMatch(/^[=+\-@\t]/);
});

test('page by page, each once, also where many fills are of the same moment; the export has them all', async () => {
  const id = await order('NOVA', 'buy');
  for (let k = 0; k < 95; k++) await fill(id, at(k < 60 ? 3 : 4), '1', '10', 1_000);
  const seen: string[] = [];
  let next: string | null = '';
  for (let pages = 0; next !== null; pages++) {
    expect(pages).toBeLessThan(4);
    const got: Trades = await list(next && `?before=${encodeURIComponent(next)}`);
    seen.push(...got.items.map(r => r.id)); next = got.next;
  }
  expect([seen.length, new Set(seen).size, (await csv()).length]).toEqual([95, 95, 96]);
});

test('another account\'s fills and those of the other mode never stand here', async () => {
  await fill(await order('LIVE', 'buy', { mode: 'live' }), at(3), '1', '10', 1_000);
  await fill(await order('THEIRS', 'buy', { account_id: 'somebody' }), at(3), '1', '10', 1_000);
  expect(await list()).toMatchObject({ items: [], names: [] });
});

test('what is not there is refused, and nobody but the Owner may ask', async () => {
  for (const path of ['/api/trades', '/api/trades/export.csv']) {
    const status = async (q: string, jwt?: null): Promise<number> => (await ask(`${path}${q}`, { env: live, ...(jwt === null && { jwt }) })).status;
    expect([await status('?filter=x'), await status('?name=what%20is%20typed'), await status(`?name=${'A'.repeat(21)}`), await status('?before=f:9'), await status("?before=' OR 1=1"), await status('', null)]).toEqual([400, 400, 400, 400, 400, 401]);
  }
});
