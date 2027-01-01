// INT-062: Alpaca's articles about one name, from what the evening runs stored, for the Owner's screen and for nothing else. Every headline is invented.
import './all-on.ts';
import { env as bindings } from 'cloudflare:workers';
import { beforeEach, describe, expect, test } from 'vitest';
import { AssetIntelligence } from '@pentad/shared/schemas';
import register from '../../../../config/intel-sources.json';
import { fakeModel } from '../../src/agents/fake-model.ts';
import { NEWS_IS_USED } from '../../src/agents/outlets.ts';
import { analystJob } from '../../src/intel/analyst/job-analyst.ts';
import { readAsset } from '../../src/intel/answers.ts';
import { readingsJob } from '../../src/intel/job-readings.ts';
import { ProviderClient } from '../../src/providers/client.ts';
import { fakeProviders } from '../../src/providers/fake.ts';
import { news } from '../../src/run/collect.ts';
import { markNews, newsSince, recordJob } from '../../src/run/record.ts';
import { newsAskedAsOf } from '../../src/storage/articles.ts';
import { makeEnv } from '../helpers.ts';
import { migrate } from '../migrate.ts';
import { ago as before, event, member, put, story } from './rows.ts';

const LAST = '2026-12-29T21:16:00.000Z', NOW = '2026-12-30T14:20:00.000Z', NAMES = ['AAA', 'BBB', 'CCC', 'DDD', 'EEE', 'FFF', 'ORBT/USD'];
/** So many hours before the last evening asked. */
const ago = (hours: number): string => before(hours, LAST);
const db = bindings.DB, env = makeEnv({ DATA_SOURCE: 'live', DB: db });
/** What a run wrote of itself can't be deleted, so each test has an account of its own. */
let account = '', n = 0;
beforeEach(async () => {
  account = `acc${++n}`;
  await db.batch(['universe_members', 'raw_fetches', 'news_items', 'news_symbols'].map(t => db.prepare(`DELETE FROM ${t}`)));
  await put(db, 'universe_members', ...NAMES.map(s => member(s, `${s} Inc.`, 'Energy')));
});

interface Item { id: number; at: string; headline?: string; symbols?: string[]; source?: string }
interface How { of?: string; names?: string[]; version?: string; whole?: boolean; /** Names whose news did not all come. */ left?: string[]; /** As before RULES 8: the step's own row alone. */ old?: boolean; on?: D1Database }
/** The evening run's own step: it asks Alpaca for each name from where the last good one left off, stores what comes, and writes what it did. Gives from when it asked for the first name. */
async function evening(at: string, items: readonly Item[], { of = account, names = NAMES, version = 'v', whole = true, left = [], old = false, on = db }: How = {}): Promise<string> {
  let clock = Date.parse(at);
  const runId = `daily-${of}-${at.slice(0, 10)}`, now = clock, asks = await newsSince(on, of, runId, names, now);
  const page = items.filter(i => i.at <= at).map(({ id, at: written, headline = 'AAA and its neighbours', symbols = ['AAA'], source = 'benzinga' }) => ({ id, headline, author: 'A', created_at: written, updated_at: written, summary: '', content: '', url: `https://news.example/${id}`, images: [], symbols: symbols.map(s => s.replace('/', '')), source }));
  const client = new ProviderClient(makeEnv({ DB: on }), { clock: { now: () => clock, sleep: async ms => { clock += ms; } }, transport: fakeProviders({ 'alpaca.news': () => Response.json({ news: page, next_page_token: whole ? null : 'more' }) }) });
  const got = await news({ db: on, client, now: () => now }, asks, names), missing = [...new Set([...got.value.left, ...left])], finished = new Date(now + 60_000).toISOString();
  await put(on, 'runs', { id: runId, account_id: of, london_date: at.slice(0, 10), universe_version: version, rules_hash: 'r', prompt_version: 'p', created_at: at });
  await recordJob(on, { id: `${runId}:news`, runId, step: 'news', startedAt: at, finishedAt: finished, ok: old || !missing.length, items: got.items, dropped: got.dropped, costMicroUsd: 0, note: got.note });
  if (!old) await markNews(on, runId, { of: names.length, left: missing, refused: got.value.refused, begun: at, at: finished });
  return asks.find(a => a.names.includes(names[0]!))!.since;
}
/** So many evenings, the last of them the one before NOW, each with the same items to give. */
const evenings = async (days: number, items: readonly Item[], how: How = {}): Promise<void> => { for (let k = days - 1; k >= 0; k--) await evening(ago(24 * k), items, how); };
const articles = async (symbol = 'AAA', now = NOW, of: string | null = account): Promise<AssetIntelligence['articles']> => AssetIntelligence.parse(await readAsset(env, of, { symbol }, now)).articles;

describe('the count on the screen', () => {
  test('different articles in 24 hours and in three days, the usual day, the newest, and the kinds of event in the headlines', async () => {
    const daily = Array.from({ length: 12 }, (_, k): Item[] => [{ id: 100 + k, at: ago(24 * k + 30) }, { id: 200 + k, at: ago(24 * k + 40), symbols: ['BBB', 'AAA'] }]).flat();
    await evenings(12, [...daily, { id: 1, at: ago(2), headline: 'AAA raises full-year forecast' }, { id: 2, at: ago(3), headline: 'AAA recalls 40,000 heaters', symbols: NAMES.slice(0, 6) }, { id: 3, at: ago(50), headline: 'AAA wins $400 million Navy contract', symbols: ['AAA', 'BBB'] }, { id: 4, at: ago(4), source: 'another wire' }]);
    // Of the market's six names each has the article, and none of them the recall.
    expect(await articles()).toEqual({ day: 2, three_days: 7, since: null, until: LAST, usual: 2, newest_at: ago(2), events: ['guidance_up', 'contract'] });
    expect(await articles('FFF')).toEqual({ day: 1, three_days: 1, since: null, until: LAST, usual: 0, newest_at: ago(3), events: [] });
  });

  test('an article that was changed counts once, as it stands now, and for the names it has now', async () => {
    await evening(ago(24), [{ id: 1, at: ago(26), headline: 'AAA recalls 40,000 heaters', symbols: ['AAA', 'BBB'] }]);
    await evening(LAST, [{ id: 1, at: ago(26), headline: 'AAA raises full-year forecast' }, { id: 1, at: ago(26), headline: 'AAA raises full-year forecast' }]);
    expect(await db.prepare('SELECT COUNT(*) AS n FROM news_items').first('n')).toBe(2);
    expect(await articles()).toMatchObject({ day: 0, three_days: 1, events: ['guidance_up'] });
    expect(await articles('BBB')).toMatchObject({ day: 0, three_days: 0, newest_at: null, events: [] });
  });

  test('what nobody knows is null and not zero: no run, a run of another account, news that was not whole, and a day without a run', async () => {
    const unknown = { day: null, three_days: null, since: null, until: null, usual: null, newest_at: null, events: [] }, one = [{ id: 1, at: ago(2) }];
    await evenings(2, one, { of: 'somebody else' });
    expect([await articles(), await articles('AAA', NOW, null)]).toEqual([unknown, unknown]);
    await evening(ago(24), one);
    expect(await articles()).toEqual({ ...unknown, until: ago(24) });
    await evening(LAST, one, { whole: false });
    expect(await articles()).toEqual({ ...unknown, until: ago(24) });
    expect(await articles('AAA', ago(1))).toMatchObject({ day: 0, three_days: 0, until: ago(24) });
  });

  test('a name that joined the list later is known from then on, one that is only held from when it was researched, and a coin not where no coin had a word', async () => {
    await put(db, 'universe_members', member('NEW', 'New Inc.', 'Energy', { id: 'n', universe_version: 'w' }), member('OLD', 'Old Inc.', 'Energy', { id: 'o', universe_version: 'u' }));
    await evenings(3, [{ id: 1, at: ago(5), symbols: ['NEW', 'OLD'] }], { names: [...NAMES, 'NEW', 'OLD'] });
    expect([(await articles('NEW')).day, (await articles('OLD')).day, (await articles('ORBT/USD')).day]).toEqual([null, null, null]);
    await put(db, 'verdicts', { id: `vd${account}`, run_id: `daily-${account}-2026-12-29`, symbol: 'OLD', check_name: 'sentiment', signal: 'none', label: 'x', created_at: LAST });
    await evening(before(0, NOW), [{ id: 2, at: ago(-3), symbols: ['ORBT/USD', 'NEW'] }], { names: [...NAMES, 'NEW', 'OLD'], version: 'w' });
    const later = before(-1, NOW);
    expect(await articles('NEW', later)).toMatchObject({ day: null, three_days: 1, since: ago(1), until: NOW });
    expect(await articles('OLD', LAST.replace(':16:', ':20:'))).toMatchObject({ day: 1, three_days: 1, since: ago(25) });
  });

  test('an answer of an earlier moment knows nothing of what came after it', async () => {
    await evening(ago(48), [{ id: 1, at: ago(50) }]);
    const then = await articles('AAA', ago(40));
    expect(then).toMatchObject({ day: 1, three_days: 1, until: ago(48) });
    await evening(ago(24), [{ id: 1, at: ago(50), headline: 'AAA raises full-year forecast' }, { id: 2, at: ago(49) }]);
    await evening(LAST, [{ id: 3, at: ago(41) }]);
    expect(await articles('AAA', ago(40))).toEqual(then);
  });

  test('each stretch begins where the run itself began to ask', async () => {
    const began = [await evening(ago(24 * 20), []), await evening(ago(24 * 19), []), await evening(ago(24 * 8), []), await evening(ago(24 * 7), [], { whole: false }), await evening(LAST, [])];
    expect((await newsAskedAsOf(db, account, 'AAA', NOW)).map(s => s.from).sort()).toEqual(began.filter((_, k) => k !== 3));
  });

  test('a name whose news did not all come is not known that evening, and the next one goes back for it alone (RULES 8)', async () => {
    const one: Item[] = [{ id: 1, at: ago(30), symbols: ['AAA', 'BBB'] }];
    await evening(ago(48), []);
    await evening(ago(24), one, { left: ['AAA'] });
    expect([await articles('AAA', ago(20)), await articles('BBB', ago(20))]).toMatchObject([{ day: null, until: ago(48) }, { day: 1, three_days: 1, until: ago(24) }]);
    const from = await evening(LAST, one);
    expect([from, (await newsAskedAsOf(db, account, 'AAA', NOW)).map(s => s.from), (await newsAskedAsOf(db, account, 'BBB', NOW)).map(s => s.from)]).toEqual([ago(49), [ago(48 + 72), ago(49)], [ago(48 + 72), ago(49), ago(25)]]);
    expect(await articles()).toMatchObject({ day: 0, three_days: 1, until: LAST });
  });

  test('evenings from before RULES 8 count by the row of their step', async () => {
    await evenings(3, [{ id: 1, at: ago(5) }], { old: true });
    expect(await articles()).toMatchObject({ day: 1, three_days: 1, until: LAST });
    await evening(before(0, NOW), [], { old: true, whole: false });
    expect(await articles('AAA', before(-1, NOW))).toMatchObject({ until: LAST });
  });
});

describe('it goes to nobody but the Owner', () => {
  const files = import.meta.glob<string>('../../src/**/*.ts', { query: '?raw', import: 'default', eager: true }), code = new Map(Object.entries(files).map(([name, text]) => [name.replace('../../src/', ''), text]));
  const core = Object.entries(import.meta.glob<string>('../../../../packages/core/src/**/*.ts', { query: '?raw', import: 'default', eager: true }));
  const at = (from: string, to: string): string => new URL(to, `https://x/${from}`).pathname.slice(1);
  const uses = (file: string): string[] => [...code.get(file)!.matchAll(/(?:from|import)\s*\(?\s*'([^']+)'/g)].map(m => (m[1]!.startsWith('.') ? at(file, m[1]!) : m[1]!));

  test('the register says that no AI gets it, and only the answer of the one screen counts it', () => {
    expect(register.sources.find(s => s.id === 'alpaca_news')).toMatchObject({ ai: 'no' });
    const counts = (...what: string[]): string[] => [...code.keys()].filter(f => uses(f).some(u => what.includes(u))).sort();
    expect(counts('storage/articles.ts', '@pentad/core/intel/articles')).toEqual(['intel/answers.ts', 'storage/articles.ts']);
    expect([core.length > 20, core.filter(([name, text]) => !name.endsWith('/intel/articles.ts') && /articles\.ts'|intel\/articles'|countArticles/.test(text)).map(([name]) => name)]).toEqual([true, []]);
    expect(counts('intel/answers.ts')).toEqual(['routes/intelligence.ts']);
    expect(counts('routes/intelligence.ts')).toEqual(['index.ts']);
    // Nor does any other part of the engine read the stored news by itself.
    expect([...code].filter(([name, text]) => name.startsWith('intel/') && /\bnews_(?:items|symbols)\b|storage\/news\.ts|read-news/.test(text)).map(([name]) => name)).toEqual([]);
  });

  test('the screen says "No AI reads them": once the evening run gives news to a model again, that sentence has to go', () => {
    expect(NEWS_IS_USED).toBe(false);
  });

  test('the readings, risks and opportunities and what the analyst is given are the same with and without it', async () => {
    const sides = [bindings.SEEDED, bindings.EMPTY], seen: unknown[] = [];
    for (const [k, side] of sides.entries()) {
      await migrate(side, bindings.TEST_MIGRATIONS);
      await put(side, 'universe_members', ...NAMES.map((s, r) => member(s, `${s} Inc.`, 'Energy', { rank: r })));
      await put(side, 'intel_stories', ...Array.from({ length: 6 }, (_, i) => story('AAA', i + 1, { id: `s${i}`, event_type: 'guidance_up', direction: 1, articles: 5, sites: 4, best_standing: 2 })));
      await put(side, 'intel_events', event('AAA', 'contract', 1, 5, { id: 'e1', ref: 'e1' }));
      if (k === 0) await evening(LAST, Array.from({ length: 40 }, (_, i) => ({ id: i, at: ago(i / 2), headline: 'AAA files for Chapter 11' })), { on: side });
      const sheets: string[] = [], all = async (table: string, but: string): Promise<unknown[]> => (await side.prepare(`SELECT * FROM ${table} ORDER BY subject, ${but}`).all()).results.map(r => Object.entries(r).filter(([column]) => !['id', 'created_at'].includes(column)));
      await readingsJob({ DB: side }, NOW);
      await analystJob({ DB: side, RAW: bindings.RAW, DATA_SOURCE: 'live' }, NOW, { models: { research: 'claude-haiku-5-5', manager: 'claude-sonnet-5-6' }, clock: { now: () => 0, sleep: () => Promise.resolve() }, model: fakeModel((sheet, request) => { sheets.push(JSON.stringify({ sheet, request }).replace(/<(\/?)sheet-[0-9a-f]+>/g, '<$1sheet>')); return {}; }) });
      seen.push({ readings: await all('intel_readings', 'reading'), findings: await all('intel_findings', 'kind'), sheets });
    }
    const [withIt, without] = seen as { readings: unknown[]; findings: unknown[]; sheets: unknown[] }[];
    expect([withIt!.readings.length > 20, withIt!.sheets.length > 0]).toEqual([true, true]);
    expect(withIt).toEqual(without);
    expect(JSON.stringify(withIt)).not.toMatch(/Chapter 11|benzinga/i);
    // The rows were there to be seen.
    expect(AssetIntelligence.parse(await readAsset({ ...env, DB: bindings.SEEDED }, account, { symbol: 'AAA' }, NOW)).articles).toMatchObject({ day: 40, three_days: 40, events: ['bankruptcy'] });
  });
});
