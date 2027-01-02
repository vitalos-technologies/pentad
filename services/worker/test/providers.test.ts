// DAT-001, DAT-002, DAT-004, DAT-006: the one way out to the data providers. No test here reaches a real one.
import { env as bindings } from 'cloudflare:workers';
import { beforeEach, expect, test, vi } from 'vitest';
import providers from '../../../config/providers.json';
import { ENGINE_ONLY, allowances } from '../src/providers/allowances.ts';
import { Budget, type Clock } from '../src/providers/budget.ts';
import { BadRow } from '../src/providers/check.ts';
import { ProviderClient, SWITCHED_OFF, hashOf, read, type ClientOptions, type Transport } from '../src/providers/client.ts';
import { ENDPOINTS, addressOf, providerOf, type Endpoint } from '../src/providers/endpoints.ts';
import { fakeProviders } from '../src/providers/fake.ts';
import { fetchPicture } from '../src/providers/picture.ts';
import { send } from '../src/providers/push.ts';
import { ulid } from '../src/storage/ids.ts';
import { usageOf } from '../src/storage/raw.ts';
import type { Env } from '../src/env.ts';
import { makeEnv } from './helpers.ts';

const START = Date.parse('2026-12-29T21:15:00.000Z');
const fakeClock = (start = START): Clock & { slept: number[] } => {
  let now = start;
  const slept: number[] = [];
  return { slept, now: () => now, sleep: async ms => { slept.push(ms); now += ms; } };
};
const client = (transport: Transport, options: ClientOptions & { env?: Env } = {}): ProviderClient =>
  new ProviderClient(options.env ?? makeEnv(), { transport, clock: fakeClock(), random: () => 0, off: new Set(), ...options });
const rows = async (): Promise<Record<string, unknown>[]> => (await bindings.DB.prepare('SELECT * FROM raw_fetches ORDER BY fetched_at, id').all()).results;
const unzipped = async (key: string): Promise<string> =>
  new Response((await bindings.RAW.get(key))!.body.pipeThrough(new DecompressionStream('gzip'))).text();

beforeEach(async () => { await bindings.DB.prepare('DELETE FROM raw_fetches').run(); });

/** Read as they go by and not stored as they came: the files of GDELT and what official bodies publish. */
const STREAMED = /^(?:gdelt\.gkg|sec\.press|sec\.litigation|notices\..+)$/;
test('every endpoint has a sample, and each answer is stored as it came with a row that points to it', async () => {
  const c = client(fakeProviders());
  const extra: Partial<Record<Endpoint, Record<string, string>>> = {
    'sec.submissions': { cik: '0000000001' }, 'sec.concept': { cik: '0000000001', taxonomy: 'us-gaap', tag: 'Revenues' }, 'sec.recent': { cik: '0000000001' }, 'sec.index_days': { year: '2026', quarter: 'QTR4' },
    'sec.index': { year: '2026', quarter: 'QTR4', day: '20261230' }, 'sec.filing': { cik: '1', accession: '0000000001-26-000020' }, 'treasury.yields': { year: '2026' }, 'bls.series': { series: 'LNS14000000' },
  };
  const asText: readonly Endpoint[] = ['sec.index', 'sec.filing', 'treasury.yields', 'fed.releases', 'bea.releases'];
  for (const endpoint of (Object.keys(ENDPOINTS) as Endpoint[]).filter(e => !STREAMED.test(e))) {
    const got = asText.includes(endpoint) ? await c.text(endpoint, extra[endpoint]) : await c.get(endpoint, extra[endpoint]);
    if (!got.ok) throw new Error(`${endpoint} was dropped`);
    const row = await bindings.DB.prepare('SELECT * FROM raw_fetches WHERE id = ?').bind(got.rawId).first<Record<string, string>>();
    expect(row).toMatchObject({ provider: providerOf(endpoint), endpoint, status: 200, fetched_at: got.fetchedAt });
    expect(row!.r2_key).toBe(`raw/${providerOf(endpoint)}/2026/12/29/${got.rawId}.${'text' in got ? 'txt' : 'json'}.gz`);
    const body = await unzipped(row!.r2_key!);
    expect('text' in got ? body : JSON.parse(body)).toEqual('text' in got ? got.text : got.json);
    expect(row!.bytes).toBe(new TextEncoder().encode(body).length);
  }
  expect(c.drops).toEqual([]);
});

test('an answer read as it goes by is counted and not stored, however large; it is asked for again when it breaks off, and not when it is another file (ARC-006)', async () => {
  const ask = (transport: Transport, reader: (body: ReadableStream<Uint8Array>) => Promise<number>) => { const c = client(transport); return c.stream('gdelt.gkg', { stamp: '20261231121500' }, reader).then(got => ({ got, drops: c.drops })); };
  const size = async (body: ReadableStream<Uint8Array>): Promise<number> => { let n = 0; for await (const piece of body) n += piece.length; return n; };
  const before = (await bindings.RAW.list()).objects.length, piece = new Uint8Array(1024 * 1024);
  const long = (pieces: number, breaks = false): Response => { let k = 0; return new Response(new ReadableStream({ pull(p) { if (k++ < pieces) p.enqueue(piece); else if (breaks) p.error(new Error('reset')); else p.close(); } })); };
  expect((await ask(async () => long(20), size)).got).toMatchObject({ ok: true, value: 20 * piece.length });
  // It may stop early: what came by then is what is counted.
  expect((await ask(async () => long(20), async body => { const r = body.getReader(); await r.read(); await r.cancel(); return 1; })).got).toMatchObject({ ok: true, value: 1 });
  let tries = 0;
  expect((await ask(async () => long(2, ++tries === 1), size)).got).toMatchObject({ ok: true, value: 2 * piece.length });
  expect((await ask(async () => long(1), async () => { throw new BadRow('another file'); })).drops).toMatchObject([{ reason: 'unreadable', status: 200, tries: 1 }]);
  await expect(ask(async () => long(1), async () => { throw new Error('ours'); })).rejects.toThrow('ours');
  const all = await rows();
  expect(all.map(r => r.status)).toEqual([200, 200, 0, 200, 200, 200]);
  expect(all.every(r => r.r2_key === null)).toBe(true);
  expect([all[0]!.bytes, all[2]!.bytes]).toEqual([20 * piece.length, 0]);
  expect(Number(all[1]!.bytes)).toBeLessThan(5 * piece.length);
  expect((await bindings.RAW.list()).objects.length).toBe(before);
});

test('what only the engine, the newsroom or the news page asks stands in its own settings, is given no key, and has an allowance', async () => {
  const daily = new Set(Object.keys(providers)), all = new Set([...Object.keys(ENDPOINTS), 'feeds.outlet'].map(e => providerOf(e as Endpoint)));
  expect([...ENGINE_ONLY].sort()).toEqual(['alternative', 'bea', 'bls', 'fed', 'feeds', 'gdelt', 'notices', 'treasury']);
  for (const p of all) { expect(ENGINE_ONLY.has(p), p).toBe(!daily.has(p)); expect(allowances[p].per_day, p).toBeGreaterThan(0); }
  const seen: Request[] = [], c = client(async r => { seen.push(r); return fakeProviders()(r); });
  await c.get('alternative.fear_greed'); await c.text('fed.releases');
  expect(seen.map(r => Object.fromEntries(r.headers))).toEqual([{ accept: 'application/json', 'user-agent': 'Pentad' }, { accept: '*/*', 'user-agent': 'Pentad' }]);
});

test('the fake refuses an address that is not in the list', async () => {
  await expect(fakeProviders()(new Request('https://data.alpaca.markets/v2/orders'))).rejects.toThrow('not an address');
});

test('only the client in providers/ calls out: nothing else in the Worker knows how, or names an endpoint', () => {
  const files = import.meta.glob<string>('../src/**/*.ts', { query: '?raw', import: 'default', eager: true });
  const outside = Object.entries(files).filter(([name]) => !name.startsWith('../src/providers/'));
  // The app's own files, the Worker's entry, and the model, which has a client of its own (docs/31).
  const code = (text: string): string => text.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '').replace(/\bASSETS\.fetch\(|\bapp\.fetch\b/g, '');
  // The broker's account is read through its own adapter, never through the client for data, which may ask again or drop a call (docs/45). Its host is a constant.
  // Live prices are no question with an answer but a line that stays open: live/dial.ts knows two addresses, both of prices alone, and counts each opening like a call (ADR-046).
  expect(outside.filter(([, text]) => /(?<![\w.])fetch\(|globalThis\.fetch/.test(code(text))).map(([name]) => name)).toEqual(['../src/broker/alpaca.ts', '../src/live/dial.ts']);
  expect(outside.filter(([, text]) => new RegExp(`\\.get\\(\\s*['"\`](${[...new Set((Object.keys(ENDPOINTS) as Endpoint[]).map(providerOf))].join('|')})\\.`).test(code(text))).map(([name]) => name)).toEqual([]);
  expect(outside.length).toBeGreaterThan(50);
  // The word itself, however it is used: in all of the Worker, only these files have a way out.
  const named = Object.entries(files).filter(([, text]) => /(?<![\w.])fetch\b(?!:)/.test(code(text).replace(/'(?:[^'\\\n]|\\.)*'|`[^`]*`|typeof fetch/g, ''))).map(([name]) => name.replace('../src/', ''));
  expect(named.sort()).toEqual(['broker/alpaca.ts', 'live/dial.ts', 'providers/client.ts', 'providers/picture.ts', 'providers/push.ts']);
});

test('nothing but reading leaves for a data provider: Alpaca\'s key for prices could place paper orders too', async () => {
  const out = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({}));
  try {
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) for (const path of ['/v2/orders', '/v2/positions', '/v2/account/configurations']) {
      await expect(read(new Request(`https://paper-api.alpaca.markets${path}`, { method })), method).rejects.toThrow('only ever read');
    }
    expect(out).not.toHaveBeenCalled();
    // The client that is made without a way out of its own goes through the same door, at every address in the list.
    const c = new ProviderClient(makeEnv({ DATA_SOURCE: 'live', BROKER: 'fake', ALPACA_KEY_ID: 'k', ALPACA_SECRET_KEY: 's' }), { clock: fakeClock() });
    const alpaca = (Object.keys(ENDPOINTS) as Endpoint[]).filter(e => providerOf(e) === 'alpaca');
    for (const endpoint of alpaca) await c.get(endpoint);
    const sent = out.mock.calls.map(([r]) => r as Request);
    expect(sent.map(r => [r.method, r.body])).toEqual(alpaca.map(() => ['GET', null]));
  } finally { out.mockRestore(); }
  // One door for data. The other ways out have no provider's key: messages to a phone go to the browsers' push services only, and a
  // story's picture is read from its own short list of hosts (pictures.test.ts).
  const files = import.meta.glob<string>('../src/providers/*.ts', { query: '?raw', import: 'default', eager: true });
  const calls = Object.entries(files).flatMap(([name, text]) => [...text.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '').matchAll(/(?<![\w.])fetch\(|globalThis\.fetch/g)].map(() => name));
  expect(calls.sort()).toEqual(['../src/providers/client.ts', '../src/providers/picture.ts', '../src/providers/push.ts']);
  const push = vi.fn<typeof fetch>();
  for (const host of ['paper-api.alpaca.markets', 'api.alpaca.markets', 'data.alpaca.markets']) {
    expect(await send({ endpoint: `https://${host}/v2/orders`, p256dh: '', auth: '' }, { text: '', topic: 't', ttl: 1 }, { publicKey: '', privateKey: '', subject: '' }, START, push)).toEqual({ failed: 'not a push service' });
    expect(await fetchPicture(`https://${host}/v2/orders`, push)).toBeNull();
  }
  expect(push).not.toHaveBeenCalled();
});

test('an address takes its parts from the parameters, and nothing that could change where it goes', () => {
  expect(addressOf('sec.concept', { cik: '0000000001', taxonomy: 'us-gaap', tag: 'Revenues' }).href).toBe('https://data.sec.gov/api/xbrl/companyconcept/CIK0000000001/us-gaap/Revenues.json');
  expect(addressOf('alpaca.news', { symbols: 'BRK.B,BTC/USD' }).searchParams.get('symbols')).toBe('BRK.B,BTC/USD');
  for (const cik of ['', '../x', 'a/b', '1?x=1', '1#']) expect(() => addressOf('sec.submissions', { cik })).toThrow(RangeError);
});

test('the parameter hash ignores order and sees every value', async () => {
  expect(await hashOf({ a: '1', b: '2' })).toBe(await hashOf({ b: '2', a: '1' }));
  expect(await hashOf({ a: '1', b: '2' })).not.toBe(await hashOf({ a: '2', b: '1' }));
});

// ---- keys (DAT-006) ----
const KEY_NAMES = { alpaca: ['ALPACA_KEY_ID', 'ALPACA_SECRET_KEY'], finnhub: ['FINNHUB_API_KEY'], sec: ['SEC_CONTACT_EMAIL'], fred: ['FRED_API_KEY'], coingecko: ['COINGECKO_API_KEY'] } as const;
const ONE_EACH = { alpaca: 'alpaca.news', finnhub: 'finnhub.profile', sec: 'sec.tickers', fred: 'fred.release_dates', coingecko: 'coingecko.markets' } as const satisfies Record<string, Endpoint>;

test('each provider gets its own key and no other, and no key is stored or logged', async () => {
  const logs = (['log', 'warn', 'error'] as const).map(m => vi.spyOn(console, m));
  const seen: Request[] = [];
  const c = client(async r => { seen.push(r); return fakeProviders()(r); });
  const results = [];
  for (const endpoint of Object.values(ONE_EACH)) results.push(await c.get(endpoint));
  Object.keys(ONE_EACH).forEach((provider, k) => {
    const sent = seen[k]!.url + JSON.stringify([...seen[k]!.headers]);
    for (const [owner, names] of Object.entries(KEY_NAMES)) for (const name of names) expect(sent.includes(`sentinel-${name}`), `${provider} ${name}`).toBe(owner === provider);
  });
  const kept = JSON.stringify([await rows(), (await bindings.RAW.list()).objects.map(o => o.key), results, c.drops]);
  expect(kept).not.toContain('sentinel-');
  for (const log of logs) expect(log).not.toHaveBeenCalled();
});

test('the BLS is asked with its key at the address for those who have one, without it at the open one, and the key is kept nowhere', async () => {
  const seen: string[] = [], transport: Transport = async r => { seen.push(r.url); return fakeProviders()(r); };
  await client(transport, { env: makeEnv({ BLS_API_KEY: 'sentinel-BLS_API_KEY' }) }).get('bls.series', { series: 'LNS14000000' });
  await client(transport).get('bls.series', { series: 'CUUR0000SA0' });
  expect(seen).toEqual(['https://api.bls.gov/publicAPI/v2/timeseries/data/LNS14000000?registrationkey=sentinel-BLS_API_KEY', 'https://api.bls.gov/publicAPI/v1/timeseries/data/CUUR0000SA0']);
  expect(JSON.stringify([await rows(), (await bindings.RAW.list()).objects.map(o => o.key)])).not.toContain('sentinel-');
});

test('a BLS answer that repeats the key is stored without it, however it is cut into pieces; any other answer is stored as it came', async () => {
  const key = 'sentinel-BLS_API_KEY', said = (k: string): string => JSON.stringify({ status: 'REQUEST_NOT_PROCESSED', message: [`The key:${k} provided by the User is invalid. £`, k], Results: {} });
  const pieces = (size: number): Transport => async () => { const all = new TextEncoder().encode(said(key)); return new Response(new ReadableStream({ start(c) { for (let k = 0; k < all.length; k += size) c.enqueue(all.slice(k, k + size)); c.close(); } })); };
  const kept = async (got: { ok: boolean; rawId?: string }): Promise<string> => { const row = (await rows()).find(r => r.id === got.rawId)!; return new Response((await bindings.RAW.get(row.r2_key as string))!.body.pipeThrough(new DecompressionStream('gzip'))).text(); };
  for (const size of [1, 7, 64, 10_000]) {
    const got = await client(pieces(size), { env: makeEnv({ BLS_API_KEY: key }) }).get('bls.series', { series: 'LNS14000000' });
    expect([got.ok && got.json, await kept(got)]).toEqual([JSON.parse(said('')), said('')]);
  }
  // Only this provider's answer, and only when there is a key.
  const open = await client(pieces(7)).get('bls.series', { series: 'LNS14000000' });
  expect(await kept(open)).toBe(said(key));
});

test('a provider switched off by choice is never called, key or no key, and the drop says why (ADR-019)', async () => {
  expect([...SWITCHED_OFF]).toEqual(['finnhub', 'coingecko']);
  for (const provider of SWITCHED_OFF) {
    const transport = vi.fn<Transport>();
    expect(await client(transport, { off: SWITCHED_OFF }).get(ONE_EACH[provider as keyof typeof ONE_EACH])).toMatchObject({ ok: false, drop: { provider, reason: 'off', tries: 0 } });
    expect(transport).not.toHaveBeenCalled();
  }
});

test('a provider whose setting is missing is never called, and the drop says why', async () => {
  for (const [provider, names] of Object.entries(KEY_NAMES)) for (const name of names) {
    const transport = vi.fn<Transport>();
    const c = client(transport, { env: { ...makeEnv(), [name]: '' } });
    const endpoint = ONE_EACH[provider as keyof typeof ONE_EACH];
    expect(await c.get(endpoint)).toEqual({ ok: false, drop: { provider, endpoint, reason: 'no_key', status: 0, tries: 0 } });
    expect(transport).not.toHaveBeenCalled();
  }
});

test('a redirect is not followed, because the headers hold a key', async () => {
  let mode = '';
  const c = client(async r => { mode = r.redirect; return new Response(null, { status: 302, headers: { location: 'https://elsewhere.example/' } }); });
  expect(await c.get('alpaca.news')).toMatchObject({ ok: false, drop: { reason: 'refused', status: 302, tries: 1 } });
  expect(mode).toBe('manual');
});

// ---- trying again (DAT-004) ----
const answers = (...list: (Response | Error)[]): Transport & { calls: () => number } => {
  let calls = 0;
  return Object.assign(async () => {
    const next = list[Math.min(calls++, list.length - 1)]!;
    if (next instanceof Error) throw next;
    return next.clone();
  }, { calls: () => calls });
};
const busy = (headers: Record<string, string> = {}): Response => new Response('slow down', { status: 429, headers });

test.each([429, 500, 503, 0])('%i, then an answer: tried again, both calls on record', async status => {
  const clock = fakeClock();
  const c = client(answers(status ? new Response('no', { status }) : new Error('reset'), Response.json([])), { clock });
  expect((await c.get('alpaca.news')).ok).toBe(true);
  expect((await rows()).map(r => r.status)).toEqual([status, 200]);
  expect(clock.slept).toEqual([1000]);
  expect(c.drops).toEqual([]);
});

test('waits longer each time, then gives up and says so', async () => {
  const clock = fakeClock();
  const transport = answers(new Response('no', { status: 502 }));
  const c = client(transport, { clock });
  const got = await c.get('alpaca.news');
  expect(got).toEqual({ ok: false, drop: { provider: 'alpaca', endpoint: 'alpaca.news', reason: 'failing', status: 502, tries: 4 } });
  expect(c.drops).toEqual([(got as { drop: unknown }).drop]);
  expect(clock.slept).toEqual([1000, 2000, 4000]);
  expect(await rows()).toHaveLength(4);
});

test('jitter takes off at most half of a wait', async () => {
  const clock = fakeClock();
  await client(answers(busy()), { clock, random: () => 0.999999 }).get('alpaca.news');
  expect(clock.slept.map(ms => Math.round(ms))).toEqual([500, 1000, 2000]);
});

test('waits as long as the provider asks, up to a minute', async () => {
  const reset = String(START / 1000 + 30);
  for (const [headers, wait] of [[{ 'retry-after': '20' }, 20_000], [{ 'retry-after': new Date(START + 10_000).toUTCString() }, 10_000], [{ 'x-ratelimit-reset': reset }, 30_000], [{ 'retry-after': 'soon' }, 1000]] as [Record<string, string>, number][]) {
    await bindings.DB.prepare('DELETE FROM raw_fetches').run();
    const clock = fakeClock();
    expect((await client(answers(busy(headers), Response.json([])), { clock }).get('alpaca.news')).ok).toBe(true);
    expect(clock.slept).toEqual([wait]);
  }
  const transport = answers(busy({ 'retry-after': '61' }));
  expect(await client(transport).get('alpaca.news')).toMatchObject({ drop: { reason: 'failing', status: 429, tries: 1 } });
  expect(transport.calls()).toBe(1);
});

test.each([400, 401, 403, 404])('%i is not tried again', async status => {
  const transport = answers(new Response('{}', { status }));
  expect(await client(transport).get('alpaca.stock_bars')).toMatchObject({ drop: { reason: 'refused', status, tries: 1 } });
  expect(transport.calls()).toBe(1);
});

test('asked for a long wait, the provider is left alone, and only that one', async () => {
  const transport = answers(busy({ 'retry-after': '600' }));
  const c = client(transport);
  for (let k = 0; k < 3; k++) await c.get('alpaca.news');
  expect(transport.calls()).toBe(1);
  expect(c.drops.map(d => d.reason)).toEqual(['failing', 'down', 'down']);
  await c.get('sec.tickers');
  expect(transport.calls()).toBe(2);
});

test('asked for a short wait, every call to that provider waits, not only the one that was told', async () => {
  const instant = fakeClock();
  // Time passing lets answers that are on their way arrive, as real time does.
  const clock: Clock = { now: instant.now, sleep: async ms => { await new Promise(done => { setTimeout(done, 0); }); await instant.sleep(ms); } };
  const at: number[] = [];
  const c = client(async () => { at.push(clock.now() - START); return at.length === 1 ? busy({ 'retry-after': '30' }) : Response.json([]); }, { clock });
  const got = await Promise.all([1, 2, 3].map(() => c.get('alpaca.news')));
  expect(got.every(a => a.ok)).toBe(true);
  expect(at[0]).toBe(0);
  expect(at).toHaveLength(4);
  expect(Math.min(...at.slice(1))).toBeGreaterThanOrEqual(30_000);
});

test.each([401, 403])('%i: a refused key ends the calls to that provider at once', async status => {
  const transport = answers(new Response('no', { status }));
  const c = client(transport);
  for (let k = 0; k < 10; k++) await c.get('sec.submissions', { cik: '0000000001' });
  expect(transport.calls()).toBe(1);
  expect(c.drops.map(d => d.reason)).toEqual(['refused', ...Array<string>(9).fill('down')]);
});

test('an error page is not kept: it can repeat the address, and an address can hold a key', async () => {
  for (const status of [302, 400, 404, 500]) await client(async r => new Response(`you asked for ${r.url}`, { status })).get('fred.release_dates');
  const kept = await rows();
  expect(kept).toHaveLength(7); // the 500 was tried four times
  expect(kept.every(r => r.r2_key === null && r.bytes === 0)).toBe(true);
});

test('a real provider is only called when the data source is live', () => {
  for (const DATA_SOURCE of ['demo', 'recorded'] as const) {
    expect(() => new ProviderClient(makeEnv({ DATA_SOURCE }))).toThrow('unless DATA_SOURCE is live');
    expect(() => new ProviderClient(makeEnv({ DATA_SOURCE }), { transport: fakeProviders() })).not.toThrow();
  }
  expect(() => new ProviderClient(makeEnv({ DATA_SOURCE: 'live' }))).not.toThrow();
});

test('404 on every name is an answer about the name, not about the provider', async () => {
  const transport = answers(new Response('no', { status: 404 }));
  const c = client(transport);
  for (let k = 0; k < 10; k++) await c.get('sec.submissions', { cik: '0000000001' });
  expect(transport.calls()).toBe(10);
});

test('an empty answer is unreadable, not refused', async () => {
  expect(await client(async () => new Response(null, { status: 200 })).get('alpaca.news')).toMatchObject({ drop: { reason: 'unreadable', status: 200 } });
});

test('three calls in a row that fail: the rest of the step stops asking that provider, and only that one', async () => {
  const c = client(async r => (new URL(r.url).hostname === 'data.sec.gov' ? new Response('no', { status: 503 }) : fakeProviders()(r)));
  const reasons = [];
  for (let k = 0; k < 5; k++) reasons.push((await c.get('sec.submissions', { cik: '0000000001' }) as { drop: { reason: string } }).drop.reason);
  expect(reasons).toEqual(['failing', 'failing', 'failing', 'down', 'down']);
  expect(c.drops).toHaveLength(5); // each one is on record
  expect(await rows()).toHaveLength(12);
  expect((await c.get('alpaca.news')).ok).toBe(true);
});

test('an answer in between starts the count again', async () => {
  let k = 0;
  const c = client(async () => (Math.floor(k++ / 4) % 3 === 2 ? Response.json({}) : new Response('no', { status: 500 })));
  // two failed calls of four tries each, one good one, then two more failed ones
  const got = [];
  for (let n = 0; n < 3; n++) got.push((await c.get('alpaca.news')).ok);
  k = 0;
  for (let n = 0; n < 2; n++) got.push((await c.get('alpaca.news')).ok);
  expect(got).toEqual([false, false, true, false, false]);
  expect(c.drops.map(d => d.reason)).toEqual(['failing', 'failing', 'failing', 'failing']);
});

test('an answer that is cut off half way counts as no answer', async () => {
  const broken = (): Response => new Response(new ReadableStream({ start(c) { c.enqueue(new Uint8Array(10)); }, pull(c) { c.error(new Error('cut off')); } }));
  let k = 0;
  const c = client(async () => (k++ ? Response.json({ whole: true }) : broken()));
  expect(await c.get('alpaca.news')).toMatchObject({ ok: true, json: { whole: true } });
  expect((await rows()).map(r => [r.status, r.r2_key === null])).toEqual([[0, true], [200, false]]);
});

test('our own storage failing is an error, not a drop: the step runs again', async () => {
  const RAW = { put: async () => { throw new Error('R2 is down'); } } as unknown as R2Bucket;
  const c = client(fakeProviders(), { env: makeEnv({ RAW }) });
  await expect(c.get('alpaca.news')).rejects.toThrow('R2 is down');
  expect(c.drops).toEqual([]);
  expect(await rows()).toMatchObject([{ status: 200, bytes: 0, r2_key: null }]); // the provider was called, so it counts
});

test('an answer that is not JSON is kept and dropped', async () => {
  expect(await client(answers(new Response('<html>'))).get('alpaca.news')).toMatchObject({ drop: { reason: 'unreadable', status: 200 } });
  expect(await unzipped((await rows())[0]!.r2_key as string)).toBe('<html>');
});

test('an answer over 8 MB is kept and never parsed', async () => {
  const parse = vi.spyOn(JSON, 'parse');
  const size = 8 * 1024 * 1024 + 1;
  const got = await client(async () => new Response(new Uint8Array(size).fill(32))).get('alpaca.assets');
  expect(got).toMatchObject({ drop: { reason: 'too_large', status: 200, tries: 1 } });
  expect(parse.mock.calls.filter(([text]) => text.length >= size)).toEqual([]); // the runtime's own small ones do not count
  expect((await rows())[0]).toMatchObject({ bytes: size });
  parse.mockRestore();
});

// ---- the allowance (DAT-004) ----
const plan = { min_gap_ms: 100, per_minute: 5, per_day: 12 };
const run = async (budget: Budget, clock: Clock, calls: number): Promise<number[]> => {
  const at: number[] = [];
  for (let k = 0; k < calls; k++) if ((await budget.take()) === 'go') at.push(clock.now() - START);
  return at;
};

test('calls keep their distance, stay inside the minute and stop at the day', async () => {
  const clock = fakeClock();
  const at = await run(new Budget(plan, { today: 0, lastMinute: [] }, clock), clock, 14);
  expect(at).toEqual([0, 100, 200, 300, 400, 60_000, 60_100, 60_200, 60_300, 60_400, 120_000, 120_100]);
});

test('calls made at the same moment still take turns', async () => {
  const clock = fakeClock();
  const budget = new Budget(plan, { today: 0, lastMinute: [] }, clock);
  const at = await Promise.all(Array.from({ length: 6 }, () => budget.take().then(() => clock.now() - START)));
  expect(new Set(at).size).toBeGreaterThan(1);
  expect(clock.now() - START).toBe(60_000);
});

test('what was used before this step counts', async () => {
  const clock = fakeClock();
  const used = { today: 11, lastMinute: [START - 59_000, START - 50, START - 40, START - 30, START - 20] };
  expect(await run(new Budget(plan, used, clock), clock, 3)).toEqual([1000]);
});

test('a new UTC day starts from nothing', async () => {
  const clock = fakeClock(Date.parse('2026-12-29T23:59:59.950Z'));
  const budget = new Budget(plan, { today: 11, lastMinute: [] }, clock);
  expect([await budget.take(), await budget.take()]).toEqual(['go', 'allowance']);
  await clock.sleep(50);
  expect([await budget.take(), await budget.take()]).toEqual(['go', 'go']);
});

test('the allowance is read back from raw_fetches, for this provider and this UTC day', async () => {
  const add = (provider: string, at: string): Promise<unknown> => bindings.DB.prepare("INSERT INTO raw_fetches (id, provider, endpoint, params_hash, status, bytes, fetched_at) VALUES (?, ?, 'x', 'x', 200, 0, ?)").bind(ulid(START), provider, at).run();
  for (const at of ['2026-12-28T23:59:59.999Z', '2026-12-29T00:00:00.000Z', '2026-12-29T21:14:00.000Z', '2026-12-29T21:14:00.001Z', '2026-12-29T21:14:59.000Z']) await add('sec', at);
  await add('alpaca', '2026-12-29T21:14:59.000Z');
  expect(await usageOf(bindings.DB, 'sec', START)).toEqual({ today: 4, lastMinute: [START - 59_999, START - 1000] });
});

test('a used-up day is a drop, and the provider is not called', async () => {
  const many = Array.from({ length: allowances.coingecko.per_day }, () => bindings.DB.prepare("INSERT INTO raw_fetches (id, provider, endpoint, params_hash, status, bytes, fetched_at) VALUES (?, 'coingecko', 'x', 'x', 200, 0, '2026-12-29T01:00:00.000Z')").bind(ulid(START)));
  for (let k = 0; k < many.length; k += 50) await bindings.DB.batch(many.slice(k, k + 50));
  const transport = vi.fn<Transport>();
  expect(await client(transport).get('coingecko.markets')).toMatchObject({ drop: { reason: 'allowance', tries: 0 } });
  expect(transport).not.toHaveBeenCalled();
});

test('no allowance is above what the provider publishes', () => {
  expect(allowances.alpaca.per_minute).toBeLessThan(200);
  expect(allowances.finnhub.per_minute).toBeLessThan(60);
  expect(allowances.finnhub.min_gap_ms).toBeGreaterThan(1000 / 30);
  expect(1000 / allowances.sec.min_gap_ms).toBeLessThan(8); // DAT-030
  expect(allowances.coingecko.per_minute).toBeLessThan(100);
  expect(allowances.coingecko.per_day * 31).toBeLessThan(10_000);
});

test('ids sort by time and are never the same twice', () => {
  expect(ulid(START)).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/);
  expect(ulid(START).slice(0, 10) < ulid(START + 1).slice(0, 10)).toBe(true);
  expect(new Set(Array.from({ length: 1000 }, () => ulid(START))).size).toBe(1000);
});
