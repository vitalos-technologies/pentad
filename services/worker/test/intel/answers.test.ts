// Screens 68 to 75 from stored rows (docs/36-intelligence.md section 8): INT-011, 012, 030, 031, 060. Every row is invented.
import { env as bindings } from 'cloudflare:workers';
import { beforeAll, describe, expect, test } from 'vitest';
import { AssetIntelligence, IntelCrypto, IntelFeed, IntelFindings, IntelReport, IntelScorecard, IntelSectors, IntelSources, Intelligence, READINGS, type FeedItem } from '@pentad/shared/schemas';
import measured from '../../../../config/intel-matching.json';
import settings from '../../../../config/intelligence.json';
import { readAsset, readCrypto, readFeed, readFindings, readIntelligence, readReport, readScorecard, readSectors, readSources } from '../../src/intel/answers.ts';
import { ensureAccount } from '../../src/storage/account.ts';
import { makeEnv } from '../helpers.ts';
import { migrate } from '../migrate.ts';
import { NOW, ago, bar, event, finding, macro, member, put, reading, report, snapshot, story, trade, tried } from './rows.ts';

/** What the engine itself knows of its sources. How the News page's own stand is added by the route (news-outlets.test.ts). */
const Sources = IntelSources.omit({ headlines: true });

const TODAY = NOW.slice(0, 10), on = (DB: D1Database): ReturnType<typeof makeEnv> => makeEnv({ DATA_SOURCE: 'live', DB });
const lines = (items: readonly FeedItem[]): string[] => items.map(i => i.line);

describe('the first day: nothing is stored yet, or only the sources were asked', () => {
  const env = on(bindings.EMPTY);
  beforeAll(async () => { await migrate(bindings.EMPTY, bindings.TEST_MIGRATIONS); });

  test('every route has an answer that says so, and no figure in it is a zero that means nothing', async () => {
    const front = Intelligence.parse(await readIntelligence(env, null, NOW));
    expect(front).toMatchObject({ sample: false, state: { sources_ok: 0, sources: 8, sources_off: 8, last_at: null, looked_at: null, covered: 0, names: 0, stories_24h: 0 }, brief: null, moved: [], risks: [], opportunities: [], sectors: [], feed: [], next: null });
    expect(front.market).toEqual([{ reading: 'overall', value: null, level: null, direction: null, freshness: 'unavailable', why: 'Nothing has been worked out yet.', at: null, parts: [] }]);
    expect(IntelFeed.parse(await readFeed(env, null, {}, NOW))).toMatchObject({ items: [], next: null });
    expect(await readAsset(env, null, { symbol: 'NOVA' }, NOW)).toBeNull();
    expect(IntelSectors.parse(await readSectors(env, null, NOW)).sectors).toEqual([]);
    expect(IntelCrypto.parse(await readCrypto(env, null, NOW))).toMatchObject({ mood: null, coins: [], feed: [], market: [{ value: null }] });
    expect(IntelFindings.parse(await readFindings(env, null, NOW))).toMatchObject({ looked_at: null, risks: [], opportunities: [], exposure: null });
    expect(IntelScorecard.parse(await readScorecard(env, null, NOW))).toMatchObject({ runs: true, kept_back: true, days: 0, began_on: null, a: null, b: null, line: [], differ: [] });
    expect(await readReport(env, null, { id: 'none' }, NOW)).toBeNull();
    const { sources, matching, spend } = Sources.parse(await readSources(env, null, NOW));
    expect(sources.length).toBeGreaterThan(5);
    expect(sources.every(s => s.state === (s.id.startsWith('alpaca_') ? 'evening' : 'off') && s.last_ok_at === null && s.good_share_pct === null)).toBe(true);
    expect([matching!.aside_24h, spend.today_micro_usd, spend.month_micro_usd]).toEqual([0, 0, 0]);
    expect(matching!.precision_pct).toBe(measured.precision_pct);
  });
});

describe('a small database, every line of it known', () => {
  const env = on(bindings.SEEDED), db = bindings.SEEDED;
  let account = '';
  beforeAll(async () => {
    await migrate(db, bindings.TEST_MIGRATIONS);
    account = await ensureAccount(env);
    await put(db, 'universe_members', ...['NOVA', 'MERI', 'LUMA', 'KITE'].map(s => member(s, `${s} Inc.`, s === 'KITE' ? 'Energy' : 'Technology')), member('ORBT/USD', 'Orbit', null), member('GONE', 'Gone Inc.', 'Energy', { valid_to: '2026-11-01' }), member('BARE', 'Bare Inc.', 'Energy'));
    await put(db, 'equity_snapshots', snapshot(account, { NOVA: 700_000, 'ORBT/USD': 300_000 }));
    await put(db, 'intel_stories',
      story('NOVA', 2, { event_type: 'lawsuit', direction: -1, articles: 9, sites: 6, lead_url: 'http://www.reuters.example/a?b=1', lead_site: 'reuters.example' }), story('KITE', 3, { sites: 4, lead_site: 'one.example' }),
      story('NOVA', 4), story('LUMA', 5, { event_type: 'contract', direction: 1 }), story('NOVA', 30, { event_type: 'launch', sites: 2, lead_site: 'two.example' }));
    await put(db, 'intel_events', event('NOVA', 'departure', -1, 5, { detail: 'Change of chief financial officer' }), event('NOVA', 'lawsuit', -1, 2, { standing: 'reported', source: 'gdelt' }), event('NOVA', 'earnings', 1, 24 * 9, { announced_at: '2026-12-21T12:00:00.000Z' }));
    // One form in three lines, one of them held separately; a planned sale; an award.
    await put(db, 'intel_insiders', ...['1000', '500', '500'].map((qty, k) => trade('NOVA', 'buy', qty, 40_000_000, 26, { id: `buy-${k}`, accession: 'one', held_after: ['11000', '11500', '12000'][k]! })),
      trade('NOVA', 'sale', '4000', 5_000_000, 50, { role: 'director', planned: 1, person: 'Ottoline Reyes', person_key: 'p2' }), trade('NOVA', 'award', '900', null, 60), trade('KITE', 'sale', '1234.5', null, 7, { role: 'owner' }));
    await put(db, 'intel_readings', reading('NOVA', 'overall', 40, 24 * 5), reading('NOVA', 'overall', 8, 24 * 3.5), reading('NOVA', 'overall', -32, 2, { id: 'now', direction: 'deteriorating', evidence: '[{"kind":"story","id":"x"}]' }), reading('NOVA', 'news', null, 2),
      reading('MERI', 'overall', 30, 24 * 4), reading('MERI', 'overall', 52, 30, { freshness: 'live' }), reading('KITE', 'overall', -10, 24 * 4), reading('KITE', 'overall', -20, 3), reading('LUMA', 'overall', null, 3),
      reading('sector:Technology', 'sector', 21, 3), reading('NOVA', 'macro', 6, 3, { level: 'high', parts: '[{"label":"Interest rates","value":"US inflation, due 12 Jan: touches it clearly (inferred)"}]', evidence: '[{"kind":"macro","id":"cpi"}]' }), reading('market', 'momentum', 1.2, 1), reading('market', 'overall', 12, 1));
    await put(db, 'intel_findings', finding('risk', 'NOVA', 'high', 5, { id: 'risk-nova' }, { evidence: [{ kind: 'insider', id: 'buy-2' }, { kind: 'reading', id: 'now' }, { kind: 'reading', id: 'NOVA:overall' }, { kind: 'macro', id: 'cpi' }, { kind: 'bar', id: '2026-12-29' }] }), finding('risk', 'KITE', 'critical', 4), finding('opportunity', 'sector:Technology', 'opportunity', 3), finding('risk', 'LUMA', 'high', 90, { closed_at: ago(50), closed_why: 'No longer so for a day.' }));
    await put(db, 'intel_macro', macro('us_cpi', 'US inflation', 'out', 24 * 30, { value: '2.7', unit: 'percent in 12 months', period: '2026-11' }), macro('us_cpi', 'US inflation', 'due', -72, { id: 'cpi' }),
      // The month before came with it, a day that was moved stands in the older answer, and yields come every day.
      macro('us_cpi', 'US inflation', 'out', 24 * 30, { value: '2.9', unit: 'percent in 12 months', period: '2026-10' }), macro('us_cpi', 'US inflation', 'due', -48, { id: 'moved', fetched_at: ago(96) }), macro('us_yield_2y', 'US Treasury yield, 2 years', 'out', 7, { source: 'treasury', value: '3.9', unit: 'percent', period: '2026-12-29' }),
      macro('fed_decision', 'Federal Reserve statement', 'news', 6, { source: 'fed' }), macro('us_jobs', 'US jobs', 'due', -24 * 9));
    await put(db, 'intel_moods', { id: 'm1', name: 'fear_greed', day: '2026-12-29', value: 58, label: 'Greed', fetched_at: ago(30) }, { id: 'm2', name: 'fear_greed', day: '2026-12-30', value: 63, label: 'Greed', fetched_at: ago(8) });
    await put(db, 'intel_reports', report('NOVA', 3, { id: 'rep-1' }), report('NOVA', 30, { id: 'rep-0' }), report('NOVA', 1, { id: 'rep-bad', outcome: 'rejected', body: null, cost_micro_usd: 9000 }), report('market', 16, { id: 'brief' }));
    // What the engine's calls cost stands in the day's one ledger, beside the evening's own, which isn't the engine's.
    const cost = (id: string, day: string, reserved_micro: number, settled_micro: number | null) => ({ id, london_date: day, model: 'm', reserved_micro, settled_micro, created_at: `${day}T10:00:00.000Z`, settled_at: null });
    await put(db, 'ai_spend', cost('intel:a', TODAY, 20_000, 9000), cost('intel:b', TODAY, 4000, null), cost('intel:c', `${TODAY.slice(0, 8)}01`, 8000, 8000), cost('evening:a', TODAY, 50_000, 40_000));
    await put(db, 'intel_counts', ...Array.from({ length: 24 * 20 }, (_, k) => ({ symbol: 'NOVA', hour: ago(24 * 20 - k, '2026-12-30T00:00:00.000Z'), stories: k % 24 === 0 ? 4 : 0, articles: 5, sites: 3, tone_sum: 0, files: 4 })));
    await put(db, 'intel_fetches', tried('gdelt', 1, 0.2), tried('gdelt', 0, 0.5), tried('gdelt', 1, 30), tried('sec', 1, 20), tried('bls', 1, 20), tried('fed', 1, 40), tried('fed', 0, 5), tried('readings', 1, 0.5), tried('readings', 0, 0.1));
    await put(db, 'bars_daily', ...[['NOVA', '100', '110', '112'], ['MERI', '10', '10.1', '10.2'], ['LUMA', '20', '20.4', '20.4']].flatMap(([s, a, b, c]) => [bar(s!, '2026-12-18', a!), bar(s!, '2026-12-21', b!), bar(s!, '2026-12-22', c!)]));
  });

  test('the lines are written by code from the rows, newest first, and a cursor goes on where the page ended', async () => {
    const { items } = IntelFeed.parse(await readFeed(env, account, {}, NOW));
    expect(items.filter(i => ['story', 'event', 'insider', 'macro'].includes(i.kind)).map(i => [i.symbol, i.line, i.tone])).toEqual([
      ['NOVA', 'Lawsuit reported on 6 sites, first by reuters.example', 'bad'], ['KITE', 'A story on 4 sites, first by one.example', 'neither'],
      ['LUMA', 'Contract reported by news.example', 'good'], ['NOVA', 'New SEC filing: departure', 'bad'], [null, 'Federal Reserve statement', 'neither'], ['KITE', 'Large shareholder sold 1,234.5 shares on the open market', 'bad'],
      ['NOVA', 'Chief executive bought shares worth $1.2 million on the open market', 'good'], ['NOVA', 'Product launch reported on 2 sites, first by two.example', 'neither'], ['NOVA', 'Director sold shares worth $50,000 under a trading plan', 'neither'],
      ['NOVA', 'New SEC filing: results', 'good'], [null, 'US inflation: 2.7% in 12 months', 'neither'],
    ]);
    expect(items.find(i => i.line.startsWith('US inflation'))!.more).toBe('November 2026');
    // Only an encrypted address is linked to.
    expect(items.find(i => i.symbol === 'NOVA' && i.kind === 'story')!.url).toBe('https://www.reuters.example/a?b=1');
    expect(lines(items)).toContain('High risk: a regulator or a court is involved');
    // In steps of any size it is the same feed.
    const front = await readIntelligence(env, account, NOW), more = await readFeed(env, account, { before: front.next! }, NOW);
    expect([...front.feed, ...more!.items]).toEqual(items);
    expect(more!.next).toBeNull();
    // An id can hold an address or a space, and the cursor is plain all the same.
    expect(front.next).toMatch(/^\d{4}-\d\d-\d\dT[\d:.]+Z~[\w-]+$/);
    for (const bad of ['', 'yesterday', '2026-12-30T00:00:00Z; DROP TABLE x']) expect(await readFeed(env, account, { before: bad }, NOW)).toBeNull();
  });

  test('screen 74: what the two said differently is told evening by evening, but for one on which a manager gave no answer', async () => {
    const said = (...all: [string, string, string][]): object[] => all.map(([symbol, action, why]) => ({ symbol, action, why, note: null }));
    const evening = (portfolio: string, day: string, value: number, counts: boolean, calls: object[]) => ({ portfolio, day, value_cents: value, cash_cents: 0, holdings: '[]', state: JSON.stringify({ said: calls, counts }), benchmark_cents: null, rules: 'r', run_id: 'r', created_at: 'x' });
    await put(db, 'intel_shadow_days',
      evening('A', '2026-12-28', 10_000_000, true, said(['NOVA', 'hold', 'Two checks are for it'], ['KITE', 'buy', 'Its trend is up'], ['MERI', 'hold', 'Nothing new'])), evening('B', '2026-12-28', 10_000_000, true, said(['NOVA', 'sell', 'Its news has turned'], ['KITE', 'buy', 'Its trend is up'])),
      evening('A', '2026-12-29', 10_100_000, false, []), evening('B', '2026-12-29', 9_900_000, false, said(['LUMA', 'buy', 'x'])),
      evening('A', '2026-12-30', 10_050_000, true, said()), evening('B', '2026-12-30', 10_200_000, true, said(['LUMA', 'buy', 'Its results were good'])));
    // Nothing of it is told before the Owner has answered the Phase 4 report, though it is there.
    expect(settings.on).toMatchObject({ shadow: true, shadow_shown: false });
    expect(IntelScorecard.parse(await readScorecard(env, account, NOW))).toMatchObject({ runs: true, kept_back: true, days: 0, began_on: null, a: null, b: null, line: [], differ: [] });
    settings.on.shadow = false;
    expect(IntelScorecard.parse(await readScorecard(env, account, NOW).finally(() => { settings.on.shadow = true; }))).toMatchObject({ runs: false, kept_back: false, days: 0, a: null, b: null, line: [], differ: [] });
    settings.on.shadow_shown = true;
    const card = IntelScorecard.parse(await readScorecard(env, account, NOW).finally(() => { settings.on.shadow_shown = false; }));
    expect(card.kept_back).toBe(false);
    expect(card).toMatchObject({ days: 3, began_on: '2026-12-28', a: { return_bps: 50, deepest_fall_bps: expect.any(Number) as number, swing_bps: null, trades: 0, winners_pct: null }, b: { return_bps: 200 } });
    expect(card.differ).toEqual([{ symbol: 'LUMA', day: '2026-12-30', a: 'Not on its list', b: 'Buy', why: 'Its results were good' }, { symbol: 'NOVA', day: '2026-12-28', a: 'Hold', b: 'Sell', why: 'Its news has turned' }]);
  });

  test('screen 68: what moved, risks with the holdings first, sectors, days ahead and how the engine stands', async () => {
    const front = Intelligence.parse(await readIntelligence(env, account, NOW));
    expect(front.state).toEqual({ sources_ok: 2, sources: 8, sources_off: 4, last_at: ago(0.2), looked_at: ago(0.5), covered: 3, names: 6, stories_24h: 4 });
    expect(front.moved.map(m => [m.symbol, m.held, m.overall, m.line])).toEqual([['NOVA', true, -32, 'Overall reading \u221232, was +8 three days ago'], ['MERI', false, 52, 'Overall reading +52, was +30 three days ago']]);
    expect(front.risks.map(r => [r.symbol, r.held, r.level])).toEqual([['NOVA', true, 'high'], ['KITE', false, 'critical']]);
    // A form is one trade whichever of its lines is named, a reading may be named by what it is of, and a bar is no line.
    expect(front.risks[0]!.evidence.map(e => [e.kind, e.line])).toEqual([['insider', 'Chief executive bought shares worth $1.2 million on the open market'], ['reading', 'Overall reading: \u221232'], ['macro', 'US inflation']]);
    expect(front.opportunities).toMatchObject([{ symbol: null, sub: 'Technology \u00b7 Sector', held: true, level: null }]);
    expect(front.sectors.map(s => [s.sector, s.value, s.members, s.covered, s.risks, s.stories_24h])).toEqual([['Technology', 21, 3, 2, 1, 3], ['Energy', null, 2, 1, 1, 1]]);
    expect(front.sectors[0]).toMatchObject({ performance_bps: 99, leaders: ['NOVA', 'MERI'], laggards: [] });
    expect(front.ahead).toMatchObject([{ id: 'cpi', title: 'US inflation', state: 'due', value: null, before: '2.7% in 12 months', source: 'Bureau of Labor Statistics', touches: ['Technology'] }]);
    expect(front.market.map(r => [r.reading, r.value])).toEqual([['momentum', 1.2], ['overall', 12]]);
    expect(front.brief).toMatchObject({ at: ago(16), dropped: 2, bull: [] });
    expect(front.credits.map(c => c.url)).toContain('https://www.gdeltproject.org/');
  });

  test('screen 69: every reading has its place, and one that is missing says why', async () => {
    const nova = AssetIntelligence.parse(await readAsset(env, account, { symbol: 'NOVA' }, NOW));
    expect(nova.readings.map(r => r.reading)).toEqual([...READINGS]);
    const of = (name: string): (typeof nova.readings)[number] => nova.readings.find(r => r.reading === name)!;
    expect([of('overall').value, of('sector').value]).toEqual([-32, 21]);
    expect(of('news')).toMatchObject({ value: null, freshness: 'unavailable', why: '2 stories, and 3 are needed.' });
    expect(of('events')).toMatchObject({ value: null, why: 'Nothing has been worked out yet.', at: null });
    // As it was stored two hours ago; a day and more ago is not `live` any more.
    expect([of('overall').freshness, (await readAsset(env, account, { symbol: 'MERI' }, NOW))!.readings.find(r => r.reading === 'overall')!.freshness]).toEqual(['recent', 'ageing']);
    expect(nova.report).toMatchObject({ at: ago(3), summary: [{ text: 'It raised its forecast for the year.' }] });
    expect(nova.earlier).toEqual([{ id: 'rep-0', at: ago(30), line: 'It raised its forecast for the year.' }]);
    // The lines of a form as one trade, with the person as the SEC has them; 2,000 bought on top of 10,000.
    expect(nova.insiders.map(i => [i.role, i.person, i.kind, i.planned, i.qty, i.value_cents, i.share_of_held_bps])).toEqual([
      ['Chief executive', 'Quillon Marsh', 'buy', false, '2000', 120_000_000, 2000], ['Director', 'Ottoline Reyes', 'sale', true, '4000', 5_000_000, null], ['Chief executive', 'Quillon Marsh', 'award', false, '900', null, null],
    ]);
    // From the close before to the first one after, beside the middle of the sector; one from today has no close after it.
    expect(nova.events.map(e => [e.type, e.move_bps, e.sector_move_bps, e.tone])).toEqual([['lawsuit', null, null, 'bad'], ['departure', null, null, 'bad'], ['earnings', 1000, null, 'good']]);
    expect(nova.findings.map(f => f.id)).toContain('risk-nova');
    expect(nova.connected.map(c => [c.symbol, c.line])).toEqual([['LUMA', 'Contract reported by news.example'], ['MERI', null]]);
    // Small stories stand on its own page.
    expect(lines(nova.feed)).toContain('A story on news.example');
    const { history } = nova, day = (d: string): (typeof history)[number] => history.find(h => h.day === d)!;
    expect([history.length, history.at(-1)!.day]).toEqual([21, '2026-12-30']);
    expect(day('2026-12-10')).toEqual({ day: '2026-12-10', overall: null, news: null, stories: 4, usual: null });
    expect(day('2026-12-26')).toMatchObject({ overall: 40, stories: 4, usual: 4 });
    expect(day('2026-12-28')).toMatchObject({ overall: 8 });
    expect(day('2026-12-30')).toMatchObject({ overall: -32, news: null, stories: null });
    // One nothing is known about, and one that has left the list.
    for (const symbol of ['BARE', 'GONE', 'ORBT/USD']) expect(AssetIntelligence.parse(await readAsset(env, account, { symbol }, NOW))).toMatchObject({ symbol, report: null, insiders: [], events: [], feed: [] });
    expect(await readAsset(env, account, { symbol: 'NONE' }, NOW)).toBeNull();
  });

  test('screens 70 to 73 and 75', async () => {
    const { sectors } = IntelSectors.parse(await readSectors(env, account, NOW));
    expect(sectors[0]!.names.map(n => [n.symbol, n.overall])).toEqual([['MERI', 52], ['NOVA', -32], ['LUMA', null]]);
    expect(sectors[1]!.feed.map(f => f.symbol)).toEqual(['KITE', 'KITE', 'KITE']);
    const crypto = IntelCrypto.parse(await readCrypto(env, account, NOW));
    expect(crypto.mood).toEqual({ value: 63, label: 'Greed', day: '2026-12-30', before: 58, history: [{ day: '2026-12-29', value: 58 }, { day: '2026-12-30', value: 63 }] });
    expect(crypto.coins).toEqual([{ symbol: 'ORBT/USD', sub: 'Orbit \u00b7 Crypto', logo: null, overall: null, direction: null, line: null, risk: null }]);
    expect(crypto.credits.map(c => c.text)).toEqual(['Fear and Greed Index by Alternative.me']);
    const { exposure } = IntelFindings.parse(await readFindings(env, account, NOW));
    expect(exposure!.map(e => [e.symbol, e.weight_bps, e.lines.length])).toEqual([['NOVA', 700, 4], ['ORBT/USD', 300, 0]]);
    expect(exposure![0]!.lines.at(-1)).toMatchObject({ inferred: true, line: 'Depends much on the economic days ahead' });
    const sources = Sources.parse(await readSources(env, account, NOW)), of = (id: string): (typeof sources.sources)[number] => sources.sources.find(s => s.id === id)!;
    // The BLS is asked once a day, so after 20 hours it isn't late.
    expect(['gdelt', 'sec', 'bls', 'fed', 'treasury'].map(id => [of(id).state, of(id).good_share_pct, of(id).items_24h])).toEqual([['ok', 67, 10], ['late', 100, 10], ['ok', 100, 10], ['down', 50, 0], ['off', null, 0]]);
    // What was refused was paid for too.
    expect(sources.spend).toEqual({ today_micro_usd: 13_000, month_micro_usd: 21_000, limit_micro_usd: 2_000_000 });
    expect(IntelReport.parse(await readReport(env, account, { id: 'rep-0' }, NOW))).toMatchObject({ id: 'rep-0', name: { symbol: 'NOVA', name: 'NOVA Inc.' }, report: { at: ago(30) } });
    expect(IntelReport.parse(await readReport(env, account, { id: 'brief' }, NOW)).name).toBeNull();
    expect(await readReport(env, account, { id: 'rep-bad' }, NOW)).toBeNull();
  });

  test('a person stands in the timeline of insider trades and nowhere else', async () => {
    const all = [await readIntelligence(env, account, NOW), await readFeed(env, account, {}, NOW), { ...await readAsset(env, account, { symbol: 'NOVA' }, NOW), insiders: [] }, await readSectors(env, account, NOW), await readFindings(env, account, NOW)];
    expect(JSON.stringify(all)).not.toMatch(/Quillon|Marsh|Ottoline|Reyes/);
  });

  test('an answer of an earlier moment knows nothing of what came after it', async () => {
    const then = ago(10), nova = AssetIntelligence.parse(await readAsset(env, account, { symbol: 'NOVA' }, then));
    expect(nova.readings.find(r => r.reading === 'overall')!.value).toBe(8);
    expect([...nova.feed, ...nova.events, ...nova.earlier].every(i => i.at <= then)).toBe(true);
    expect((await readIntelligence(env, account, then)).feed.every(i => i.at <= then)).toBe(true);
  });
});

describe('150 names and 90 days of rows', () => {
  const env = on(bindings.DB), db = bindings.DB;
  let account = '';
  /** 130 shares in 13 sectors and 20 coins; a round thousand of rows for each name and about 3,000 of counts. */
  const N = "(WITH RECURSIVE c(i) AS (SELECT 0 UNION ALL SELECT i + 1 FROM c WHERE i < 149) SELECT i, CASE WHEN i < 130 THEN printf('S%03d', i) ELSE printf('C%03d/USD', i) END AS s FROM c)";
  const days = (last: number, of = 'd'): string => `(WITH RECURSIVE ${of}(${of}) AS (SELECT 0 UNION ALL SELECT ${of} + 1 FROM ${of} WHERE ${of} < ${last}) SELECT ${of} FROM ${of})`;
  const at = (hours: string): string => `strftime('%Y-%m-%dT%H:%M:%fZ', '${NOW}', printf('%+d minutes', -CAST((${hours}) * 60 AS INTEGER)))`;
  beforeAll(async () => {
    account = await ensureAccount(env);
    for (const sql of [
      `INSERT INTO universe_members (id, universe_version, symbol, name, asset_class, grp, sector, rank, qty_step, valid_from) SELECT s, 'v', s, 'Name ' || i, CASE WHEN i < 130 THEN 'us_equity' ELSE 'crypto' END, CASE WHEN i < 130 THEN 'us' ELSE 'crypto' END, CASE WHEN i < 130 THEN 'Sector ' || (i % 13) END, i, '1', '2026-01-01' FROM ${N}`,
      `INSERT INTO bars_daily (symbol, session_date, open, high, low, close, volume, price_source, fetched_at) SELECT s, substr(${at('24 * (d + 1)')}, 1, 10), '100', '101', '99', 90 + (i * 7 + d * 3) % 21, '1000', CASE WHEN i < 130 THEN 'iex' ELSE 'alpaca_us' END, ${at('24 * d')} FROM ${N}, ${days(120)}`,
      `INSERT INTO intel_counts (symbol, hour, stories, articles, sites, tone_sum, files) SELECT s, substr(${at('h + 1')}, 1, 13) || ':00:00.000Z', (i + h) % 3 = 0, 2, 2, 0, 4 FROM ${N}, ${days(24 * 120, 'h')}`,
      `INSERT INTO intel_stories (id, symbol, event_type, direction, articles, sites, best_standing, tone, lead_url, lead_site, first_seen, last_seen, updated_at) SELECT 's' || i || '-' || d, s, CASE (i + d) % 7 WHEN 0 THEN 'contract' WHEN 1 THEN 'lawsuit' END, (i + d) % 3 - 1, 3, (i * d) % 6 + 1, 2, 1, 'https://news.example/' || d, 'news.example', ${at('4 * d + 3 + i * 0.02')}, ${at('4 * d + i * 0.02')}, 'x' FROM ${N}, ${days(540)}`,
      ...[0, 1, 2, 3].map(part => `INSERT INTO intel_readings (id, subject, reading, value, level, direction, freshness, parts, evidence, sum_version, as_of, created_at) SELECT 'r' || i || '-' || k.key || '-' || d, s, k.value, (i * 13 + d * 7 + k.key) % 160 - 80, CASE WHEN k.value IN ('macro', 'risk') THEN 'moderate' END, 'stable', 'live', '[{"label":"Stories","value":"6"}]', '[{"kind":"story","id":"s1-1"},{"kind":"macro","id":"due1"}]', 'v', ${at('8 * d + 0.5')}, 'x'
        FROM ${N}, json_each('${JSON.stringify(READINGS)}') k, ${days(270)} WHERE i % 4 = ${part}`),
      `INSERT INTO intel_readings (id, subject, reading, value, direction, freshness, parts, evidence, sum_version, as_of, created_at) SELECT 'z' || i || k.value || '-' || d, CASE WHEN i < 13 THEN 'sector:Sector ' || i WHEN i = 13 THEN 'market' ELSE 'crypto' END, k.value, (i * 13 + d * 7) % 160 - 80, 'stable', 'live', '[]', '[]', 'v', ${at('8 * d + 0.5')}, 'x' FROM ${N}, json_each('["sector","macro","overall","momentum","risk"]') k, ${days(270)} WHERE i < 15`,
      `INSERT INTO intel_events (id, symbol, type, direction, weight, lasts_days, confidence, standing, source, ref, url, announced_at, fetched_at) SELECT 'e' || i || '-' || d, s, CASE d % 3 WHEN 0 THEN 'earnings' WHEN 1 THEN 'deal' ELSE 'lawsuit' END, 1, 2, 30, 95, CASE d % 2 WHEN 0 THEN 'confirmed' ELSE 'reported' END, 'sec', d, 'https://www.sec.gov/x', ${at('54 * d + i * 0.1')}, 'x' FROM ${N}, ${days(40)}`,
      `INSERT INTO intel_insiders (id, symbol, accession, person_key, person, role, kind, code, planned, qty, value_cents, held_after, traded_on, filed_at, url, fetched_at) SELECT 'i' || i || '-' || d, s, d / 3, 'p', 'Invented Person', 'director', CASE d % 2 WHEN 0 THEN 'sale' ELSE 'award' END, 'S', 0, '100', 1000000, '5000', '2026-12-01', ${at('72 * (d / 3) + i * 0.1')}, 'https://www.sec.gov/y', 'x' FROM ${N}, ${days(89)}`,
      `INSERT INTO intel_findings (id, kind, subject, level, strength, body, opened_at, changed_at, closed_at) SELECT 'f' || i || '-' || d || '-' || k.key, k.value, s, CASE k.key WHEN 0 THEN 'high' ELSE 'opportunity' END, 60, '{"changed":"New: x.","matters":"y","triggers":["The reading is falling"],"evidence":[{"kind":"story","id":"s' || i || '-1"},{"kind":"event","id":"e' || i || '-1"}],"against":["z"],"ends":"w"}', ${at('150 * d + i * 0.1')}, ${at('150 * d + i * 0.1')}, CASE WHEN d > 0 OR i % 3 > 0 THEN 'x' END FROM ${N}, json_each('["risk","opportunity"]') k, ${days(14)}`,
      `INSERT INTO intel_reports (id, subject, sheet_hash, sheet_key, model, prompt_version, outcome, body, cost_micro_usd, as_of, created_at) SELECT 'w' || i || '-' || d, CASE i WHEN 0 THEN 'market' ELSE s END, 'h', 'k', 'm', 'p', 'ok', '{"summary":[{"kind":"fact","text":"It rose.","items":[]}]}', 4000, ${at('72 * d + i * 0.1')}, ${at('72 * d + i * 0.1')} FROM ${N}, ${days(30)}`,
      `INSERT INTO intel_macro (id, series, period, value, unit, title, state, source, url, at, fetched_at) SELECT 'out' || i || '-' || d, 'series' || (i % 12), 'p', '4.2', 'percent', 'Figure', 'out', 'bls', 'https://www.bls.gov', ${at('24 * d + i')}, 'x' FROM ${N}, ${days(90)} WHERE i < 12`,
      `INSERT INTO intel_macro (id, series, period, title, state, source, url, at, fetched_at) SELECT 'due' || i, 'series' || i, 'p', 'Due', 'due', 'bls', 'https://www.bls.gov', ${at('-10 * (i + 1)')}, 'x' FROM ${N} WHERE i < 10`,
      `INSERT INTO intel_moods (id, name, day, value, label, fetched_at) SELECT 'm' || d, 'fear_greed', substr(${at('24 * d')}, 1, 10), 50, 'Neutral', 'x' FROM ${days(90)}`,
      `INSERT INTO intel_fetches (id, source, slot, ok, items, started_at, finished_at) SELECT 'g' || d, 'gdelt', d, d % 50 > 0, 900, ${at('d / 4.0')}, ${at('d / 4.0')} FROM ${days(96 * 90)}`,
      `INSERT INTO intel_shadow_days (portfolio, day, value_cents, cash_cents, holdings, state, benchmark_cents, rules, run_id, created_at) SELECT p.value, substr(${at('24 * (90 - d)')}, 1, 10), 10000000 + CASE WHEN d = 0 THEN 0 ELSE (d * 7919 * (p.key + 1)) % 300000 END, 0, '[]',
        json_object('counts', json('true'), 'said', (SELECT json_group_array(json_object('symbol', printf('S%03d', n.value), 'action', CASE (n.value + d * p.key) % 3 WHEN 0 THEN 'buy' WHEN 1 THEN 'hold' ELSE 'sell' END, 'why', 'Its trend holds', 'note', NULL)) FROM json_each('[1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20]') n)), 10000000 + d * 100, 'r', 'x', 'x' FROM json_each('["A","B"]') p, ${days(90)}`,
      `INSERT INTO intel_shadow_trades (id, portfolio, symbol, side, qty, price, cost_cents, why, decided_on, filled_on, created_at) SELECT p.value || '-' || d || side.value, p.value, printf('S%03d', d), side.value, '10', CASE WHEN side.value = 'sell' AND (d + p.key) % 3 > 0 THEN '110' ELSE '100' END, 200, 'Overall reading', substr(${at('24 * (90 - d - 5 * side.key)')}, 1, 10), substr(${at('24 * (89 - d - 5 * side.key)')}, 1, 10), 'x' FROM json_each('["A","B"]') p, json_each('["buy","sell"]') side, ${days(80)} WHERE p.key = 0 OR d % 4 > 0`,
    ]) await db.prepare(sql).run();
    await db.prepare('ANALYZE').run();
    await put(db, 'equity_snapshots', snapshot(account, Object.fromEntries(Array.from({ length: 12 }, (_, k) => [`S${String(k * 10).padStart(3, '0')}`, 300_000]))));
  }, 120_000);

  /** The same database, with the rows each statement read counted. */
  const counted = (): { DB: D1Database; read: () => number; trips: () => number } => {
    let rows = 0, trips = 0;
    const add = <T>(r: D1Result<T>): D1Result<T> => { rows += r.meta.rows_read; return r; }, real = new WeakMap<object, D1PreparedStatement>();
    const wrap = (st: D1PreparedStatement): D1PreparedStatement => {
      const one = { bind: (...v: unknown[]) => wrap(st.bind(...v)), all: async () => { trips++; return add(await st.all()); }, first: async (column?: string) => { trips++; const row = add(await st.all()).results[0] ?? null; return row && column ? row[column] : row; } } as unknown as D1PreparedStatement;
      real.set(one, st);
      return one;
    };
    return { DB: { prepare: (sql: string) => wrap(db.prepare(sql)), batch: async (all: D1PreparedStatement[]) => { trips++; return (await db.batch(all.map(s => real.get(s)!))).map(add); } } as unknown as D1Database, read: () => rows, trips: () => trips };
  };
  /** How long a fixed piece of work takes just now: a busy machine is slow with both, so a screen is held to this and not to the clock. */
  const work = (): number => {
    const began = performance.now(), rows = Array.from({ length: 2000 }, (_, i) => ({ i, v: i * 7 % 13 }));
    for (let k = 0; k < 40; k++) JSON.parse(JSON.stringify(rows));
    return performance.now() - began;
  };
  test.each([
    ['68', Intelligence, (e: typeof env) => readIntelligence(e, account, NOW), 20_000], ['68, further down', IntelFeed, (e: typeof env) => readFeed(e, account, { before: `${ago(400)}~eHg` }, NOW), 3000], ['69', AssetIntelligence, (e: typeof env) => readAsset(e, account, { symbol: 'S010' }, NOW), 20_000],
    ['70', IntelSectors, (e: typeof env) => readSectors(e, account, NOW), 20_000], ['71', IntelCrypto, (e: typeof env) => readCrypto(e, account, NOW), 10_000], ['72', IntelFindings, (e: typeof env) => readFindings(e, account, NOW), 10_000], ['73', Sources, (e: typeof env) => readSources(e, account, NOW), 5000],
    ['74', IntelScorecard, (e: typeof env) => readScorecard(e, account, NOW), 350_000], ['75', IntelReport, (e: typeof env) => readReport(e, account, { id: 'w5-3' }, NOW), 1000],
  ] as const)('screen %s is quick: it reads few rows and answers soon', async (screen, shape, read, most) => {
    const { DB, read: rows, trips } = counted();
    expect(shape.safeParse(await read({ ...env, DB })).error).toBeUndefined();
    let best = Infinity, unit = Infinity;
    for (let k = 0; k < 5; k++) { const began = performance.now(); await read(env); best = Math.min(best, performance.now() - began); unit = Math.min(unit, work()); }
    expect(rows()).toBeLessThan(most);
    expect(trips()).toBeLessThan(12);
    // 74 judges 60 days of readings. On a quiet machine a piece of work takes 6 ms, so that these are 800 ms and 300 ms.
    expect(best / unit).toBeLessThan(screen === '74' ? 133 : 50);
  });
});
