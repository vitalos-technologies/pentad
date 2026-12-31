// docs/36-intelligence.md sections 1 to 3, ARC-006: GDELT's file is read as a stream here in the Workers runtime, at the size of a real one.
import { env as bindings } from 'cloudflare:workers';
import { beforeAll, beforeEach, expect, test } from 'vitest';
import { fileKey, readQuarter } from '../../src/intel/gdelt.ts';
import { matcher } from '../../src/intel/matcher.ts';
import { ProviderClient } from '../../src/providers/client.ts';
import { fakeProviders } from '../../src/providers/fake.ts';
import { Gdelt, readRow, stampOf, timeOf } from '../../src/providers/gdelt.ts';
import { makeEnv } from '../helpers.ts';
import { byName, emptied, gkgLine, zipOf, type Made } from './made.ts';

const DB = bindings.DB, RAW = bindings.RAW, STAMP = '20261230101500';
const clock = { now: () => Date.parse('2026-12-30T10:22:00Z'), sleep: async () => undefined };
/** As it comes from the network: in pieces that end anywhere, only as fast as it is read. */
const inPieces = (bytes: Uint8Array, size = 60_000): Response => { let at = 0; return new Response(new ReadableStream({ pull(c) { if (at >= bytes.length) c.close(); else { c.enqueue(bytes.slice(at, at + size)); at += size; } } })); };
const gdelt = (answer: () => Response): ProviderClient => new ProviderClient(makeEnv(), { transport: fakeProviders({ 'gdelt.gkg': answer }), clock: { ...clock, now: (() => { let t = clock.now(); return () => (t += 2000); })() } });
const small = (rows: Made[], over?: { flags?: number; size?: number }): Promise<Uint8Array> => zipOf(`${STAMP}.gkg.csv`, rows.map((r, k) => gkgLine(STAMP, k, r)), over);
const rowsOf = async (table: string): Promise<Record<string, unknown>[]> => (await DB.prepare(`SELECT * FROM ${table} ORDER BY 1, 2`).all()).results;

test('a row in GDELT\'s own order of columns is read, and its odd parts are left out', () => {
  const line = (m: Made): Uint8Array => new TextEncoder().encode(gkgLine(STAMP, 0, m));
  expect(readRow(line({ title: 'Alpha &#x2019;raises&#x2019; &amp; more', organisations: 'alpha example;beta;alpha example;', published: '20261230095900' }))).toEqual({
    url: 'https://news.example/story-0', site: 'news.example', title: 'Alpha ’raises’ & more', organisations: ['alpha example', 'beta'], themes: ['ECON_STOCKMARKET', 'TAX_FNCACT'], tone: -1.62, words: 921, publishedAt: '2026-12-30T09:59:00.000Z',
  });
  expect(readRow(line({ published: '20261330095900' }))).toMatchObject({ publishedAt: null });
  expect(readRow(line({ tone: '' }))).toMatchObject({ tone: null, words: null });
  expect(readRow(line({ path: 'a#part' }))).toMatchObject({ url: 'https://news.example/a' });
  expect(readRow(line({ id: `${STAMP}-T4` }))).toBeNull(); // put into English by a machine
  expect(readRow(line({ collection: '2' }))).toBeNull();
  expect(() => readRow(new TextEncoder().encode('one\ttwo'))).toThrow('not 27 columns');
  expect(() => readRow(new TextEncoder().encode(gkgLine(STAMP, 0).replace('https://news.example/story-0', 'javascript:alert(1)')))).toThrow('not a link');
  expect([timeOf(STAMP), stampOf(Date.parse(timeOf(STAMP)))]).toEqual(['2026-12-30T10:15:00.000Z', STAMP]);
  expect(() => timeOf('20260230000000')).toThrow('not a time');
});

beforeEach(() => emptied());

let real: Uint8Array;
const ROWS = 1600;
beforeAll(async () => {
  // Letters that pack about as badly as names, places and offsets do: a real file is 1.1 to 8.1 MB packed and 3 to 25 MB open.
  let seed = 7;
  const next = (n: number): number => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * n); };
  const words = Array.from({ length: 4000 }, () => Array.from({ length: 3 + next(8) }, () => String.fromCharCode(97 + next(26))).join('')), filling = (): string => { let all = ''; while (all.length < 10_000) all += `${words[next(words.length)]!},${next(20_000)};`; return all; };
  function* lines(): Generator<string> { for (let k = 0; k < ROWS; k++) yield gkgLine(STAMP, k, { filling: k === 800 ? filling().repeat(12) : filling(), title: k % 100 === 0 ? `Alpha Example raises its forecast, part ${k}` : `Something else ${k}` }); }
  real = await zipOf(`${STAMP}.gkg.csv`, lines());
});

test('a file as large as a real one is read whole in this runtime, and only what fits a name is left of it', async () => {
  expect(real.length).toBeGreaterThan(4_000_000);
  let most = 0;
  const got = await new Gdelt(gdelt(() => inPieces(real))).file(STAMP, row => { most = Math.max(most, row.title.length); return row.title.startsWith('Alpha') ? row.title : null; });
  if (!got.ok) throw new Error(got.drop.reason);
  expect(got.file).toMatchObject({ rows: ROWS, bad: 0 });
  expect(got.file.bytes).toBeGreaterThan(16_000_000);
  expect(got.kept).toHaveLength(ROWS / 100);
  // Nothing of it is stored as it came.
  const last = await DB.prepare("SELECT status, bytes, r2_key FROM raw_fetches WHERE endpoint = 'gdelt.gkg' ORDER BY id DESC LIMIT 1").first<{ status: number; bytes: number; r2_key: string | null }>();
  expect(last).toMatchObject({ status: 200, r2_key: null });
  expect(real.length - last!.bytes).toBeLessThan(60_000); // all but the end, which isn't needed
});

test('what is stored of a file: articles, whom they are about, and one file with no headline in it (INT-011)', async () => {
  const zip = await small([{ title: 'Alpha Example raises its forecast', published: '20261230095900' }, { title: 'Nothing of ours' }, { title: 'Alpha Example and Beta Example agree', site: 'uk.other.example' }]), m = byName({ 'Alpha Example': 'AAA', 'Beta Example': 'BBB' });
  const read = (): ReturnType<typeof readQuarter> => readQuarter({ DB, RAW }, gdelt(() => inPieces(zip, 100)), STAMP, m);
  expect(await read()).toMatchObject({ items: 3, kept: 2, newestAt: '2026-12-30T10:15:00.000Z', note: null });
  const articles = await rowsOf('intel_articles'), mentions = await rowsOf('intel_mentions');
  expect(articles.find(a => a.site === 'news.example')).toMatchObject({ url: 'https://news.example/story-0', owner_key: 'news.example', standing: 2, tone: -1.62, words: 921, themes: 'ECON_STOCKMARKET;TAX_FNCACT', event_type: 'guidance_up', direction: 1, published_at: '2026-12-30T09:59:00.000Z', seen_at: '2026-12-30T10:15:00.000Z', sig: '0123456789abcdef' });
  expect(mentions.map(r => r.symbol).sort()).toEqual(['AAA', 'AAA', 'BBB']);
  const kept = await new Response((await RAW.get(fileKey(STAMP)))!.body.pipeThrough(new DecompressionStream('gzip'))).text();
  expect(kept.split('\n').map(l => (JSON.parse(l) as { organisations: string[] }).organisations)).toEqual([['alpha example'], ['alpha example']]);
  // The why of a match may name the words of ours it found. The headline is nowhere, not even as its key.
  for (const stored of [JSON.stringify(articles), kept, JSON.stringify(mentions)]) expect(stored).not.toMatch(/raises its forecast|and Beta Example agree/i);
  // The same file again, and the same article in a later one: nothing is added and nothing changes.
  await read();
  await readQuarter({ DB, RAW }, gdelt(() => inPieces(zip)), '20261230103000', m);
  expect([await rowsOf('intel_articles'), await rowsOf('intel_mentions')]).toEqual([articles, mentions]);
});

test('with the real rules: a name of ours counts, another word that sounds like it does not, and no headline is kept', async () => {
  const stamp = '20261230114500', zip = await small([{ title: 'Nvidia raises its full-year forecast after record data centre sales', site: 'chips.example' }, { title: 'How to bake an apple pie', site: 'cooking.example' }]);
  expect(await readQuarter({ DB, RAW }, gdelt(() => inPieces(zip)), stamp, matcher)).toMatchObject({ items: 2, kept: 1 });
  const got = (await DB.prepare('SELECT m.symbol, m.state, a.event_type, a.direction, a.title_key, a.sig FROM intel_mentions m JOIN intel_articles a ON a.id = m.article_id WHERE a.seen_at = ?').bind(timeOf(stamp)).all()).results;
  expect(got).toMatchObject([{ symbol: 'NVDA', state: 'counts', event_type: 'guidance_up', direction: 1 }]);
  expect([got[0]!.title_key, got[0]!.sig]).toEqual([expect.stringMatching(/^[0-9a-f]{32}$/), expect.stringMatching(/^[0-9a-f]{64}$/)]);
});

test.each([
  ['no zip at all', async () => new TextEncoder().encode('<html>Sorry</html>'.repeat(10))],
  ['cut off', async () => (await small([{}, {}])).slice(0, 200)],
  ['with a length that is not true', () => small([{}], { size: 5 })],
  ['said to be larger than any we take', () => small([{}], { size: 90 * 1024 * 1024 })],
  ['with a secret on it', () => small([{}], { flags: 1 })],
  ['of another format', () => zipOf('x.csv', ['a,b,c', 'd,e,f'])],
  ['empty', () => zipOf('x.csv', [])],
])('a file %s is no reading: the call is a drop, and nothing is stored', async (_, make) => {
  const bytes = await make(), c = gdelt(() => inPieces(bytes));
  await expect(readQuarter({ DB, RAW }, c, '20261230110000', byName({ Story: 'AAA' }))).rejects.toThrow('gdelt.gkg unreadable (200)');
  expect(c.drops).toMatchObject([{ reason: 'unreadable', tries: 1 }]);
  expect(await RAW.head(fileKey('20261230110000'))).toBeNull();
});

test.each([['in its header', 10], ['half way', 150]])('a download that breaks off %s is asked for again, and is no unreadable file', async (_, length) => {
  const zip = await small([{ title: 'Alpha Example opens a plant' }, {}, {}]), m = byName({ 'Alpha Example': 'AAA' });
  const broken = (): Response => { let sent = false; return new Response(new ReadableStream({ pull(c) { if (sent) c.error(new Error('Network connection lost.')); else { sent = true; c.enqueue(zip.slice(0, length)); } } })); };
  let asked = 0;
  expect(await readQuarter({ DB, RAW }, gdelt(() => (++asked < 3 ? broken() : inPieces(zip))), '20261230113000', m)).toMatchObject({ items: 3, kept: 1 });
  expect(asked).toBe(3);
  const never = gdelt(broken);
  await expect(readQuarter({ DB, RAW }, never, '20261230113000', m)).rejects.toThrow(/^gdelt.gkg failing$/);
  expect(never.drops).toMatchObject([{ reason: 'failing', status: 0, tries: 4 }]);
});

test('a row whose title is as long as no headline is left out and counted, before the rules for names see it', async () => {
  const zip = await small([{ title: 'Alpha Example '.repeat(71) }, { title: 'Alpha Example '.repeat(72) }, { title: `Alpha Example ${'Bank of A. '.repeat(100_000)}` }, {}, {}, {}]);
  let longest = 0;
  const m = byName({ 'Alpha Example': 'AAA' });
  expect(await readQuarter({ DB, RAW }, gdelt(() => inPieces(zip)), '20261230114500', { ...m, match: (row, aside) => { longest = Math.max(longest, row.title.length); return m.match(row, aside); } })).toMatchObject({ items: 6, kept: 1, note: '2 rows could not be read' });
  expect(longest).toBe(993);
});

test('a file that isn\'t there yet is said so, and one odd row costs only itself', async () => {
  await expect(readQuarter({ DB, RAW }, gdelt(() => new Response('', { status: 404 })), STAMP, byName({}))).rejects.toThrow('gdelt.gkg refused (404)');
  const zip = await zipOf('x.csv', [gkgLine(STAMP, 0), 'half a row', gkgLine(STAMP, 2), gkgLine(STAMP, 3)]);
  expect(await readQuarter({ DB, RAW }, gdelt(() => inPieces(zip)), STAMP, byName({}))).toMatchObject({ items: 4, kept: 0, note: '1 rows could not be read' });
});
