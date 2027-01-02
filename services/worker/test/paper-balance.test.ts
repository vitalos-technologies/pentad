// APP-308: the look at the balance of the paper account. It reads two figures, keeps nothing, and nothing of Pentad's own may rest on it. Figures are invented.
import { env as bindings } from 'cloudflare:workers';
import { Hono } from 'hono';
import { beforeEach, expect, test, vi } from 'vitest';
import { PaperBalance } from '@pentad/shared/schemas';
import type { Env } from '../src/env.ts';
import type { Transport } from '../src/providers/client.ts';
import { SAMPLES } from '../src/providers/fake.ts';
import { paperBalance } from '../src/routes/paper-balance.ts';
import { hadBroker, runIdOf } from '../src/run/end.ts';
import { ask, makeEnv, serveKeys } from './helpers.ts';

const DB = bindings.DB, ACCOUNT = SAMPLES['alpaca.account'] as Record<string, string>, NOON = Date.parse('2027-01-05T12:00:00Z');
const live = (over: Partial<Env> = {}): Env => makeEnv({ DATA_SOURCE: 'live', BROKER: 'fake', ...over });
beforeEach(async () => { serveKeys(); vi.useFakeTimers({ now: NOON, toFake: ['Date'] }); await DB.prepare('DELETE FROM raw_fetches').run(); });

/** One look after another at the same Worker. */
function looking(answer: () => Response | Promise<Response> = () => Response.json(ACCOUNT)): { asked: Request[]; look: (env?: Env) => Promise<PaperBalance & { text: string }> } {
  const asked: Request[] = [], transport: Transport = async r => { asked.push(r); return answer(); }, app = new Hono<{ Bindings: Env }>();
  app.get('/look', paperBalance({ transport }));
  return { asked, look: async (env = live()) => { const text = await (await app.request('/look', {}, env)).text(); return { ...PaperBalance.parse(JSON.parse(text)), text }; } };
}
const counts = async (): Promise<unknown[]> => Promise.all(['equity_snapshots', 'orders', 'fills'].map(t => DB.prepare(`SELECT COUNT(*) AS n FROM ${t}`).first('n')));

test('APP-308: it says what the account holds, to the cent and with its time, by one GET; the account\u2019s number, its id and everything else stay out', async () => {
  const { asked, look } = looking(), before = await counts(), seen = await look();
  expect([seen.state, seen.account]).toEqual(['read', { equity_cents: 10_242_001, cash_cents: 8_444_220, read_at: '2027-01-05T12:00:00.000Z' }]);
  expect(asked.map(r => [r.method, r.url, r.redirect])).toEqual([['GET', 'https://paper-api.alpaca.markets/v2/account', 'manual']]);
  for (const not of ['PA0EXAMPLE', ACCOUNT.id, 'buying', 'ACTIVE']) expect(seen.text).not.toContain(not);
  // Nothing of it is kept but that a call was made, and the evening still finds an account that never had a broker.
  expect(await counts()).toEqual(before);
  expect(await DB.prepare("SELECT status, r2_key FROM raw_fetches WHERE endpoint = 'alpaca.account'").all().then(r => r.results)).toEqual([{ status: 200, r2_key: null }]);
  expect(await hadBroker(DB, 'pentad', runIdOf('pentad', ''))).toBe(false);
});
test('APP-308: a few looks in a row ask once, and after five minutes again; an old figure never stands in for an answer that did not come', async () => {
  let up = true;
  const { asked, look } = looking(() => (up ? Response.json(ACCOUNT) : new Response('', { status: 403 })));
  await look(); vi.setSystemTime(NOON + 4 * 60_000);
  expect([(await look()).account?.read_at, asked.length]).toEqual(['2027-01-05T12:00:00.000Z', 1]);
  up = false; vi.setSystemTime(NOON + 6 * 60_000);
  const gone = await look();
  expect([gone.state, gone.account, asked.length]).toEqual(['no_answer', null, 2]);
});
test.each([
  ['another kind of account', { ...ACCOUNT, account_number: '123456789' }], ['another currency', { ...ACCOUNT, currency: 'EUR' }], ['an amount that is a number', { ...ACCOUNT, equity: 102420 }],
  ['no amount', { ...ACCOUNT, cash: null }], ['an amount in another form', { ...ACCOUNT, equity: '102,420.00' }], ['an amount of no digits', { ...ACCOUNT, cash: 'n/a' }], ['a list', []],
])('APP-308: %s is no answer, and the reason names nothing of it', async (_, body) => {
  const seen = await looking(() => Response.json(body)).look();
  expect([seen.state, seen.account]).toEqual(['no_answer', null]);
  expect(seen.text).not.toMatch(/123456789|102.?420/);
});
test('APP-308: an answer without an end is given up', async () => { expect((await looking(() => new Response('x'.repeat(50_000))).look()).state).toBe('no_answer'); });
test('APP-308: nothing is asked on the sample, in live mode, with the broker connected, or once Pentad has a value of its own', async () => {
  const { asked, look } = looking();
  for (const over of [{ DATA_SOURCE: 'demo' }, { TRADING_MODE: 'live' }, { BROKER: 'alpaca' }] as const) expect([over, (await look(live(over))).state]).toEqual([over, 'off']);
  const batch = { prepare: (sql: string) => (sql.includes('equity_snapshots') ? { first: async () => ({ 1: 1 }) } : DB.prepare(sql)) } as unknown as D1Database;
  expect((await look(live({ DB: batch }))).state).toBe('off');
  expect(asked.length).toBe(0);
});
test('APP-308: the evening has Alpaca to itself, and the look has its own small share of the day', async () => {
  const { asked, look } = looking();
  vi.setSystemTime(Date.parse('2027-01-05T21:20:00Z'));
  expect([(await look()).state, asked.length]).toEqual(['later', 0]);
  vi.setSystemTime(NOON);
  await DB.prepare("WITH RECURSIVE n(k) AS (SELECT 1 UNION ALL SELECT k + 1 FROM n WHERE k < 200) INSERT INTO raw_fetches (id, provider, endpoint, params_hash, status, bytes, fetched_at) SELECT 'l' || k, 'alpaca', 'alpaca.account', 'h', 200, 1, '2027-01-05T09:00:00.000Z' FROM n").run();
  expect([(await look()).state, asked.length]).toEqual(['later', 0]);
});
test('APP-308: as it is released it looks', async () => {
  const other = globalThis.fetch, asked = vi.fn(async () => Response.json(ACCOUNT));
  vi.stubGlobal('fetch', (r: Request, init?: RequestInit) => (new Request(r).url.startsWith('https://paper-api.alpaca.markets/') ? asked() : other(r, init)));
  try { expect([await (await ask('/api/paper-balance', { env: live() })).json(), asked.mock.calls.length]).toMatchObject([{ state: 'read', account: { equity_cents: 10_242_001 } }, 1]); } finally { vi.stubGlobal('fetch', other); }
});
