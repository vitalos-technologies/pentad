// DAT-062, CMP-015, APP-305: the outlets' own feeds, read for the news page alone. Every story is invented, and every feed is planted here: no test asks an outlet.
import { env as bindings } from 'cloudflare:workers';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { IntelSources, News, NewsTab } from '@pentad/shared/schemas';
import { demoOutlets, demoSections } from '@pentad/shared/demo';
import { SUBJECTS } from '@pentad/shared/news-subjects';
import register from '../../../config/news-outlets.json';
import { frontPage } from '../src/news/front-page.ts';
import { KEPT, OUTLETS, outletsNow, type Told } from '../src/news/kept.ts';
import { headlineSources } from '../src/news/standing.ts';
import { BadRow } from '../src/providers/check.ts';
import type { ClientOptions, Transport } from '../src/providers/client.ts';
import { askOutlet, storiesIn } from '../src/providers/feeds.ts';
import { ensureAccount } from '../src/storage/account.ts';
import { addNews } from '../src/storage/news.ts';
import { clearScreenFiles } from '../src/storage/screen-files.ts';
import { ask, makeEnv, serveKeys } from './helpers.ts';
import { Watch, WORD } from './news-watch.ts';

const DB = bindings.DB, NOW = '2026-12-29T12:00:00.000Z', ms = Date.parse(NOW), MINUTE = 60_000;
const [one, two, three] = OUTLETS as [typeof OUTLETS[0], typeof OUTLETS[0], typeof OUTLETS[0]], HOSTS = ['example.com'];
let watch: Watch;
let env = makeEnv({ DATA_SOURCE: 'recorded' });
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: ms }); serveKeys();
  await clearScreenFiles(bindings.RAW, ms + 9e11);
  await DB.batch(['raw_fetches', 'universe_members', 'watchlist_items', 'news_items', 'news_symbols', 'saved_news'].map(t => DB.prepare(`DELETE FROM ${t}`)));
  watch = new Watch(bindings.RAW); env = makeEnv({ DATA_SOURCE: 'recorded', RAW: watch.RAW });
});
afterEach(() => { vi.useRealTimers(); });

const item = (title: string, link: string, date: string | null = 'Tue, 29 Dec 2026 11:00:00 GMT'): string => `<item><title>${title}</title><link>${link}</link>${date === null ? '' : `<pubDate>${date}</pubDate>`}<description>Words of the outlet.</description></item>`;
const feed = (...items: string[]): string => `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>A feed</title><link>https://example.com/</link>${items.join('\n')}</channel></rss>`;
const at = (o: { hosts: string[] }, path: string): string => `https://${o.hosts[0]!}/${path}`;
/** What each outlet answers, and who was asked. */
const answers = (by: Record<string, () => Response | Promise<Response>>): { client: ClientOptions; transport: Transport; asked: Request[] } => {
  const asked: Request[] = [], clock = { at: ms, now: () => clock.at, sleep: async (wait: number) => { clock.at += wait; } };
  const transport: Transport = async r => { asked.push(r); watch.asks(r.url); return by[OUTLETS.find(o => o.feed === r.url)?.id ?? '']?.() ?? new Response('', { status: 404 }); };
  return { asked, transport, client: { transport, clock } };
};
const says = (...items: string[]) => (): Response => new Response(feed(...items));
const told = (t: Told[]): unknown[] => t.map(x => [x.outlet.id, x.state, x.at, x.stories.map(s => s.title)]);

// ---- what is taken of a feed ----
test('DAT-062: of a feed only the headline, the link and the time are taken, as plain text', () => {
  const rss = feed(item('A &amp; B &#8212; the &#x201c;big&#8221; one', 'https://example.com/a'), item('<![CDATA[<b>Bold</b> & plain]]>', 'https://www.example.com/b?x=1&amp;y=2', 'Tue, 29 Dec 2026 06:30:00 -0500'),
    '<item><title>By <i>its</i> own clock</title><link>https://example.com/c</link><dc:date>2026-12-29T09:15:00Z</dc:date></item>');
  expect(storiesIn(rss, HOSTS, ms)).toEqual([
    { title: 'A & B — the “big” one', url: 'https://example.com/a', at: '2026-12-29T11:00:00.000Z' }, { title: 'Bold & plain', url: 'https://www.example.com/b?x=1&y=2', at: '2026-12-29T11:30:00.000Z' },
    { title: 'By its own clock', url: 'https://example.com/c', at: '2026-12-29T09:15:00.000Z' },
  ]);
  // RSS 1.0, which lists its items once more at the top and may give no time.
  // New York's own clock in winter and in summer, which a feed may name; a zone that the standard doesn't know leaves the story without a time.
  const when = (date: string): string | null => storiesIn(`<rss><channel>${item('Told', 'https://example.com/t', date)}</channel></rss>`, HOSTS, ms)[0]!.at;
  expect(['Tue, 29 Dec 2026 06:30:00 EST', 'Mon, 29 Jun 2026 06:30:00 EDT', 'Tue, 29 Dec 2026 03:30:00 PST', 'Tue, 29 Dec 2026 06:30:00 -0500', 'Tue, 29 Dec 2026 06:30:00 JST'].map(when)).toEqual(['2026-12-29T11:30:00.000Z', '2026-06-29T10:30:00.000Z', '2026-12-29T11:30:00.000Z', '2026-12-29T11:30:00.000Z', null]);
  expect(storiesIn('<rdf:RDF><channel><items><rdf:Seq/></items></channel><item rdf:about="x"><title>Told</title><link>https://example.com/d</link></item></rdf:RDF>', HOSTS, ms)).toEqual([{ title: 'Told', url: 'https://example.com/d', at: null }]);
});
test('a headline can hide nothing: no markup that only shows once it is read, no character that turns text round, and an end', () => {
  const title = (t: string): string => storiesIn(feed(item(t, 'https://example.com/a')), HOSTS, ms)[0]!.title;
  expect(title('&lt;script&gt;alert(1)&lt;/script&gt; Rates')).toBe('alert(1) Rates');
  expect(title('<![CDATA[&lt;img src=x onerror=1&gt;Rates]]>')).not.toMatch(/[<>]/);
  expect(title('Pay \u202Eexe.stop\u202C no\u200Bw\u0000 \n\t please')).toBe('Pay exe.stop now please');
  expect(title('Ra\u3164tes\u115F \uFFA0hold\uFE0F')).toBe('Rates hold');
  expect(storiesIn(feed(item('\u3164\u3164', 'https://example.com/b'), item('\u2800 \u1160', 'https://example.com/c'), item('Told', 'https://example.com/d')), HOSTS, ms).map(s => s.title)).toEqual(['Told']);
  expect(title('&nbsp;&copy; stay as written')).toBe('&nbsp;&copy; stay as written');
  expect([title('word '.repeat(100)).length <= 200, title('A &amp;amp; B')]).toEqual([true, 'A & B']);
});
test('a link goes to the outlet itself or the story is left out; each page is told once', () => {
  const links = ['https://example.com/ok', 'http://news.example.com/old', 'https://example.com/ok', 'https://example.com.evil.test/x', 'https://evil.test/?u=example.com', 'https://notexample.com/x', 'javascript:alert(1)', 'https://me:pw@example.com/x', 'https://example.com:8443/x', '/only/a/path', `https://example.com/${'x'.repeat(1000)}`, ''];
  expect(storiesIn(feed(...links.map((l, k) => item(`Story ${k}`, l))), HOSTS, ms).map(s => s.url)).toEqual(['https://example.com/ok', 'https://news.example.com/old']);
});
test('no story is from the future, and a time nobody can read is no time', () => {
  const when = (d: string | null): string | null => storiesIn(feed(item('Story', 'https://example.com/a', d)), HOSTS, ms)[0]!.at;
  expect(['Tue, 29 Dec 2026 12:09:00 GMT', 'Tue, 29 Dec 2026 12:11:00 GMT', 'Sat, 31 Dec 2050 12:00:00 GMT', 'yesterday', 'Tue, 29 Dec 2026 11:00:00 PST', null].map(when)).toEqual([NOW, null, null, null, null, null]);
});
test('a feed has an end, is refused with a DOCTYPE or an entity of its own, and without a story is no feed', () => {
  expect(storiesIn(feed(...Array.from({ length: 50 }, (_, k) => item(`Story ${k}`, `https://example.com/${k}`))), HOSTS, ms)).toHaveLength(30);
  for (const bad of [`<!DOCTYPE rss [<!ENTITY x "y">]>${feed(item('a', 'https://example.com/a'))}`, `<!doctype html><html></html>`, feed(), 'nothing', feed(item('', 'https://example.com/a')), '<item><title>never closed']) expect(() => storiesIn(bad, HOSTS, ms), bad.slice(0, 40)).toThrow(BadRow);
  // Made to look for ever: it doesn't.
  const began = performance.now();
  expect(() => storiesIn('<item '.repeat(170_000), HOSTS, ms)).toThrow(BadRow);
  expect(() => storiesIn('<item><title><a<a<a'.repeat(50_000), HOSTS, ms)).toThrow(BadRow);
  expect(performance.now() - began).toBeLessThan(5000);
});

// ---- how an outlet is asked ----
test('an outlet is told the name of the program and nothing else, no redirect is followed, and no more than a megabyte is read', async () => {
  let pieces = 0;
  const piece = new TextEncoder().encode(`${' '.repeat(65_535)}\n`), endless = (): Response => new Response(new ReadableStream<Uint8Array>({ start(c) { c.enqueue(new TextEncoder().encode(feed(item('Story', at(one, 'a'))))); }, pull(c) { pieces++; c.enqueue(piece); } }));
  const { asked, client } = answers({ [one.id]: endless, [two.id]: () => new Response(null, { status: 302, headers: { location: 'https://elsewhere.test/' } }) });
  expect(await askOutlet(env, one, client, ms)).toMatchObject({ stories: [{ title: 'Story' }] });
  expect(pieces).toBeLessThan(25);
  expect(await askOutlet(env, two, client, ms)).toEqual({ no: 'refused' });
  expect(asked.map(r => [r.url, r.method, r.redirect, Object.fromEntries(r.headers)])).toEqual([one, two].map(o => [o.feed, 'GET', 'manual', { accept: '*/*', 'user-agent': 'Pentad' }]));
});
test('an outlet that says nothing is waited for a few seconds and no longer, and the others are not kept waiting for it', async () => {
  const never: Transport = r => new Promise((_, no) => { r.signal.addEventListener('abort', () => { no(new Error('late')); }); }), { transport } = answers({ [two.id]: says(item('Here', at(two, 'a'))) });
  vi.useRealTimers();
  const began = Date.now(), got = await outletsNow(env, ms, { outlets: [one, two], client: { patienceMs: 300, transport: r => (r.url === one.feed ? never(r) : transport(r)) } });
  expect(Date.now() - began).toBeLessThan(3000);
  expect(told(got.told)).toEqual([[two.id, 'ok', NOW, ['Here']]]);
});

// ---- the copy they share ----
test('DAT-062: an outlet is asked once in ten minutes, whichever copy of the Worker is asked for the page, and its last answer stands in when it is silent', async () => {
  let up = true;
  const { asked, client } = answers({ [one.id]: () => (up ? says(item('First', at(one, 'a')))() : new Response('', { status: 404 })) }), look = (minutes: number): Promise<unknown[]> => outletsNow(env, ms + minutes * MINUTE, { outlets: [one], client }).then(x => told(x.told));
  const first = [[one.id, 'ok', NOW, ['First']]];
  expect(await look(0)).toEqual(first); expect(await look(9)).toEqual(first);
  expect(asked).toHaveLength(1);
  up = false;
  expect(await look(10)).toEqual([[one.id, 'old', NOW, ['First']]]);
  // It sent us away: it's left alone for an hour.
  await look(25); expect(asked).toHaveLength(2);
  await look(71); expect(asked).toHaveLength(3);
  expect(await look(60 * 24 + 1)).toEqual([]);
  // A copy nobody can read is no copy.
  await bindings.RAW.put(KEPT, 'not json'); up = true;
  expect((await look(0))).toEqual(first);
});
test('DAT-062: of two pages opened at the same moment only one asks, and the other doesn\'t pass yesterday\'s copy off as one of now', async () => {
  const { asked, client, transport } = answers({ [one.id]: says(item('First', at(one, 'a'))) });
  await outletsNow(env, ms, { outlets: [one], client });
  let answer = (): void => {};
  const held = new Promise<void>(go => { answer = go; }), slow: typeof client = { ...client, transport: async r => { await held; return transport(r); } }, later = ms + 20 * 60 * MINUTE;
  const asking = outletsNow(env, later, { outlets: [one], client: slow });
  await vi.waitFor(async () => expect(await bindings.RAW.head(`${KEPT}.asking`)).not.toBeNull());
  expect(told((await outletsNow(env, later, { outlets: [one], client })).told)).toEqual([[one.id, 'old', NOW, ['First']]]);
  answer();
  expect(told((await asking).told)).toEqual([[one.id, 'ok', new Date(later).toISOString(), ['First']]]);
  expect(asked).toHaveLength(2);
});
test('a new time on an old story does not make it news again, and a story is shown for a week', async () => {
  let date = 'Tue, 29 Dec 2026 08:00:00 GMT';
  const { client } = answers({ [one.id]: () => says(item('Again', at(one, 'a'), date), item('Old', at(one, 'b'), 'Mon, 21 Dec 2026 08:00:00 GMT'))() }), look = (minutes: number) => outletsNow(env, ms + minutes * MINUTE, { outlets: [one], client });
  await look(0);
  date = 'Tue, 29 Dec 2026 12:10:00 GMT';
  expect((await look(15)).told[0]!.stories).toEqual([{ title: 'Again', url: at(one, 'a'), at: '2026-12-29T08:00:00.000Z' }]);
});
test('nobody is asked in the evening run\'s time, nor while an evening has no end: the last copy is shown with its time', async () => {
  const { asked, client } = answers({ [one.id]: says(item('First', at(one, 'a'))) }), look = (time: string) => outletsNow(env, Date.parse(time), { outlets: [one], client });
  await look('2026-12-29T20:40:00Z');
  for (const time of ['2026-12-29T20:51:00Z', '2026-12-29T22:59:00Z']) expect(await look(time), time).toMatchObject({ waits: true, told: [{ at: '2026-12-29T20:40:00.000Z', state: 'old' }] });
  expect(asked).toHaveLength(1);
  expect(await look('2026-12-29T23:00:00Z')).toMatchObject({ waits: false });
  expect(asked).toHaveLength(2);
  await DB.prepare("INSERT INTO run_events (id, run_id, status, created_at) VALUES ('open', 'daily-paper-2026-12-29', 'running', '2026-12-29T21:15:00.000Z')").run();
  expect(await look('2026-12-29T23:30:00Z')).toMatchObject({ waits: true });
  expect(asked).toHaveLength(2);
  expect(await look('2026-12-30T04:00:00Z')).toMatchObject({ waits: false }); // that one was broken off
  await DB.prepare("INSERT INTO run_events (id, run_id, status, created_at) VALUES ('end', 'daily-paper-2026-12-29', 'failed', '2026-12-29T21:16:00.000Z')").run(); // the journal keeps it, and the next test shall not wait for it
});

// ---- who gave nothing ----
test('APP-305, APP-299: an outlet that refuses, sends no feed, an empty one or nothing stays out of the page without a word, and Sources says what it did, without asking anybody', async () => {
  const account = await ensureAccount(env), first = OUTLETS.find(o => o.on)!, [second, third, fourth, fifth] = OUTLETS.filter(o => o !== first) as [typeof one, typeof one, typeof one, typeof one], all = [first, second, third, fourth, fifth];
  await coin();
  const { asked, client } = answers({ [first.id]: () => new Response('<html>No</html>', { status: 403 }), [second.id]: () => new Response('<!doctype html><html><body>Please sign in</body></html>'), [third.id]: says(), [fourth.id]: () => new Response('', { status: 500 }), [fifth.id]: says(item('Ferry builders win an order', at(fifth, 'a'))) });
  const sources = async (): Promise<Record<string, [string, string | null]>> => Object.fromEntries((await headlineSources(env, all)).map(h => [h.id, [h.state, h.at]]));
  expect(new Set(Object.values(await sources()).map(([state]) => state))).toEqual(new Set(['not_asked']));
  const page = await frontPage(env, account, 'all', NOW, { outlets: all, alpaca: false, client });
  expect([page.outlets.map(o => o.id), page.edition!.lead!.headline, page.edition!.subjects]).toEqual([[fifth.id], 'Ferry builders win an order', []]);
  const calls = asked.length;
  expect(await sources()).toMatchObject({ [first.id]: ['refused', null], [second.id]: ['unreadable', null], [third.id]: ['unreadable', null], [fourth.id]: ['silent', null], [fifth.id]: ['ok', NOW] });
  expect([asked.length, Object.keys(await sources()).length]).toEqual([calls, 1 + all.length]);
  // The route has them beside the engine's own, and says nothing of what was sent.
  const body = IntelSources.parse(await (await ask('/api/intelligence/sources', { env })).json());
  expect(body.headlines.find(h => h.id === first.id)).toEqual({ id: first.id, name: first.name, state: 'refused', at: null });
  expect(JSON.stringify(body)).not.toContain('Ferry builders');
});

// ---- the page ----
const coin = (): Promise<unknown> => DB.prepare("INSERT INTO universe_members (id, universe_version, symbol, name, asset_class, grp, rank, qty_step, valid_from) VALUES ('b', 'v', 'BTC/USD', 'Bitcoin', 'crypto', 'crypto', 1, '1', '2026-01-01'), ('a', 'v', 'AAA', 'Alpha Inc.', 'us_equity', 'us', 1, '1', '2026-01-01')").run();
test('APP-305: the page is an edition of what the outlets and the evening brought, each thing once, with whose stocks it is about, and nothing of who didn\'t answer', async () => {
  const account = await ensureAccount(env);
  await coin();
  await DB.prepare("INSERT INTO watchlist_items (account_id, slot, symbol, updated_at) VALUES (?, 1, 'BTC/USD', 'x')").bind(account).run();
  await addNews(DB, [{ provider: 'alpaca', providerId: '1', kind: 'news', headline: 'Alpha opens a site', summary: '', source: 'Benzinga', author: '', url: 'https://news.example/1', imageUrl: null, publishedAt: '2026-12-29T09:00:00.000Z', updatedAt: null, symbols: ['AAA'], rawId: 'r', fetchedAt: '2026-12-29T09:30:00.000Z' }]);
  const same = 'Central bank of Norland holds rates and hints at spring cut';
  const { client } = answers({ [one.id]: says(item(same, at(one, 'a')), item('Bitcoin slips below its weekly average', at(one, 'b'))), [two.id]: says(item('Norland central bank holds rates, hints at spring cut', at(two, 'a'), 'Tue, 29 Dec 2026 11:30:00 GMT'), item('Ferry builders win an order', at(two, 'b'), 'Tue, 29 Dec 2026 10:00:00 GMT')) });
  const page = async (tab: string): Promise<News> => News.parse({ as_of: NOW, mode: 'paper', sample: false, ...await frontPage(env, account, tab, NOW, { outlets: [one, two, three], alpaca: false, client }) });
  const all = await page('all'), e = all.edition!;
  expect([e.lead!.headline, e.lead!.source, e.lead!.also, e.lead!.url, e.lead!.image, e.lead!.saved]).toEqual([same, one.name, [two.name], at(one, 'a'), null, null]);
  expect(e.yours.map(s => [s.names.map(n => [n.symbol, n.mine]), s.headline])).toEqual([[[['BTC/USD', true]], 'Bitcoin slips below its weekly average']]);
  expect(e.subjects.map(s => [s.id, [s.first, ...s.next].map(n => n.headline), s.total])).toEqual([['companies', ['Ferry builders win an order', 'Alpha opens a site'], 2]]);
  expect(all.outlets.map(o => [o.id, o.state])).toEqual([[one.id, 'ok'], [two.id, 'ok']]); expect(all.outlets.map(o => o.stories)).toEqual([2, 2]);
  expect((await page(three.id)).tab).toBe('all');
  expect(all.sections).toEqual(['names', 'economy', 'companies', 'crypto']);
  expect((await page('economy')).list.map(s => [s.headline, s.also])).toEqual([[same, [two.name]]]);
  expect((await page('names')).list.map(s => s.headline)).toEqual(['Bitcoin slips below its weekly average']);
  expect((await page('crypto')).list).toHaveLength(1);
  expect((await page(two.id)).list.map(s => s.source)).toEqual([two.name, two.name]);
  // A section that is gone is All.
  expect((await frontPage(env, account, two.id, NOW, { outlets: [one], alpaca: false, client })).tab).toBe('all');
});
// ---- what may never happen ----
test('CMP-015: nothing an outlet said is in any table, and only that it was asked is counted', async () => {
  const account = await ensureAccount(env), { client } = answers({ [one.id]: says(item(`${WORD} shares fall`, at(one, 'a'))) });
  const before = (await bindings.RAW.list()).objects.map(o => o.key);
  expect((await frontPage(env, account, 'all', NOW, { outlets: [one], alpaca: false, client })).edition!.lead!.headline).toBe(`${WORD} shares fall`);
  // The same watch that follows whole evenings (evening-size and the two rehearsals): it sees the address and the copy, and finds no table.
  expect([...new Set(await watch.found(DB))].filter(s => !s.endsWith('.asking'))).toEqual([`get ${KEPT}`, one.feed, `put ${KEPT}`, 'called feeds.outlet']);
  const { results } = await DB.prepare('SELECT provider, endpoint, status, r2_key FROM raw_fetches').all();
  expect(results).toEqual([{ provider: 'feeds', endpoint: 'feeds.outlet', status: 200, r2_key: null }]);
  expect((await bindings.RAW.list()).objects.map(o => o.key).filter(k => !before.includes(k))).toEqual([KEPT, `${KEPT}.asking`]);
});
test('CMP-015: the register says what each outlet\'s terms allow, and none is on without the Owner\'s word', () => {
  const ids = OUTLETS.map(o => o.id), covers = new Set(['navy', 'wine', 'pine', 'plum', 'slate', 'rust', 'teal', 'ink']);
  expect(new Set(ids).size).toBe(ids.length);
  for (const o of register.outlets) {
    NewsTab.parse(o.id); expect(['all', 'names', ...SUBJECTS, 'saved'], o.id).not.toContain(o.id);
    for (const link of [o.feed, o.site, o.terms.link]) expect(new URL(link).protocol, `${o.id}: ${link}`).toBe('https:');
    expect(o.hosts.some(h => new URL(o.site).hostname.endsWith(h)), o.id).toBe(true);
    expect([covers.has(o.cover), o.initials.length <= 3, ['yes', 'no'].includes(o.ai)], o.id).toEqual([true, true, true]);
    for (const t of [o.terms, o.machine]) expect([t.say.length > 20, new URL(t.link).protocol, /^\d{4}-\d\d-\d\d$/.test(t.read_on), t.read === 'at the outlet' || ('quoted_by' in t && String(t.quoted_by).startsWith('https://'))], `${o.id}: ${t.say}`).toEqual([true, 'https:', true, true]);
    if (o.on) expect(o.owner_yes, `${o.id} is on`).toMatch(/^\d{4}-\d\d-\d\d$/);
    if (/personal/i.test(o.terms.say)) expect(o.readers, `${o.id} is for a person's own use`).toBe('one');
    expect(['one', 'any'], o.id).toContain(o.readers);
    if (o.ai === 'yes') expect(o.machine.read, `${o.id} may be read by a machine`).toBe('at the outlet');
  }
  // CoinDesk waits for its own permission in writing. The six whose general terms speak against automatic reading are on by a word given in the knowledge of that.
  expect(OUTLETS.filter(o => o.on).map(o => o.id)).toEqual(['bbc', 'nyt', 'guardian', 'wsj', 'marketwatch', 'fortune', 'nikkei']);
  expect(register.outlets.filter(o => o.owner_yes === '2027-01-02').map(o => o.id)).toEqual(['bbc', 'nyt', 'guardian', 'wsj', 'marketwatch', 'fortune']);
  // The sample has outlets of its own, with no real one's name.
  expect(demoOutlets.filter(d => OUTLETS.some(o => o.id === d.id || o.name === d.name))).toEqual([]);
  expect(demoSections).toHaveLength(5 + SUBJECTS.length + demoOutlets.length);
});
