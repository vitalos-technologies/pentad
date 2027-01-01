// INT-061 and docs/62 section 5: what the engine tells the Owner, how often, and what reaches the phone. Every row is invented.
import './all-on.ts';
import { env as bindings } from 'cloudflare:workers';
import { beforeAll, beforeEach, expect, test } from 'vitest';
import settings from '../../../../config/intelligence.json';
import { ALERTS, IntelAlertChange, IntelAlerts, Notifications, type IntelAlertChange as Change } from '@pentad/shared/schemas';
import { pushOf } from '@pentad/core/intel/readings';
import type { StoryRow } from '@pentad/core/intel/rows';
import { TONE_TELLS, countAlerts, readAlerts, saveAlerts, tellAlerts } from '../../src/intel/alerts.ts';
import { ensureAccount } from '../../src/storage/account.ts';
import { ask, makeEnv, serveKeys } from '../helpers.ts';
import { NOW, ago, event, finding, member, put, reading, snapshot, story, trade, tried } from './rows.ts';

const db = bindings.DB, env = makeEnv({ DATA_SOURCE: 'live' });
const TABLES = ['intel_mentions', 'intel_articles', 'intel_stories', 'intel_counts', 'intel_readings', 'intel_events', 'intel_insiders', 'intel_findings', 'intel_fetches', 'intel_alert_prefs', 'intel_quiet_hours', 'notifications', 'universe_members', 'equity_snapshots', 'watchlist_items', 'earnings_events', 'calls', 'runs'];
const COMPANIES: Record<string, string> = { NOVA: 'Novaline Systems', MERI: 'Meridian Cloud', LUMA: 'Lumen Works', KITE: 'Kitefield Energy', HELX: 'Helix Labs', VOLT: 'Voltage Motors', ZEPH: 'Zephyr Air', QUIL: 'Quillstone' };
let account = '';
beforeAll(async () => {
  // Off here alone, so that the tests can clear what they wrote; scripts/schema_check.mjs tests the guards.
  const { results } = await db.prepare(`SELECT name FROM sqlite_master WHERE type = 'trigger' AND sql LIKE '%BEFORE DELETE%' AND tbl_name IN (SELECT value FROM json_each(?))`).bind(JSON.stringify(TABLES)).all<{ name: string }>();
  for (const { name } of results) await db.prepare(`DROP TRIGGER ${name}`).run();
});
beforeEach(async () => {
  serveKeys();
  await db.batch(TABLES.map(t => db.prepare(`DELETE FROM ${t}`)));
  account = await ensureAccount(env);
  await put(db, 'universe_members', ...Object.entries(COMPANIES).map(([s, name]) => member(s, name, s === 'KITE' ? 'Energy' : 'Technology')), member('ORBT/USD', 'Orbit', null));
  await put(db, 'equity_snapshots', snapshot(account, { NOVA: 700_000, 'ORBT/USD': 300_000 }));
});
interface Told { kind: string; title: string; body: string; link: string; silent: number; symbol: string | null; category: string }
const told = async (): Promise<Told[]> => (await db.prepare('SELECT kind, title, body, link, silent, symbol, category FROM notifications ORDER BY rowid').all<Told>()).results;
/** One article of each of these owners about a name, `side` by its kind of event. */
let pages = 0;
const reported = async (symbol: string, side: -1 | 0 | 1, owners: readonly string[], hours = 2, over: Record<string, unknown> = {}, state = 'counts'): Promise<void> => {
  for (const owner of owners) {
    const id = `page-${++pages}`;
    await put(db, 'intel_articles', { id, url: `https://${owner}/${id}`, site: owner, owner_key: owner, standing: owner.startsWith('unknown') ? 0 : 1, title_key: id, sig: 'x', tone: 0, words: 100, themes: '', event_type: null, direction: side, published_at: null, seen_at: ago(hours), fetched_at: ago(hours), ...over });
    await put(db, 'intel_mentions', { article_id: id, symbol, confidence: 95, state, why: 'in the headline', seen_at: ago(hours) });
  }
};
const THREE = ['one.example', 'two.example', 'three.example'];
/** So many stories of the last day, which known sites tell or none does. */
const stories = (symbol: string, n: number, standing: 0 | 1 = 1, hours = 3): Promise<void> => put(db, 'intel_stories', ...Array.from({ length: n }, () => story(symbol, hours, { best_standing: standing })));
const set = (kind: (typeof ALERTS)[number], over: Partial<Exclude<Change, { quiet: unknown }>> = {}, at = '2026-12-01T00:00:00.000Z'): Promise<IntelAlerts> => saveAlerts(env, account, { kind, on: true, level: 'elevated', names: 'held', ...over }, at);

test('the settings: a default for each kind, one changed at a time, and what stood before is kept', async () => {
  const first = IntelAlerts.parse(await readAlerts(env, null, NOW));
  expect(first.kinds.map(k => k.kind)).toEqual([...ALERTS]);
  expect(first.kinds.filter(k => !k.on).map(k => k.kind)).toEqual(['opportunity']);
  expect(new Set(first.kinds.map(k => `${k.level} ${k.names}`))).toEqual(new Set(['elevated held']));
  expect(first.quiet).toEqual({ begins: '22:30', ends: '07:00' });
  const change = { kind: 'opportunity', on: true, level: 'high', names: 'pinned' } as const;
  for (let k = 0; k < 2; k++) expect(IntelAlerts.parse(await saveAlerts(env, account, change, NOW)).kinds.find(x => x.kind === 'opportunity')).toEqual(change);
  expect((await saveAlerts(env, account, { quiet: null }, NOW)).quiet).toBeNull();
  expect((await saveAlerts(env, account, { quiet: { begins: '21:00', ends: '06:15' } }, NOW)).quiet).toEqual({ begins: '21:00', ends: '06:15' });
  expect((await readAlerts(env, account, NOW)).kinds.filter(k => k.kind !== 'opportunity')).toEqual(first.kinds.filter(k => k.kind !== 'opportunity'));
  const { results } = await db.prepare("SELECT subject_id AS id, shown_json AS shown FROM owner_actions WHERE action = 'intel_alerts' AND created_at = ? ORDER BY rowid").bind(NOW).all<{ id: string; shown: string }>();
  expect(results.map(r => r.id)).toEqual(['opportunity', 'opportunity', 'quiet', 'quiet']);
  expect(JSON.parse(results[0]!.shown)).toEqual({ before: { ...change, on: false, level: 'elevated', names: 'held' }, after: change });
  for (const bad of [{ quiet: { begins: '24:00', ends: '07:00' } }, { quiet: { begins: '22:60', ends: '07:00' } }, { kind: 'weather', on: true, level: 'high', names: 'all' }, { kind: 'news', on: true, level: 'huge', names: 'all' }, { kind: 'news', on: true, level: 'high', names: 'all', email: 'x' }]) expect(IntelAlertChange.safeParse(bad).success).toBe(false);
});

test('nothing stored, nothing told; a day with nothing new tells nothing either', async () => {
  expect(await tellAlerts(env, account, NOW)).toEqual({ told: 0, phone: 0 });
  await put(db, 'intel_events', event('NOVA', 'lawsuit', -1, 100, { weight: 3 }));
  await put(db, 'intel_readings', reading('NOVA', 'overall', 30, 24 * 5), reading('NOVA', 'overall', -60, 30));
  await put(db, 'intel_findings', finding('risk', 'NOVA', 'high', 30));
  expect(await tellAlerts(env, account, NOW)).toEqual({ told: 0, phone: 0 });
});

test('while alerts are switched off nothing is told, whatever was chosen, and the answer says so', async () => {
  await everyKind();
  const [was] = [settings.on.alerts, settings.on.alerts = false], off = await readAlerts(env, account, NOW), sent = await tellAlerts(env, account, NOW), rows = await told();
  settings.on.alerts = was;
  expect([off.sending, off.kinds.every(k => k.on), sent, rows]).toEqual([false, true, { told: 0, phone: 0 }, []]);
  expect((await readAlerts(env, account, NOW)).sending).toBe(true);
  expect((await tellAlerts(env, account, NOW)).told).toBeGreaterThan(5);
});

/** Something to tell of every kind. */
async function everyKind(): Promise<void> {
  for (const kind of ALERTS) await set(kind, { level: 'low', names: 'all' });
  for (const [symbol, side] of [['NOVA', -1], ['MERI', -1], ['LUMA', 1], ['KITE', 0]] as const) await reported(symbol, side, symbol === 'LUMA' ? [...THREE, 'four.example', 'unknown.example'] : THREE);
  await reported('VOLT', 1, THREE, 2, { event_type: 'contract' });
  await put(db, 'intel_readings',
    reading('NOVA', 'overall', 40, 24 * 4), reading('NOVA', 'overall', -32, 1), reading('MERI', 'overall', -10, 24 * 4), reading('MERI', 'overall', -30, 1), reading('LUMA', 'overall', 0, 24 * 4), reading('LUMA', 'overall', 58, 1),
    reading('KITE', 'momentum', 4.25, 1, { level: 'unusual' }), reading('HELX', 'momentum', 2.9, 1, { level: 'busy' }), reading('sector:Technology', 'sector', 20, 24 * 4), reading('sector:Technology', 'sector', -20, 1), reading('sector:Energy', 'sector', null, 1));
  await stories('KITE', 4);
  await put(db, 'intel_events', event('HELX', 'recall', -1, 3), event('VOLT', 'contract', 1, 2, { standing: 'reported', source: 'gdelt', weight: 1 }), event('ORBT/USD', 'hack', -1, 3, { weight: 3, announced_at: '2026-12-30' }));
  await put(db, 'intel_insiders', ...['a', 'b'].map(k => trade('ZEPH', 'sale', '100', 60_000_000, 5, { id: k, accession: 'z' })), trade('QUIL', 'sale', '5', 900_000_000, 5, { planned: 1 }), trade('QUIL', 'award', '5', 900_000_000, 5));
  await put(db, 'intel_findings', finding('risk', 'KITE', 'elevated', 2), finding('opportunity', 'QUIL', 'opportunity', 2, { strength: 72 }), finding('risk', 'market', 'moderate', 2));
  await put(db, 'intel_fetches', tried('gdelt', 1, 5), tried('gdelt', 0, 0.2), tried('sec', 1, 2));
  await put(db, 'earnings_events', { id: 'x', symbol: 'MERI', event_date: '2026-12-31', hour: 'amc', raw_id: 'r', fetched_at: '2026-12-29T22:00:00.000Z' }, { id: 'y', symbol: 'LUMA', event_date: '2027-01-04', hour: 'amc', raw_id: 'r', fetched_at: '2026-12-29T22:00:00.000Z' });
  await put(db, 'runs', { id: 'run', account_id: account, london_date: '2026-12-29', universe_version: 'v', rules_hash: 'r', prompt_version: 'p', created_at: '2026-12-29T21:30:00.000Z' });
  await put(db, 'calls', { id: 'c', run_id: 'run', account_id: account, symbol: 'MERI', action: 'buy', reason: 'x', held: 0, opened: 1, created_at: '2026-12-29T22:00:00.000Z' });
}
test('each kind in its own words: what, which name, why, when and from where, and a link to its page', async () => {
  await everyKind();
  await tellAlerts(env, account, NOW);
  const all = await told();
  expect(Object.fromEntries(all.map(t => [`${t.kind} ${t.symbol ?? ''}`.trim(), [t.title, t.body, t.link]]))).toEqual({
    'intel_events ORBT/USD': ['ORBT/USD: hack', 'It stands in an official filing. Pentad counts it as heavy and bad for it. SEC EDGAR, 30 Dec.', '/intelligence/ORBT%2FUSD'],
    'intel_thesis NOVA': ['NOVA: what spoke for it is gone', 'The overall reading is \u221232, was +40 three days ago. The good news it rested on is outweighed now. Rests on news from 3 known sites. Worked out by Pentad, today, 13:20 UK.', '/intelligence/NOVA'],
    'intel_disagreement MERI': ['MERI: the signs disagree', 'The daily run said Buy on 29 Dec, and the overall reading is \u221230, was \u221210 three days ago. The run looks at more than news. Rests on news from 3 known sites. Worked out by Pentad, today, 13:20 UK.', '/intelligence/MERI'],
    'intel_sentiment LUMA': ['LUMA: sentiment turned better', 'The overall reading is +58, was 0 three days ago. Rests on news from 4 known sites. Worked out by Pentad, today, 13:20 UK.', '/intelligence/LUMA'],
    'intel_news KITE': ['KITE: 4.3\u00d7 its usual news', 'Far more is written about it than on a usual day. That can have one cause or none; its page shows the stories. Rests on news from 3 known sites. GDELT, today, 13:20 UK.', '/intelligence/KITE'],
    'intel_sector': ['Technology: the sector turned worse', 'Sector sentiment is \u221220, was +20 three days ago. You hold 1 stock in it. Rests on news from 3 known sites, 1 filing and 1 insider trade. Worked out by Pentad, today, 13:20 UK.', '/intelligence/findings'],
    'intel_regulation HELX': ['HELX: recall', 'It stands in an official filing. Pentad counts it as middling and bad for it. SEC EDGAR, today, 11:20 UK.', '/intelligence/HELX'],
    'intel_events VOLT': ['VOLT: contract reported', 'News sites report it. No filing confirms it yet. Pentad counts it as light and good for it. Rests on news from 3 known sites. GDELT, today, 12:20 UK.', '/intelligence/VOLT'],
    'intel_insiders ZEPH': ['ZEPH: chief executive sold for $1.2 million', 'Chief executive sold shares worth $1.2 million on the open market. No trading plan had set it. People sell for many reasons. SEC EDGAR, today, 09:20 UK.', '/intelligence/ZEPH'],
    'intel_portfolio_risk KITE': ['KITE: elevated risk', 'New: a regulator or a court is involved. Such cases can last for months. Worked out by Pentad, today, 12:20 UK.', '/intelligence/KITE'],
    'intel_portfolio_risk': ['The whole market: moderate risk', 'New: a regulator or a court is involved. Such cases can last for months. Worked out by Pentad, today, 12:20 UK.', '/intelligence/findings'],
    'intel_opportunity QUIL': ['QUIL: an opportunity to look at', 'New: a regulator or a court is involved. Such cases can last for months. Against it: no filing confirms it. Worked out by Pentad, today, 12:20 UK.', '/intelligence/QUIL'],
    'intel_earnings MERI': ['MERI: results are near', 'They are expected on 31 Dec, after the US market closes. A price can move far on such a day. From Finnhub, 29 Dec, 22:00 UK.', '/intelligence/MERI'],
    'intel_source': ["GDELT doesn't answer", 'Its last good answer came today, 09:20 UK. What rests on it gets old until it answers again. The other sources go on.', '/intelligence/sources'],
    'intel_more': ['8 more alerts on Intelligence', 'What else comes today stands in Notifications only, unless something critical comes for a stock or coin you hold.', '/intelligence/findings'],
  });
  // The screen takes them all, and nobody's name is in one.
  expect(Notifications.safeParse(await (await ask('/api/notifications', { env })).json()).error).toBeUndefined();
  expect(all.every(t => t.category === 'alerts' && t.title.length <= 120 && t.body.length <= 480)).toBe(true);
  expect(JSON.stringify(all)).not.toMatch(/Quillon|Marsh/);
});

test('INT-063: one site that nobody knows sends nothing to the phone; three known ones do, and so does a filing', async () => {
  const titles = async (): Promise<[string, string][]> => { await db.prepare('DELETE FROM notifications').run(); await tellAlerts(env, account, NOW); return (await told()).filter(t => t.kind !== 'intel_more').map(t => [t.title, /Rests on [^.]*\./.exec(t.body)?.[0] ?? '']); };
  const worse: [string, string][] = [['NOVA: sentiment turned worse', 'Rests on news from 3 known sites.']];
  await put(db, 'intel_readings', reading('NOVA', 'overall', 0, 24 * 4), reading('NOVA', 'overall', -27, 1));
  // Three headlines about a recall, all from one owner, and five.
  await reported('NOVA', -1, ['unknown.example', 'unknown.example', 'unknown.example']);
  expect(await titles()).toEqual([]);
  await reported('NOVA', -1, ['unknown-b.example', 'unknown-c.example', 'unknown-d.example', 'one.example', 'one.example', 'two.example']);
  expect(await titles()).toEqual([]);
  // A third known one: about another name, set aside, too old, pointing the other way. None of them counts.
  await reported('MERI', -1, ['three.example']);
  await reported('NOVA', -1, ['three.example'], 73);
  await reported('NOVA', 1, ['three.example']);
  await reported('NOVA', -1, ['three.example'], 2, {}, 'aside');
  expect(await titles()).toEqual([]);
  await reported('NOVA', -1, ['three.example']);
  expect(await titles()).toEqual(worse);
  await db.batch([db.prepare('DELETE FROM intel_mentions'), db.prepare('DELETE FROM intel_articles')]);
  expect(await titles()).toEqual([]);
  // What was filed, if it points the same way and is as new; a sale by a plan says nothing.
  await put(db, 'intel_events', event('NOVA', 'contract', 1, 3), event('NOVA', 'guidance_down', -1, 80), event('NOVA', 'guidance_down', -1, 3, { standing: 'reported' }));
  await put(db, 'intel_insiders', trade('NOVA', 'sale', '5', 900, 5, { planned: 1 }), trade('NOVA', 'buy', '5', 900, 5));
  await set('events', { on: false });
  await set('insiders', { on: false });
  expect(await titles()).toEqual([]);
  await put(db, 'intel_insiders', trade('NOVA', 'sale', '5', 900, 5));
  expect(await titles()).toEqual([['NOVA: sentiment turned worse', 'Rests on 1 insider trade.']]);
  await put(db, 'intel_events', event('NOVA', 'guidance_down', -1, 3), event('NOVA', 'accounting', -1, 3));
  await reported('NOVA', -1, ['one.example']);
  expect(await titles()).toEqual([['NOVA: sentiment turned worse', 'Rests on news from 1 known site, 2 filings and 1 insider trade.']]);
});

test('INT-063: a tone points a way only against the usual one of its name, by as much as in the readings', async () => {
  expect([pushOf({ direction: 0, tone: -TONE_TELLS } as StoryRow, 0), pushOf({ direction: null, tone: 1 + TONE_TELLS } as StoryRow, 1)]).toEqual([-0.1, expect.closeTo(0.1, 9)]);
  const sent = async (): Promise<number> => { await db.prepare('DELETE FROM notifications').run(); return (await tellAlerts(env, account, NOW)).told; };
  await put(db, 'intel_readings', reading('NOVA', 'overall', 0, 24 * 4), reading('NOVA', 'overall', -27, 1));
  await reported('NOVA', 0, THREE, 2, { tone: -2.5 });
  expect(await sent()).toBe(0); // what is usual for it isn't known
  await put(db, 'intel_counts', ...Array.from({ length: 30 }, (_, k) => ({ symbol: 'NOVA', hour: ago(24 * (k % 29) + 4 + (k === 29 ? 1 : 0)), stories: 1, articles: 2, sites: 1, tone_sum: -4, files: 4 })));
  expect(await sent()).toBe(0); // -2 is usual, and -2.5 hardly another tone
  await reported('NOVA', 0, THREE, 2, { tone: -3 });
  expect(await sent()).toBe(1);
});

test('INT-063: a sector, unusual news and a finding that news is behind need as many; one that prices are behind needs none', async () => {
  for (const kind of ALERTS) await set(kind, { level: 'low', names: 'all' });
  await put(db, 'intel_fetches', tried('gdelt', 1, 0.2));
  await put(db, 'intel_readings', reading('KITE', 'momentum', 4.25, 1, { level: 'unusual' }), reading('sector:Technology', 'sector', 20, 24 * 4), reading('sector:Technology', 'sector', -20, 1));
  await put(db, 'intel_insiders', trade('MERI', 'sale', '5', 900, 5)); // one sale among a sector's many names
  await put(db, 'intel_findings', finding('risk', 'KITE', 'elevated', 2, {}, { evidence: [{ kind: 'bar', id: 'a' }, { kind: 'story', id: 'b' }] }), finding('opportunity', 'QUIL', 'opportunity', 2, { strength: 72 }, { evidence: [{ kind: 'event', id: 'c' }] }), finding('risk', 'market', 'moderate', 2, {}, { evidence: [{ kind: 'reading', id: 'd' }] }), finding('risk', 'crypto', 'moderate', 2, {}, { evidence: [{ kind: 'bar', id: 'e' }] }));
  const kinds = async (): Promise<string[]> => { await db.prepare('DELETE FROM notifications').run(); await tellAlerts(env, account, NOW); return (await told()).filter(t => !['intel_more', 'intel_insiders'].includes(t.kind)).map(t => `${t.kind.slice(6)} ${t.symbol ?? ''}`.trim()).sort(); };
  expect(await kinds()).toEqual(['portfolio_risk']); // the coins' own, by their prices
  await reported('KITE', -1, THREE);
  await stories('KITE', 5);
  expect(await kinds()).toEqual(['news KITE', 'portfolio_risk', 'portfolio_risk', 'portfolio_risk KITE']);
  await reported('QUIL', 1, THREE);
  await reported('MERI', -1, ['one.example', 'two.example']);
  await reported('ZEPH', -1, ['three.example']);
  expect(await kinds()).toEqual(['news KITE', 'opportunity QUIL', 'portfolio_risk', 'portfolio_risk', 'portfolio_risk KITE', 'sector']);
});

test('INT-063: that much is written about a name needs to be as unusual by what known sites tell alone, and a filing stands in for none of them', async () => {
  const sent = async (): Promise<string[]> => { await db.prepare('DELETE FROM notifications').run(); await tellAlerts(env, account, NOW); return (await told()).filter(t => t.kind === 'intel_news').map(t => /Rests on [^.]*\./.exec(t.body)![0]); };
  await put(db, 'intel_readings', reading('NOVA', 'momentum', 6, 1, { level: 'unusual' }));
  // Nine stories from a site nobody knows, and a good contract filed two days ago beside them.
  await stories('NOVA', 9, 0);
  await reported('NOVA', 1, Array.from({ length: 9 }, () => 'unknown.example'));
  await put(db, 'intel_events', event('NOVA', 'contract', 1, 60));
  await put(db, 'intel_insiders', trade('NOVA', 'buy', '5', 900, 5));
  expect(await sent()).toEqual([]);
  // A name that is always written about: known sites tell of it every day, and the rest is that one site's.
  await reported('NOVA', 0, THREE);
  await stories('NOVA', 7);
  expect(await sent()).toEqual([]); // 7 of 16 stories: 2.6 times its usual day
  await stories('NOVA', 3, 1, 30);
  expect(await sent()).toEqual([]); // the day before counts in none of it
  await stories('NOVA', 2);
  expect(await sent()).toEqual(['Rests on news from 3 known sites.']); // 9 of 18: three times
  // As many from two of them.
  await db.prepare("DELETE FROM intel_mentions WHERE article_id IN (SELECT id FROM intel_articles WHERE owner_key = 'three.example')").run();
  expect(await sent()).toEqual([]);
});

test('INT-063: an event that is only reported needs three known sites that tell of that event; a filing about something else stands in for none', async () => {
  const sent = async (): Promise<string[]> => { await db.prepare('DELETE FROM notifications').run(); await tellAlerts(env, account, NOW); return (await told()).map(t => t.title); };
  await set('events', { level: 'low' });
  await put(db, 'intel_events', event('NOVA', 'deal', 1, 3, { standing: 'reported', source: 'gdelt' }), event('NOVA', 'buyback', 1, 60));
  await reported('NOVA', 1, THREE); // of something else
  await reported('NOVA', 1, ['one.example', 'two.example', 'unknown.example'], 2, { event_type: 'deal' });
  expect(await sent()).toEqual([]);
  await reported('NOVA', -1, ['three.example'], 2, { event_type: 'deal' });
  expect(await sent()).toEqual(['NOVA: takeover or merger reported']);
});

test('INT-064: before alerts are switched on each hour writes down what it would tell of every name, and nobody is told', async () => {
  await everyKind();
  await set('events', { on: false }); // what the Owner chose, and what they hold, is not looked at
  const was = settings.on.alerts; settings.on.alerts = false;
  const hour = async (now: string): Promise<string[]> => { const { told, note } = await countAlerts(env, account, now), all = note?.split('\n') ?? []; expect(all).toHaveLength(told); await put(db, 'intel_fetches', { id: now, source: 'alerts_counted', slot: now, ok: 1, note, started_at: now, finished_at: now }); return all; };
  const first = await hour(NOW);
  expect(first.map(l => l.split('|')[0]).sort()).toEqual(['disagreement:MERI:buy', 'earnings:MERI:2026-12-31', 'events:ORBT/USD:hack', 'insiders:ZEPH:sale', 'news:KITE', 'regulation:HELX:recall', 'risk:', 'sector:Technology:down', 'sentiment:LUMA:up', 'source:gdelt:', 'thesis:NOVA'].map(x => expect.stringContaining(x) as string));
  expect(first).toContain('sentiment:LUMA:up|high|1|4|0|0');
  expect(first.filter(l => l.split('|')[2] === '1')).toHaveLength(4);
  // The next hour finds what this one wrote, and the day's places for the phone are used up.
  await put(db, 'intel_events', event('QUIL', 'contract', 1, -0.5));
  expect(await hour(ago(-1))).toEqual(['events:QUIL:contract|elevated|0']);
  settings.on.alerts = was;
  expect(await told()).toEqual([]);
});

test('no alert of any kind names something held but the one name it is about: a locked phone shows these words', async () => {
  await put(db, 'equity_snapshots', { ...snapshot(account, { ...Object.fromEntries(Object.keys(COMPANIES).map(s => [s, 100_000])), 'ORBT/USD': 100_000 }), taken_at: NOW });
  await everyKind();
  await tellAlerts(env, account, NOW);
  const all = await told(), names = [...Object.entries(COMPANIES), ['ORBT/USD', 'Orbit']] as [string, string][];
  expect(new Set(all.map(t => t.kind))).toEqual(new Set([...ALERTS, 'more'].map(k => `intel_${k}`)));
  expect(all.flatMap(t => names.filter(([symbol, name]) => symbol !== t.symbol && [symbol.split('/')[0]!, name].some(word => `${t.title} ${t.body}`.includes(word))).map(([symbol]) => `${t.kind} names ${symbol}`))).toEqual([]);
  expect(all.find(t => t.kind === 'intel_sector')!.body).toContain('You hold 7 stocks in it.');
});

test('it keeps to the names and the level that were asked for, and to what is new since', async () => {
  const rows = (): Promise<void> => put(db, 'intel_events', event('NOVA', 'contract', 1, 3), event('NOVA', 'launch', 1, 3, { weight: 1 }), event('KITE', 'contract', 1, 3), event('LUMA', 'contract', 1, 3), event('NOVA', 'deal', 1, 3, { standing: 'reported' }));
  await rows();
  await reported('NOVA', 0, THREE, 2, { event_type: 'deal' });
  await put(db, 'watchlist_items', { account_id: account, slot: 1, symbol: 'KITE', updated_at: 'x' });
  const titles = async (): Promise<string[]> => { await db.prepare('DELETE FROM notifications').run(); await tellAlerts(env, account, NOW); return (await told()).map(t => t.title).sort(); };
  expect(await titles()).toEqual(['NOVA: contract']);
  await set('events', { level: 'moderate' });
  expect(await titles()).toEqual(['NOVA: contract', 'NOVA: product launch', 'NOVA: takeover or merger reported']);
  await set('events', { names: 'pinned' });
  expect(await titles()).toEqual(['KITE: contract']);
  await set('events', { names: 'all' });
  expect(await titles()).toEqual(['KITE: contract', 'LUMA: contract', 'NOVA: contract']);
  await set('events', { level: 'high', names: 'all' });
  expect(await titles()).toEqual([]);
  await set('events', { on: false });
  expect(await titles()).toEqual([]);
  // Changed an hour ago: what came three hours ago isn't told now.
  await set('events', { names: 'all' }, ago(1));
  expect(await titles()).toEqual([]);
});

test('one matter is one notice, however often it is looked at; it is told again when it gets graver', async () => {
  await put(db, 'intel_findings', finding('risk', 'NOVA', 'elevated', 1, { id: 'one' }));
  await put(db, 'intel_events', event('NOVA', 'lawsuit', -1, 1));
  await Promise.all(Array.from({ length: 5 }, () => tellAlerts(env, account, NOW)));
  const later = (hours: number): string => ago(-hours);
  for (const h of [1, 5, 20, 60]) await tellAlerts(env, account, later(h));
  expect((await told()).map(t => t.title).sort()).toEqual(['NOVA: elevated risk', 'NOVA: lawsuit']);
  const now = async (level: string, hours: number): Promise<{ told: number }> => { await db.prepare("UPDATE intel_findings SET level = ?, changed_at = ? WHERE id = 'one'").bind(level, later(hours)).run(); return tellAlerts(env, account, later(hours + 0.1)); };
  expect([(await now('high', 61)).told, (await now('elevated', 62)).told, (await now('high', 63)).told, (await now('critical', 64)).told]).toEqual([1, 0, 0, 1]);
});

test('a reading that swings around is told once in three days, and one silence of a source once', async () => {
  await put(db, 'intel_readings', reading('NOVA', 'overall', -30, 24 * 6), ...Array.from({ length: 10 }, (_, k) => reading('NOVA', 'overall', 10 + (k % 2) * 3, 10 - k)));
  await put(db, 'intel_fetches', tried('gdelt', 1, 5));
  await reported('NOVA', 1, THREE, 12);
  for (let h = 9; h >= 0; h--) await tellAlerts(env, account, ago(h));
  expect((await told()).map(t => t.title).sort()).toEqual(["GDELT doesn't answer", 'NOVA: sentiment turned better']);
});

test('at night nothing goes to the phone but what is critical for something held; the day before results is told by day', async () => {
  const night = '2026-12-30T23:10:00.000Z', morning = '2026-12-31T07:05:00.000Z';
  await put(db, 'intel_events', event('NOVA', 'bankruptcy', -1, 0, { weight: 3, fetched_at: '2026-12-30T23:00:00.000Z' }), event('NOVA', 'contract', 1, 0, { fetched_at: '2026-12-30T23:00:00.000Z' }), event('ORBT/USD', 'deal', 1, 0, { fetched_at: '2026-12-30T23:00:00.000Z' }), event('KITE', 'bankruptcy', -1, 0, { weight: 3, fetched_at: '2026-12-30T23:00:00.000Z' }));
  await put(db, 'earnings_events', { id: 'x', symbol: 'NOVA', event_date: '2027-01-01', hour: null, raw_id: 'r', fetched_at: '2026-12-29T22:00:00.000Z' });
  await set('events', { names: 'all' });
  expect(await tellAlerts(env, account, night)).toEqual({ told: 4, phone: 1 });
  expect((await told()).filter(t => t.silent === 0).map(t => t.title)).toEqual(['NOVA: bankruptcy']);
  expect(await tellAlerts(env, account, '2026-12-31T06:55:00.000Z')).toEqual({ told: 0, phone: 0 });
  expect(await tellAlerts(env, account, morning)).toEqual({ told: 1, phone: 1 });
  expect((await told()).at(-1)!.title).toBe('NOVA: results are near');
  // Without quiet hours an ordinary one goes at night too, and in summer the night is London's.
  await saveAlerts(env, account, { quiet: null }, night);
  await put(db, 'intel_events', event('NOVA', 'buyback', 1, 0, { fetched_at: '2026-12-31T23:00:00.000Z', announced_at: '2026-12-31T23:00:00.000Z' }));
  expect(await tellAlerts(env, account, '2026-12-31T23:10:00.000Z')).toEqual({ told: 1, phone: 1 });
  await saveAlerts(env, account, { quiet: { begins: '22:30', ends: '07:00' } }, night);
  const summer = (at: string): Promise<{ told: number; phone: number }> => put(db, 'intel_events', event('NOVA', 'launch', 1, 0, { announced_at: at, fetched_at: at })).then(() => tellAlerts(env, account, at));
  expect(await summer('2027-07-01T21:40:00.000Z')).toEqual({ told: 1, phone: 0 }); // 22:40 in London
  expect(await summer('2027-07-04T06:10:00.000Z')).toEqual({ told: 1, phone: 1 }); // 07:10
});

test('at most six a day to the phone, and the rest in one line; one place is kept for what is critical', async () => {
  await set('events', { names: 'all' });
  await put(db, 'intel_events', ...['NOVA', 'MERI', 'LUMA'].map(s => event(s, 'contract', 1, 1)));
  expect(await tellAlerts(env, account, NOW)).toEqual({ told: 3, phone: 3 });
  await put(db, 'intel_events', ...['KITE', 'HELX', 'VOLT'].map(s => event(s, 'contract', 1, 0)), event('KITE', 'deal', 1, 0));
  // One more alone, then the line about the two others; the second about KITE stands beside the first.
  expect(await tellAlerts(env, account, ago(-1))).toEqual({ told: 4, phone: 2 });
  expect((await told()).at(-1)).toMatchObject({ kind: 'intel_more', title: '2 more alerts on Intelligence', silent: 0 });
  await put(db, 'intel_events', event('ZEPH', 'contract', 1, -1));
  expect(await tellAlerts(env, account, ago(-2))).toEqual({ told: 1, phone: 0 });
  await put(db, 'intel_events', event('NOVA', 'bankruptcy', -1, -2, { weight: 3 }), event('QUIL', 'bankruptcy', -1, -2, { weight: 3 }));
  expect(await tellAlerts(env, account, ago(-3))).toEqual({ told: 2, phone: 1 });
  await put(db, 'intel_events', event('ORBT/USD', 'hack', -1, -3, { weight: 3 }));
  expect(await tellAlerts(env, account, ago(-4))).toEqual({ told: 1, phone: 0 });
  // The next day begins at nought.
  await put(db, 'intel_events', event('MERI', 'buyback', 1, -20));
  expect(await tellAlerts(env, account, ago(-20))).toEqual({ told: 1, phone: 1 });
  expect((await told()).filter(t => t.silent === 0)).toHaveLength(7);
});
