import { env as bindings } from 'cloudflare:workers';
import { beforeEach, expect, test, vi } from 'vitest';
import { AssetIntelligence, ErrorBody, IntelAlerts, IntelFeed, IntelFindings, IntelReport, IntelSectors, Intelligence, type FeedItem, type Reading } from '@pentad/shared/schemas';
import demo from '@pentad/shared/fixtures/demo.json';
import type { Env } from '../src/env.ts';
import { ask, makeEnv, serveKeys } from './helpers.ts';

beforeEach(async () => { vi.restoreAllMocks(); serveKeys(); await bindings.DB.prepare('DELETE FROM idempotency_keys').run(); });
const get = async (path: string): Promise<unknown> => (await ask(`/api/intelligence${path}`)).json();
let n = 0;
const put = (body: unknown, DATA_SOURCE: Env['DATA_SOURCE'] = 'demo'): Promise<Response> =>
  ask('/api/intelligence/alerts', { method: 'PUT', body: JSON.stringify(body), headers: { origin: 'https://pentad-preview.example.workers.dev', 'Idempotency-Key': `intel-${n++}-xxxxxxxxxxxx` }, env: makeEnv({ DATA_SOURCE }) });

test('the feed comes a page at a time, newest first, each row once, and ends', async () => {
  const first = Intelligence.parse(await get('')), all: FeedItem[] = [...first.feed];
  for (let next = first.next; next !== null;) { const page = IntelFeed.parse(await get(`/feed?before=${encodeURIComponent(next)}`)); expect(page.items.length).toBeGreaterThan(0); all.push(...page.items); next = page.next; }
  expect(all.length).toBeGreaterThan(first.feed.length);
  expect(new Set(all.map(i => i.id)).size).toBe(all.length);
  expect(all.map(i => i.at)).toEqual(all.map(i => i.at).sort().reverse());
  expect((await ask('/api/intelligence/feed?before=yesterday')).status).toBe(400);
});

test('INT-031: every name of the sample has an answer, and a reading without a value says why and is no zero', async () => {
  const seen: Reading[] = [];
  for (const symbol of Object.keys(demo.assets)) {
    const a = AssetIntelligence.parse(await get(`/assets/${symbol}`));
    expect(a.symbol).toBe(symbol);
    seen.push(...a.readings);
    // The last day of the chart is what the reading above it says.
    const overall = a.readings.find(r => r.reading === 'overall')!;
    if (overall.value !== null) expect([symbol, a.history.at(-1)!.overall]).toEqual([symbol, overall.value]);
    for (const e of a.earlier) expect(IntelReport.parse(await get(`/reports/${e.id}`))).toMatchObject({ id: e.id, name: { symbol }, report: { at: e.at } });
  }
  const none = seen.filter(r => r.value === null);
  expect(none.length).toBeGreaterThan(0);
  for (const r of none) expect(r).toMatchObject({ why: expect.stringMatching(/\w/) as string, direction: null, freshness: 'unavailable' });
});

test('one name says the same on every screen', async () => {
  const front = Intelligence.parse(await get('')), found = IntelFindings.parse(await get('/findings')), sectors = IntelSectors.parse(await get('/sectors'));
  for (const m of [...front.moved, ...sectors.sectors.flatMap(s => s.names)]) {
    const own = AssetIntelligence.parse(await get(`/assets/${m.symbol}`)).readings.find(r => r.reading === 'overall')!;
    expect([m.symbol, m.overall, m.direction]).toEqual([m.symbol, own.value, own.direction]);
  }
  expect(front.risks).toEqual(found.risks);
  expect(found.exposure!.map(h => [h.symbol, h.weight_bps])).toEqual(demo.portfolio.holdings.map(h => [h.symbol, Math.round(h.weight_pct * 100)]));
  expect(front.sectors.map(s => [s.sector, s.value])).toEqual(sectors.sectors.map(s => [s.sector, s.value]));
});

test('a name or a report that is not there is 404', async () => {
  for (const [path, code] of [['/assets/ZZZ', 'not_in_universe'], ['/assets/constructor', 'not_in_universe'], ['/assets/BTC%2FUSD', 'not_in_universe'], ['/reports/none', 'not_found']] as const) {
    const res = await ask(`/api/intelligence${path}`);
    expect([path, res.status, ErrorBody.parse(await res.json()).error.code]).toEqual([path, 404, code]);
  }
});

test('INT-061: the alert settings take one change at a time, and refuse what makes no sense', async () => {
  const change = { kind: 'news', on: true, level: 'low', names: 'all' }, saved = IntelAlerts.parse(await (await put(change)).json());
  expect(saved.kinds.find(k => k.kind === 'news')).toEqual(change);
  expect(IntelAlerts.parse(await (await put({ quiet: null })).json()).quiet).toBeNull();
  for (const bad of [null, {}, { ...change, level: 'all' }, { ...change, quiet: null }, { quiet: { begins: '25:00', ends: '07:00' } }]) expect((await put(bad)).status, JSON.stringify(bad)).toBe(400);
});

test('on real data nothing of the sample is shown and nothing is said to be saved', async () => {
  for (const source of ['live', 'recorded'] as const) {
    const res = await put({ quiet: null }, source);
    expect([res.status, ErrorBody.parse(await res.json()).error.message]).toEqual([503, 'There is no real data yet. Nothing was changed.']);
  }
});
