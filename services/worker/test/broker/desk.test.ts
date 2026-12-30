// BRK-002, ADR-006, ADR-018: no setting connects a broker, and what a desk is made of.
import { env } from 'cloudflare:workers';
import { expect, test, vi } from 'vitest';
import { deskFor, deskOf } from '../../src/broker/desk.ts';
import { ProviderClient } from '../../src/providers/client.ts';
import { makeEnv } from '../helpers.ts';
import { at, d } from './market.ts';

test('no desk with any setting, the right ones and both keys included: the lock is in the code', () => {
  for (const BROKER of ['fake', 'alpaca'] as const) for (const DATA_SOURCE of ['demo', 'recorded', 'live'] as const) for (const TRADING_MODE of ['paper', 'live'] as const) for (const APP_ENV of ['local', 'preview', 'production'] as const) {
    expect(deskFor(makeEnv({ BROKER, DATA_SOURCE, TRADING_MODE, APP_ENV, ALPACA_KEY_ID: 'k', ALPACA_SECRET_KEY: 's', LIVE_UNLOCK: 'x' }))).toBeNull();
  }
});

test('the prices, the splits and the look at a company\'s filings of one round share a client and its time; the next round gets a new one', async () => {
  let now = Date.parse('2026-12-29T15:00:00Z');
  const asked: string[] = [], live = { ...makeEnv({ DATA_SOURCE: 'live' }), DB: env.DB };
  const transport = async (request: Request): Promise<Response> => {
    asked.push(new URL(request.url).pathname);
    if (request.url.includes('submissions')) return Response.json({ filings: { recent: { accessionNumber: ['0000000077-26-000009'], filingDate: ['2026-12-29'], reportDate: ['2026-12-29'], acceptanceDateTime: ['2026-12-29T14:50:00.000Z'], form: ['8-K'], primaryDocument: ['a.htm'], items: ['4.02,9.01'], primaryDocDescription: ['8-K'] } } });
    return Response.json(request.url.includes('corporate') ? { corporate_actions: { forward_splits: [] }, next_page_token: null } : { NOVA: { latestTrade: { p: 412.6, t: '2026-12-29T14:59:30Z' } } });
  };
  const newClient = vi.fn(() => new ProviderClient(live, { transport, clock: { now: () => now, sleep: async ms => { now += ms; } }, patienceMs: 20_000 }));
  const desk = deskOf({ DB: env.DB, TRADING_MODE: 'paper' }, at('2026-12-29T15:00:00Z').broker, newClient, () => now);
  expect((await desk.prices.latest(['NOVA'])).get('NOVA')).toEqual({ price: d('412.6'), at: '2026-12-29T14:59:30.000Z' });
  expect(await desk.splits.of('NOVA')).toMatchObject({ splits: [] });
  // What the company told the SEC ten minutes ago, after the evening's own reading.
  await env.DB.prepare("INSERT INTO sec_filings (id, symbol, cik, accession, form, filed_at, url, items, fetched_at) VALUES ('old', 'NOVA', '0000000077', '0000000077-26-000001', '8-K', '2026-11-02T21:00:00.000Z', 'https://www.sec.gov/x', '2.02', '2026-12-28T21:17:00.000Z')").run();
  expect(await desk.filings.of('NOVA')).toMatchObject({ files: '8-K', readAt: '2026-12-29T15:00:00.100Z', filings: [{ items: ['4.02', '9.01'] }, { items: ['2.02'] }] });
  expect([newClient.mock.calls.length, asked.length]).toEqual([1, 3]);
  now = Date.parse('2026-12-29T15:01:00Z');
  await desk.prices.latest(['NOVA']);
  expect(newClient).toHaveBeenCalledTimes(2);
  expect([desk.now(), desk.brokerName, desk.tradingMode, desk.rules.limits.maxNewTradesPerDay]).toEqual(['2026-12-29T15:01:00.000Z', 'alpaca', 'paper', 3]);
});
