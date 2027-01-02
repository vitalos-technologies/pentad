// APP-309, APP-305: Pentad's own articles on Market news and on a stock's page: what is published, the newest first, and nothing of it while the newsroom is off. Every article is invented.
import { env as bindings } from 'cloudflare:workers';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { Asset, News } from '@pentad/shared/schemas';
import config from '../../../config/intelligence.json';
import { frontPage } from '../src/news/front-page.ts';
import { ensureAccount } from '../src/storage/account.ts';
import { ask, makeEnv, serveKeys, story, without } from './helpers.ts';
import { subjectOf } from '../src/intel/official/notices.ts';
import { addNotices } from '../src/intel/official/store.ts';

const DB = bindings.DB, env = makeEnv({ DATA_SOURCE: 'recorded' }), at = (day: number, clock = '12:00'): string => `2031-03-${String(day).padStart(2, '0')}T${clock}:00.000Z`;
/** An article as the newsroom leaves it, and the chief editor's word on it. */
const publish = (id: string, when: string, names: string[] = []): Promise<unknown> => DB.batch([
  DB.prepare("INSERT INTO intel_news_articles (id, kind, subject, london_date, title, standfirst, body, graphics, names, sources, significance, written_at, model, editor_model, prompt_version, rewritten, cost_micro_usd) VALUES (?1, 'notice', ?1, ?2, 'Title of ' || ?1, 's', '{\"paragraphs\":[]}', '[]', ?3, '[]', 50, ?4, 'm', 'm', 'v', 0, 1)").bind(id, when.slice(0, 10), JSON.stringify(names), when),
  DB.prepare("INSERT INTO intel_news_decisions (article_id, edition, verdict, place, layer, why, decided_at) VALUES (?1, ?2, 'published', 1, 'chief editor', NULL, ?2)").bind(id, when),
]);
const page = async (tab: string, now: string): Promise<News> => News.parse({ as_of: now, mode: 'paper', sample: false, ...await frontPage(env, await ensureAccount(env), tab, now, { outlets: [], alpaca: false }) });
const ids = (p: News): string[] => p.pentad.map(a => a.id);
const stockNews = async (now: string): Promise<unknown[]> => { vi.setSystemTime(Date.parse(now)); return Asset.parse(await (await ask('/api/assets/NWP', { env })).json()).news.map(n => [n.headline, n.source, n.url, n.page]); };

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: Date.parse(at(1)) }); serveKeys(); config.on.newsroom = true;
  for (const t of ['intel_news_articles', 'intel_news_decisions', 'intel_news_notes', 'intel_notices', 'intel_fetches', 'intel_news_drops', 'intel_macro']) await without(DB, t, '1');
  await DB.batch(['news_items', 'news_symbols', 'universe_members'].map(t => DB.prepare(`DELETE FROM ${t}`)));
  await DB.prepare("INSERT INTO universe_members (id, universe_version, symbol, name, asset_class, grp, rank, qty_step, valid_from) VALUES ('nwp', 'v', 'NWP', 'Alpha Inc.', 'us_equity', 'us', 1, '1', '2026-01-01')").run();
});
afterEach(() => { vi.useRealTimers(); config.on.newsroom = false; });

test('APP-309: with no published article there is no block and no section, and its address is All', async () => {
  for (const tab of ['all', 'pentad', 'names']) { const p = await page(tab, at(1)); expect([p.tab, p.pentad, p.sections]).toEqual([tab === 'pentad' ? 'all' : tab, [], ['names']]); }
});
test('APP-309: one article stands in the block and in its section, and never as the big story, not even when it is the newest and there is nothing else', async () => {
  await publish('one', at(2, '11:59'), ['NWP']);
  const alone = await page('all', at(2)), section = await page('pentad', at(2)), other = await page('names', at(2));
  expect([ids(alone), alone.sections, alone.edition]).toEqual([['one'], ['names', 'pentad'], { lead: null, top: [], yours: [], latest: [], outlets: [] }]);
  expect([section.tab, ids(section), section.edition, section.list]).toEqual(['pentad', ['one'], null, []]);
  expect([ids(other), other.sections]).toEqual([[], ['names', 'pentad']]); // the way there is in every section
  await story(DB, ['NWP'], 'Alpha opens a site', at(2, '09:00'));
  expect((await page('all', at(2))).edition!.lead!.headline).toBe('Alpha opens a site');
});
test('APP-309: a stock that an article names has it in its news, once and marked, for as long as other news stands there', async () => {
  await publish('one', at(2, '11:59'), ['NWP']);
  await story(DB, ['NWP'], 'Alpha opens a site', at(2, '09:00'));
  expect(await stockNews(at(2))).toEqual([['Title of one', 'Pentad', null, '/news/one'], ['Alpha opens a site', 'benzinga', expect.stringMatching(/^https:/), null]]);
  for (const k of [10, 20, 30, 40]) await story(DB, ['NWP'], `Alpha ${'news '.repeat(k / 10)}${k}`, at(2, `13:${k}`));
  await publish('another', at(2, '13:15'), ['NWP']);
  const now = await stockNews(at(2, '14:00')) as string[][];
  expect(now.map(([, source]) => source)).toEqual(['benzinga', 'benzinga', 'benzinga', 'Pentad']);
  expect(now[3]![0]).toBe('Title of another');
  expect(await stockNews(at(6))).toEqual([]);
});
test('APP-309: three at most in the block, the newest first; a withdrawn one is in no list, and the next takes its place', async () => {
  await publish('before', at(6));
  for (const [k, id] of ['first', 'second', 'third'].entries()) await publish(id, at(7, `0${k + 7}:30`), id === 'third' ? ['NWP'] : []);
  expect(ids(await page('all', at(7)))).toEqual(['third', 'second', 'first']);
  await DB.prepare("INSERT INTO intel_news_notes (id, article_id, state, text, record, noted_at) VALUES ('n', 'third', 'withdrawn', 'Changed.', 'r', ?)").bind(at(7, '13:00')).run();
  expect([ids(await page('all', at(7, '14:00'))), ids(await page('pentad', at(7, '14:00')))]).toEqual([['second', 'first', 'before'], ['second', 'first', 'before']]);
  expect(await stockNews(at(7, '14:00'))).toEqual([]);
});
test('APP-309: its section has the 30 newest', async () => {
  for (let k = 10; k < 42; k++) await publish(`n${k}`, at(8, `10:${k}`));
  const all = ids(await page('pentad', at(8)));
  expect([all.length, all[0], all.at(-1)]).toEqual([30, 'n41', 'n12']);
  expect(ids(await page('all', at(8)))).toEqual(['n41', 'n40', 'n39']);
});
test('APP-309: while the newsroom is off nothing says that there are articles, whatever was published before', async () => {
  await publish('one', at(8, '11:59'), ['NWP']);
  expect(ids(await page('all', at(8)))).toEqual(['one']);
  config.on.newsroom = false;
  for (const tab of ['all', 'pentad']) { const p = await page(tab, at(8)); expect([p.tab, p.pentad, p.sections]).toEqual(['all', [], ['names']]); expect(JSON.stringify(p)).not.toMatch(/Pentad|\/news\/|Title of/); }
  expect(JSON.stringify(await stockNews(at(8)))).not.toMatch(/Pentad|\/news\//);
});

// ---------- an official record and its article (INT-086) ----------
const url = (n: number): string => `https://www.fda.gov/news/${n}`;
const noticed = (n: number, title: string, when: string, summary: string | null = null): Promise<number> => addNotices(DB, [{ id: `n${n}-${when}`, source: 'fda', url: url(n), title, summary, at: when, fetchedAt: when }]);
/** An article about that notice, and what the chief editor said of it: null when it came out. */
const about = (id: string, n: number, when: string, dropped: string | null = null): Promise<unknown> => DB.batch([
  DB.prepare("INSERT INTO intel_news_articles (id, kind, subject, london_date, title, standfirst, body, graphics, names, sources, significance, written_at, model, editor_model, prompt_version, rewritten, cost_micro_usd) VALUES (?1, 'notice', ?2, ?3, 'T', 's', '{\"paragraphs\":[]}', '[]', '[]', '[]', 50, ?4, 'm', 'm', 'v', 0, 0)").bind(id, subjectOf({ source: 'fda', url: url(n) }), when.slice(0, 10), when),
  DB.prepare("INSERT INTO intel_news_decisions (article_id, edition, verdict, place, layer, why, decided_at) VALUES (?1, ?2, ?3, ?4, 'chief editor', ?5, ?2)").bind(id, when, dropped ? 'dropped' : 'published', dropped ? null : 1, dropped),
]);
const refuse = (id: string, n: number, when: string, layer: string, reasons: unknown[]): Promise<unknown> => DB.prepare("INSERT INTO intel_news_drops (id, kind, subject, london_date, layer, reasons, draft, dropped_at, model, prompt_version, cost_micro_usd) VALUES (?1, 'notice', ?2, ?3, ?4, ?5, 'DRAFT', ?6, 'm', 'v', 0)").bind(id, subjectOf({ source: 'fda', url: url(n) }), when.slice(0, 10), layer, JSON.stringify(reasons), when).run();
const lines = (p: News): string[] => p.official.records.map(r => r.title);

test('INT-086: an official record stands on the front page at once, and goes from there when its article comes, and is back when that is withdrawn; in its own section it stays', async () => {
  await noticed(1, 'FDA Approves a First Test for the Sleep of Nurses', at(9, '11:00')); await noticed(2, 'FDA Approves a Second Test for the Sleep of Nurses', at(9, '11:30'));
  const first = await page('all', at(9));
  expect([lines(first), first.sections, first.pentad]).toEqual([['FDA Approves a Second Test for the Sleep of Nurses', 'FDA Approves a First Test for the Sleep of Nurses'], ['names', 'official'], []]);
  expect(first.official.records[0]).toEqual({ id: expect.any(String), office: 'Food and Drug Administration', title: 'FDA Approves a Second Test for the Sleep of Nurses', url: url(2), at: at(9, '11:30'), changed: false, names: [], untitled: false, refused: null });
  expect(first.official).toMatchObject({ week: null, kept_out: null, credits: [{ text: 'Source: US Food and Drug Administration' }] });
  await about('one', 1, at(9, '12:30'));
  const then = await page('all', at(9, '13:00')), section = await page('official', at(9, '13:00'));
  expect([lines(then), ids(then)]).toEqual([['FDA Approves a Second Test for the Sleep of Nurses'], ['one']]);
  expect([section.tab, lines(section), section.pentad, section.edition, section.list]).toEqual(['official', ['FDA Approves a Second Test for the Sleep of Nurses', 'FDA Approves a First Test for the Sleep of Nurses'], [], null, []]);
  expect((await page('pentad', at(9, '13:00'))).official.records).toEqual([]);
  await DB.prepare("INSERT INTO intel_news_notes (id, article_id, state, text, record, noted_at) VALUES ('back', 'one', 'withdrawn', 'Changed.', 'r', ?)").bind(at(9, '13:30')).run();
  const back = await page('all', at(9, '14:00')); // its article is gone, so the record stands there again
  expect([lines(back).length, ids(back)]).toEqual([2, []]);
});
test('INT-086: a refused article leaves its record where it stood, with who refused it and why, and its section counts them by layer', async () => {
  for (const [n, word] of ['Skin', 'Liver', 'Heart', 'Lungs'].entries()) await noticed(n, `FDA Approves a New Test for the ${word}`, at(10, `1${n}:00`));
  await noticed(8, 'FDA Accuses Former Chief Executive of Orbit Example of Fraud', at(10, '10:30'), 'The agency said that the former chief executive of Orbit Example misled it over a drug.');
  await refuse('a', 0, at(10, '14:30'), 'code', [{ layer: 'code', where: '1', why: 'a figure that its facts do not have', word: '7%' }]);
  await refuse('b', 1, at(10, '14:31'), 'fact editor', [{ layer: 'fact editor', where: '2', why: 'an editor says no', word: 'misleading' }, { layer: 'standards editor', where: 'title', why: 'an editor says no', word: 'it is fair' }]);
  await about('c', 2, at(10, '14:32'), 'it is not fair');
  const all = await page('all', at(10, '15:00')), own = await page('official', at(10, '15:00'));
  expect([lines(all).length, all.official.records.every(r => r.refused === null), all.pentad]).toEqual([4, true, []]);
  expect(own.official.records.map(r => r.refused)).toEqual([null, 'No article. The chief editor: it is not fair.', 'No article. The fact editor: misleading.', null, 'No article. Our code: a figure that its facts do not have.']);
  expect(own.official.week).toEqual({ articles: 0, refused: expect.arrayContaining([{ by: 'Our code', count: 1 }, { by: 'The fact editor', count: 1 }, { by: 'The chief editor', count: 1 }]) });
  expect([own.official.records[3]!.title, own.official.kept_out]).toEqual(['The Food and Drug Administration has published a notice that Pentad doesn\u2019t show.', 0]);
  expect(JSON.stringify([all, own])).not.toMatch(/Accuses|DRAFT|7%/);
});
test('INT-086: while the newsroom is off the records stand there all the same, and nothing says that there was an article', async () => {
  await noticed(1, 'FDA Approves a First Test for the Sleep of Nurses', at(15, '11:00')); await about('one', 1, at(15, '11:30'));
  expect(lines(await page('all', at(15)))).toEqual([]);
  config.on.newsroom = false;
  const [all, own] = [await page('all', at(15)), await page('official', at(15))];
  expect([lines(all), lines(own), own.official.records[0]!.refused, own.official.week, own.pentad]).toEqual([['FDA Approves a First Test for the Sleep of Nurses'], ['FDA Approves a First Test for the Sleep of Nurses'], null, null, []]);
});
