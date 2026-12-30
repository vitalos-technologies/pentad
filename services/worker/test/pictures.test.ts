// DAT-023, SEC-008: a story's picture through Pentad. The pictures are a few bytes of ours; no other site is ever asked.
import { env as bindings } from 'cloudflare:workers';
import { beforeEach, expect, test, vi } from 'vitest';
import { fetchPicture, isPictureAddress, typeOf } from '../src/providers/picture.ts';
import { addNews } from '../src/storage/news.ts';
import { ask, makeEnv, serveKeys } from './helpers.ts';

const DB = bindings.DB, AT = 'https://cdn.benzinga.com/files/imagecache/1024x768xUP/images/story/1.jpeg';
const JPEG = Uint8Array.of(0xff, 0xd8, 0xff, 0xe0, 1, 2, 3), text = (t: string): Uint8Array<ArrayBuffer> => new TextEncoder().encode(t);
const gives = (body: BodyInit | null, init?: ResponseInit): typeof fetch => async () => new Response(body, init);

test('only the picture host of our news provider, by https and nothing beside it', () => {
  expect(isPictureAddress(AT)).toBe(true);
  for (const bad of [null, '', 'x', 'http://cdn.benzinga.com/a.jpg', 'https://cdn.benzinga.com:8443/a.jpg', AT.replace('//', '//me:pw@'), 'https://cdn.benzinga.com.evil.example/a.jpg', 'https://evil.example/cdn.benzinga.com', 'https://127.0.0.1/a.jpg', 'data:image/png;base64,AA']) expect(isPictureAddress(bad), String(bad)).toBe(false);
});
test.each<[string, Uint8Array, string | null]>([
  ['a JPEG', JPEG, 'image/jpeg'], ['a PNG', Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0), 'image/png'], ['a WebP', text('RIFF1234WEBPVP8 '), 'image/webp'], ['a GIF', text('GIF89a..'), 'image/gif'],
  ['an SVG', text('<svg xmlns="http://www.w3.org/2000/svg"><script>x()</script></svg>'), null], ['a page', text('<!doctype html>'), null], ['a sound', text('RIFF1234WAVEfmt '), null], ['nothing', new Uint8Array(), null],
])('%s is told by its own first bytes', (_, bytes, type) => { expect(typeOf(bytes)).toBe(type); });

test('the other side is asked without a cookie or a key of ours, and no redirect is followed', async () => {
  const asked = vi.fn<typeof fetch>(async () => new Response(JPEG, { headers: { 'content-type': 'text/html' } }));
  expect(await fetchPicture(AT, asked)).toEqual({ bytes: JPEG, type: 'image/jpeg' }); // its own word for the type counts for nothing
  const [address, init] = asked.mock.calls[0]!;
  expect([address, init!.redirect, Object.keys(init!.headers!)]).toEqual([AT, 'manual', ['accept']]);
  expect(init).toMatchObject({ cf: { cacheEverything: true, cacheTtlByStatus: { '200-299': 86_400, '300-599': 0 } } }); // a day at Cloudflare too, and a failure not at all
  expect(await fetchPicture(AT, gives(null, { status: 302, headers: { location: 'https://evil.example/' } }))).toBeNull();
  const never = vi.fn<typeof fetch>();
  expect(await fetchPicture('https://evil.example/a.jpg', never)).toBeNull();
  expect(never).not.toHaveBeenCalled();
});
test('too large, broken, refused and what is no picture are all no picture', async () => {
  const large = new Uint8Array(2 * 1024 * 1024 + 1); large.set(JPEG);
  let sent = 0;
  const endless = new ReadableStream<Uint8Array>({ pull(c) { sent++; const part = new Uint8Array(256 * 1024); part.set(JPEG); c.enqueue(part); } });
  for (const answer of [gives(large), gives(endless), gives('<html>'), gives(JPEG, { status: 404 }), async () => { throw new TypeError('no way'); }]) expect(await fetchPicture(AT, answer)).toBeNull();
  expect(sent).toBeLessThan(20); // the download ends with the cap
  large.fill(0, 7); expect((await fetchPicture(AT, gives(large.slice(0, -1))))?.bytes.length).toBe(2 * 1024 * 1024);
});

beforeEach(async () => { serveKeys(); await DB.batch(['news_items', 'news_symbols'].map(t => DB.prepare(`DELETE FROM ${t}`))); });
test('the route gives a stored story\u2019s picture by the story\u2019s id, with our own headers and none of theirs', async () => {
  const mock = vi.mocked(globalThis.fetch), others = mock.getMockImplementation()!, asked: string[] = [];
  mock.mockImplementation(async (input, init) => { const url = input instanceof Request ? input.url : String(input); if (!url.startsWith('https://cdn.benzinga.com/')) return others(input, init); asked.push(url); return new Response(JPEG, { headers: { 'set-cookie': 'them=1', 'x-theirs': 'x', 'content-type': 'image/svg+xml' } }); });
  const story = (n: string, imageUrl: string | null): Parameters<typeof addNews>[1][number] => ({ provider: 'alpaca', providerId: n, kind: 'news', headline: `Story ${n}`, summary: null, source: 'Benzinga', author: null, url: `https://news.example/${n}`, imageUrl, publishedAt: '2026-12-29T10:00:00.000Z', updatedAt: null, symbols: ['AAA'], rawId: 'r', fetchedAt: '2026-12-29T10:01:00.000Z' });
  await addNews(DB, [story('1', AT), story('2', 'https://evil.example/1.jpg'), story('3', null)]);
  const ids = new Map((await DB.prepare('SELECT provider_id AS n, id FROM news_items').all<{ n: string; id: string }>()).results.map(r => [r.n, r.id])), env = makeEnv({ DATA_SOURCE: 'live' });
  const got = await ask(`/api/pictures/${ids.get('1')!}`, { env });
  expect([got.status, got.headers.get('content-type'), got.headers.get('cache-control'), got.headers.get('x-content-type-options'), got.headers.get('set-cookie'), got.headers.get('x-theirs')]).toEqual([200, 'image/jpeg', 'private, max-age=86400', 'nosniff', null, null]);
  expect(new Uint8Array(await got.arrayBuffer())).toEqual(JPEG);
  for (const id of [ids.get('2')!, ids.get('3')!, 'nothing', encodeURIComponent('https://cdn.benzinga.com/x.jpg')]) { const no = await ask(`/api/pictures/${id}`, { env }); expect([no.status, no.headers.get('cache-control')]).toEqual([404, 'no-store']); }
  expect((await ask(`/api/pictures/${ids.get('1')!}`, { env: makeEnv() })).status).toBe(404); // the sample asks nobody
  expect((await ask(`/api/pictures/${ids.get('1')!}`, { env: makeEnv({ DATA_SOURCE: 'recorded' }) })).status).toBe(404); // nor does recorded data
  expect(asked).toEqual([AT]);
});
