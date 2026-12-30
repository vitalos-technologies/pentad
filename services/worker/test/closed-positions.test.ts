// Closed positions (APP-231): from the first buy to nothing, with its fills, its length and its outcome. The sum itself: packages/core/test/periods.test.ts.
import { env as bindings } from 'cloudflare:workers';
import { beforeEach, expect, test, vi } from 'vitest';
import { ClosedPositions } from '@pentad/shared/schemas';
import { ask, makeEnv, serveKeys } from './helpers.ts';

let me = '', made = 0, n = 0;
const db = bindings.DB, live = makeEnv({ DATA_SOURCE: 'live' }), at = (day: number, clock = '15:00'): string => `2026-12-${String(day).padStart(2, '0')}T${clock}:00.000Z`;
const add = (table: string, row: Record<string, unknown>): Promise<unknown> => db.prepare(`INSERT INTO ${table} (${Object.keys(row).join(', ')}) VALUES (${Object.keys(row).map(() => '?').join(', ')})`).bind(...Object.values(row)).run();
const trade = async (when: string, side: 'buy' | 'sell', symbol: string, qty: string, cents: number, over: object = {}): Promise<void> => {
  const id = `${me}-${n++}`;
  await add('orders', { id, account_id: me, client_order_id: id, broker: 'fake', mode: 'paper', symbol, side, purpose: 'external', order_type: 'limit', time_in_force: 'day', qty, created_at: when, ...over });
  await add('fills', { id, order_id: id, broker_fill_id: id, qty, price: '1', amount_cents: cents, filled_at: when, created_at: when });
};
const outside = (kind: string, when: string, symbol: string, cents: number | null, detail: object): Promise<unknown> => add('external_events', { id: `${me}-x${n++}`, account_id: me, kind, symbol, amount_cents: cents, detail_json: JSON.stringify(detail), broker_time: when, created_at: when });
const stored = (when: string, ...held: [string, string][]): Promise<unknown> => add('equity_snapshots', { id: `${me}-s${n++}`, account_id: me, taken_at: when, session_date: null, reason: 'round', value_cents: 0, cash_cents: 0, invested_cents: 0, positions_json: JSON.stringify(held.map(([symbol, qty]) => ({ symbol, qty, price: null, value_cents: 0 }))), created_at: when });
const read = async (query = ''): Promise<ClosedPositions> => ClosedPositions.parse(await (await ask(`/api/closed-positions${query}`, { env: live })).json());

beforeEach(async () => {
  await db.prepare('DELETE FROM accounts').run(); vi.restoreAllMocks(); serveKeys();
  me = `clo${++made}`; await add('accounts', { id: me, owner_email: 'owner@example.invalid', created_at: at(1) });
});

test('two times of one name, newest first; a part sale closes nothing, and what is still held is not here', async () => {
  await trade(at(2), 'buy', 'NOVA', '6', 60_000); await trade(at(2, '15:01'), 'buy', 'NOVA', '4', 40_000); await trade(at(5), 'sell', 'NOVA', '10', 110_000);
  await trade(at(8), 'buy', 'NOVA', '1', 30_000); await trade(at(9), 'sell', 'NOVA', '1', 20_000);
  await trade(at(3), 'buy', 'KITE', '10', 10_000); await trade(at(4), 'sell', 'KITE', '5', 6_000);
  const got = await read();
  expect(got.items.map(({ id, from, at: to, fills, bought_cents: bought, sold_cents: sold, gain_cents: gain, gain_bps: part }) => [id, from, to, fills, bought, sold, gain, part])).toEqual([
    ['NOVA:2', at(8), at(9), 2, 30_000, 20_000, -10_000, -3_333], ['NOVA:1', at(2), at(5), 3, 100_000, 110_000, 10_000, 1_000],
  ]);
  expect([got.next, got.not_told]).toEqual([null, []]);
});

test('what the account was last seen to hold has the last word, but only when it was seen after the last trade', async () => {
  await trade(at(2), 'buy', 'BTC/USD', '1', 10_000_000); await trade(at(5), 'sell', 'BTC/USD', '0.992', 11_000_000);
  await stored(at(4), ['BTC/USD', '0.9975']);
  expect((await read()).items).toMatchObject([{ id: 'BTC/USD:1', gain_cents: 1_000_000 }]);
  await stored(at(6), ['BTC/USD', '0.0055']); // really there, and worth hundreds of dollars
  expect((await read()).items).toEqual([]);
  await stored(at(7));
  expect((await read()).items).toHaveLength(1);
});

test('a trade made elsewhere counts, shares that came in make the outcome unknown, and a name that went without a word is named', async () => {
  await trade(at(2), 'buy', 'NOVA', '10', 100_000); await outside('trade', at(5), 'NOVA', 90_000, { side: 'sell', change: '-10000000000', price: '90000000000' });
  await trade(at(2), 'buy', 'KITE', '10', 100_000); await outside('transfer', at(3), 'KITE', null, { change: '5000000000' }); await trade(at(4), 'sell', 'KITE', '15', 90_000);
  await trade(at(2), 'buy', 'GONE', '1', 1_000); await stored(at(9));
  const got = await read();
  expect(got.items.map(i => [i.id, i.gain_cents, i.gain_bps])).toEqual([['NOVA:1', -10_000, -1_000], ['KITE:1', null, null]]);
  expect(got.not_told).toEqual(['GONE']);
});

test('page by page, each once, also where many ended in the same moment', async () => {
  for (let k = 0; k < 45; k++) { const symbol = `N${String(k).padStart(2, '0')}`; await trade(at(2), 'buy', symbol, '1', 100); await trade(at(k < 30 ? 3 : 4), 'sell', symbol, '1', 100); }
  const first = await read(), second = await read(`?before=${encodeURIComponent(first.next!)}`), ids = [...first.items, ...second.items].map(i => i.id);
  expect([first.items.length, second.items.length, new Set(ids).size, second.next]).toEqual([40, 5, 45, null]);
});

test('the other mode and other accounts never stand here; a page that is not there is refused; only the Owner may ask', async () => {
  for (const over of [{ mode: 'live' }, { account_id: 'somebody' }]) { await trade(at(2), 'buy', 'NOVA', '1', 100, over); await trade(at(3), 'sell', 'NOVA', '1', 100, over); }
  expect(await read()).toMatchObject({ items: [], next: null, not_told: [] });
  expect((await ask('/api/closed-positions?before=NOVA:1', { env: live })).status).toBe(400);
  expect((await ask('/api/closed-positions', { env: live, jwt: null })).status).toBe(401);
});
