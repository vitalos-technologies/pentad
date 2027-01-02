// APP-108, APP-109, APP-112, APP-113, ALR-010, CMP-005: screens 07, 08, 11 and 12 on real data, and what their buttons change.
// Companies, stories and figures are invented.
import { env as bindings } from 'cloudflare:workers';
import { beforeEach, expect, test, vi } from 'vitest';
import { ukClock } from '@pentad/core/format';
import { AlertCentre, AlertSaved, Alerts, Calendar, ErrorBody, Marked, News, Notifications, ReadAll } from '@pentad/shared/schemas';
import type { NewsItem as Story, Stored } from '../src/providers/types.ts';
import { frontPage } from '../src/news/front-page.ts';
import { tellProposals } from '../src/run/end.ts';
import { ensureAccount } from '../src/storage/account.ts';
import { addAlert, pressOf, readAlerts } from '../src/storage/alerts.ts';
import { addNews } from '../src/storage/news.ts';
import { readCalendar, setReminder } from '../src/storage/read-calendar.ts';
import { watchedNames } from '../src/storage/watchlist.ts';
import { heldNames, pinnedNames, shownNames } from '../src/storage/names.ts';
import { newsOf, storedStories } from '../src/storage/read-news.ts';
import { ask, cameFrom, makeEnv, serveKeys } from './helpers.ts';

const DB = bindings.DB, RAW = bindings.RAW, env = makeEnv({ DATA_SOURCE: 'recorded' }), NOW = '2026-12-29T22:00:00.000Z';
let account = '';
let n = 0;
/** Every row here has a fixed date, so the clock has one too: a price or an event would grow too old by itself. */
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: Date.parse(NOW) }); serveKeys();
  await DB.batch(['universe_members', 'watchlist_items', 'news_items', 'news_symbols', 'saved_news', 'earnings_events', 'economic_events', 'reminders', 'notifications', 'price_alerts', 'bars_daily', 'idempotency_keys'].map(t => DB.prepare(`DELETE FROM ${t}`)));
  account = await ensureAccount(env);
  n++;
});
const name = (symbol: string, full: string, over: { step?: string; to?: string } = {}): Promise<unknown> => DB.prepare("INSERT INTO universe_members (id, universe_version, symbol, name, asset_class, grp, rank, qty_step, price_step, valid_from, valid_to) VALUES (?1, 'v', ?1, ?2, ?3, ?4, 1, '1', ?5, '2026-01-01', ?6)")
  .bind(symbol, full, symbol.includes('/') ? 'crypto' : 'us_equity', symbol.includes('/') ? 'crypto' : 'us', over.step ?? null, over.to ?? null).run();
const pin = (...symbols: string[]): Promise<unknown> => DB.batch(symbols.map((s, k) => DB.prepare("INSERT INTO watchlist_items (account_id, slot, symbol, updated_at) VALUES (?, ?, ?, 'x')").bind(account, k + 1, s)));
/** The newest snapshot counts, and none is ever removed. */
const hold = (...symbols: string[]): Promise<unknown> => DB.prepare("INSERT INTO equity_snapshots (id, account_id, taken_at, reason, value_cents, cash_cents, invested_cents, positions_json, created_at) VALUES (?1, ?2, ?3, 'close', 1, 1, 0, ?4, 'x')").bind(`s${n}`, account, `2026-12-29T21:${String(n).padStart(2, '0')}:00Z`, JSON.stringify(symbols.map(symbol => ({ symbol })))).run();
const send = (path: string, method: string, body?: unknown): Promise<Response> => ask(path, { method, env, headers: { origin: 'https://pentad-preview.example.workers.dev', 'idempotency-key': crypto.randomUUID(), 'content-type': 'application/json' }, ...(body !== undefined && { body: JSON.stringify(body) }) });

// ---- news ----
const story = (id: string, over: Partial<Story & Stored> = {}): Story & Stored => ({ provider: 'alpaca', providerId: id, kind: 'news', headline: `Story ${id}`, summary: 'Its summary.', source: 'Benzinga', author: 'A Writer', url: `https://news.example/${id}`, imageUrl: 'https://pictures.example/1.jpg', publishedAt: `2026-12-29T1${id}:00:00.000Z`, updatedAt: null, symbols: ['AAA'], rawId: 'r', fetchedAt: '2026-12-29T21:20:00.000Z', ...over });
const stored = async (which: 'recent' | 'saved' = 'recent') => { const held = await heldNames(DB, account); return storedStories(DB, { accountId: account, names: await shownNames(DB), held, own: [...new Set([...await pinnedNames(DB, account), ...held])] }, which, NOW); };
const said = (items: readonly { headline: string; names: readonly { symbol: string }[] }[]): string[] => items.map(i => `${i.names.map(x => x.symbol).join()} ${i.headline}`);
const edition = async () => (await frontPage(env, account, 'all', NOW)).edition!;

test('the evening\'s stories are those about a name in today\'s list, newest first; Your names has what is pinned or held', async () => {
  await name('AAA', 'Alpha Inc.'); await name('BBB', 'Beta Inc.'); await name('CCC', 'Gamma Inc.'); await name('OLD', 'Gone Inc.', { to: '2026-12-01' });
  await pin('AAA'); await hold('BBB');
  await addNews(DB, [story('1'), story('2', { symbols: ['BBB'] }), story('3', { symbols: ['CCC'] }), story('4', { symbols: ['OLD'] }), story('5', { publishedAt: '2026-12-26T21:59:00.000Z' })]);
  expect(said((await frontPage(env, account, 'names', NOW)).list)).toEqual(['BBB Story 2', 'AAA Story 1']);
  expect(said(await stored())).toEqual(['CCC Story 3', 'BBB Story 2', 'AAA Story 1']);
  expect(await stored('saved')).toEqual([]);
});

test('one story is one row: with his own stock first when it is about several, and once when two sources bring the same headline', async () => {
  await name('AAA', 'Alpha Inc.'); await name('BBB', 'Beta Inc.'); await pin('BBB'); await hold();
  await addNews(DB, [story('1', { symbols: ['AAA', 'BBB'], headline: 'Two sign a deal' }), story('2', { provider: 'finnhub', headline: 'Two sign a deal!', symbols: ['AAA'] })]);
  expect(await stored()).toHaveLength(1);
  await DB.prepare("DELETE FROM news_items WHERE provider = 'finnhub'").run();
  expect(said(await stored())).toEqual(['BBB,AAA Two sign a deal']);
});

test('Asset detail has the four newest about its own name, no older than three days, with no summary or picture', async () => {
  await addNews(DB, [...['1', '2', '3', '4', '5'].map(id => story(id, { publishedAt: `2026-12-29T1${id}:00:00.000Z` })), story('6', { symbols: ['BBB'] }), story('7', { source: 'Pentad' }), story('8', { publishedAt: '2026-12-20T10:00:00.000Z' })]);
  const news = await newsOf(DB, 'AAA', NOW);
  expect(news.map(i => i.headline)).toEqual(['Story 5', 'Story 4', 'Story 3', 'Story 2']);
  expect(news[0]).toEqual({ id: expect.any(String) as string, headline: 'Story 5', published_at: '2026-12-29T15:00:00.000Z', source: 'Benzinga', url: 'https://news.example/5', page: null });
  expect(await newsOf(DB, 'CCC', NOW)).toEqual([]);
});

test('the kind comes from the headline; a filing is a filing; the source is credited; no summary or picture address goes out', async () => {
  await name('AAA', 'Alpha Inc.'); await hold();
  await addNews(DB, [story('1', { headline: 'Bank raises price target on Alpha' }), story('2', { headline: 'Alpha posts fourth-quarter earnings' }), story('3', { headline: 'Alpha opens a site', source: null }), story('4', { provider: 'sec', kind: '8-K', headline: 'Alpha Inc. filed a form 8-K with the SEC', source: 'SEC EDGAR' })]);
  const all = await stored();
  expect(all.map(i => [i.kind, i.source])).toEqual([['filing', 'SEC EDGAR'], ['company', 'Alpaca'], ['earnings', 'Benzinga'], ['analyst', 'Benzinga']]);
  expect(JSON.stringify(all)).not.toMatch(/Its summary|pictures\.example|A Writer/);
});

test('a picture is named by its story and only when it is on the news provider\u2019s own host', async () => {
  await name('AAA', 'Alpha Inc.'); await pin('AAA');
  await addNews(DB, [story('1', { imageUrl: 'https://cdn.benzinga.com/a.jpg' }), story('2'), story('3', { imageUrl: null })]);
  const all = await stored();
  expect(all.map(i => [i.headline, i.image])).toEqual([['Story 3', null], ['Story 2', null], ['Story 1', `/api/pictures/${all[2]!.id}`]]);
});
test('a story of an outlet that calls itself one of our sources, or us, is not shown, in no section', async () => {
  await name('AAA', 'Alpha Inc.'); await pin('AAA');
  await addNews(DB, [story('1', { source: 'Pentad' }), story('2', { source: 'SEC' }), story('3', { source: 'Alpaca Headlines' }), story('4')]);
  await DB.prepare("INSERT INTO saved_news (account_id, news_id, saved_at) SELECT ?, id, 'x' FROM news_items").bind(account).run();
  for (const which of ['recent', 'saved'] as const) expect((await stored(which)).map(i => i.headline), which).toEqual(['Story 4']);
});
test('the story that leads says which check cited it, and only when its newest verdict did', async () => {
  await name('AAA', 'Alpha Inc.'); await hold();
  await addNews(DB, [story('1', { headline: 'Alpha &amp; Beta sign' }), story('2', { headline: 'Another' })]);
  const run = `news-run-${n}`, sheet = async (agent: string, cited: string[]): Promise<void> => {
    await RAW.put(`${run}-${agent}`, JSON.stringify({ items: [{ id: 'N1', kind: 'news', headline: 'Another' }, { id: 'N2', kind: 'news', headline: 'Alpha & Beta sign' }] }));
    await DB.batch([
      DB.prepare("INSERT INTO fact_sheets (id, run_id, symbol, agent, as_of, sheet_hash, item_count, r2_key, created_at) VALUES (?1, ?2, 'AAA', ?3, 'x', 'h', 2, ?1, 'x')").bind(`${run}-${agent}`, run, agent),
      DB.prepare("INSERT INTO verdicts (id, run_id, symbol, check_name, signal, label, cited, created_at) VALUES (?1, ?2, 'AAA', ?3, '+', 'Good', ?4, 'x')").bind(`${run}-${agent}`, run, agent, JSON.stringify(cited)),
    ]);
  };
  await DB.prepare("INSERT INTO runs (id, account_id, london_date, universe_version, rules_hash, prompt_version, created_at) VALUES (?, ?, ?, 'v', 'h', 'p', 'x')").bind(run, account, `2026-12-${String(n).padStart(2, '0')}`).run();
  await sheet('sentiment', ['N1']); await sheet('fundamentals', ['F1', 'N2']);
  expect((await edition()).lead).toMatchObject({ headline: 'Another', used_by: 'sentiment' });
  // A newer copy of it from a source that is not on the list was on no sheet: it is shown with its credit, and nobody used it (ADR-023).
  await addNews(DB, [story('3', { headline: 'Another', source: 'Sector Watch' })]);
  expect((await edition()).lead).toMatchObject({ headline: 'Another', source: 'Sector Watch', used_by: null });
  await DB.prepare("DELETE FROM news_items WHERE provider_id = '3'").run();
  await DB.prepare("DELETE FROM news_items WHERE provider_id = '2'").run();
  expect((await edition()).lead).toMatchObject({ used_by: 'fundamentals' });
});

test('a story is saved once, stays under Saved after it is old, and can be let go', async () => {
  await name('AAA', 'Alpha Inc.');
  await addNews(DB, [story('1', { publishedAt: '2026-10-01T10:00:00.000Z', symbols: ['AAA', 'BBB'] })]);
  const id = String(await DB.prepare('SELECT id FROM news_items').first('id'));
  for (let k = 0; k < 2; k++) expect(Marked.parse(await (await send(`/api/news/${id}/save`, 'POST')).json())).toMatchObject({ id, on: true, sample: false });
  const page = News.parse(await (await ask('/api/news?tab=saved', { env })).json());
  expect([page.edition, page.list.map(i => [i.headline, i.saved])]).toEqual([null, [['Story 1', true]]]);
  expect((await send(`/api/news/${id}/save`, 'DELETE')).status).toBe(200);
  expect(await stored('saved')).toEqual([]);
  expect((await send('/api/news/nothing/save', 'POST')).status).toBe(404);
});

// ---- calendar ----
const earnings = (symbol: string, date: string, hour: string | null, fetchedAt: string): Promise<unknown> => DB.prepare('INSERT INTO earnings_events (id, symbol, event_date, hour, fetched_at) VALUES (?, ?, ?, ?, ?)').bind(crypto.randomUUID(), symbol, date, hour, fetchedAt).run();
const release = (key: string, date: string, clock: string | null, fetchedAt = '2026-12-28T21:30:00.000Z'): Promise<unknown> => DB.prepare("INSERT INTO economic_events (id, event_key, title, event_date, time_london, source, fetched_at) VALUES (?, ?, 'US inflation', ?, ?, 'FRED', ?)").bind(crypto.randomUUID(), key, date, clock, fetchedAt).run();
const week = async (day: string | undefined, now = NOW, today = '2026-12-29'): Promise<unknown[]> => (await readCalendar(DB, account, await watchedNames(DB, account), day, today, now)).days.flatMap(d => d.events.map(e => [d.date, e.at, e.title, e.note, e.reminder]));

test('a week runs from Monday to Sunday: releases by the UK clock, then earnings by day, his own names first', async () => {
  await name('AAA', 'Alpha Inc.'); await name('BBB', 'Beta Inc.'); await pin('BBB'); await hold();
  for (const [s, d, h] of [['AAA', '2027-01-12', 'bmo'], ['BBB', '2027-01-12', 'amc'], ['AAA', '2027-01-18', 'amc']] as const) await earnings(s, d, h, '2026-12-29T21:30:00.000Z');
  await release('us_cpi', '2027-01-12', '13:30');
  const got = await readCalendar(DB, account, await watchedNames(DB, account), '2027-01-14', '2026-12-29', NOW);
  expect([got.days.map(d => d.date)[0], got.days.at(-1)!.date, got.selected]).toEqual(['2027-01-11', '2027-01-17', '2027-01-12']);
  expect(await week('2027-01-14')).toEqual([
    ['2027-01-12', '2027-01-12T13:30:00.000Z', 'US inflation', 'Economic release', false], ['2027-01-12', null, 'Beta Inc.', 'Earnings, after the US market closes', false], ['2027-01-12', null, 'Alpha Inc.', 'Earnings, before the US market opens', false],
  ]);
});

test('a date that moved is gone; a day that is over shows what was planned for it by then', async () => {
  await name('AAA', 'Alpha Inc.'); await hold();
  await earnings('AAA', '2026-12-29', 'amc', '2026-12-28T21:30:00.000Z');
  await earnings('AAA', '2027-01-05', 'amc', '2026-12-30T21:30:00.000Z');
  expect((await week('2026-12-29', '2026-12-31T10:00:00.000Z')).map(e => (e as string[])[0])).toEqual(['2026-12-29']);
  await earnings('AAA', '2027-01-07', null, '2027-01-02T21:30:00.000Z');
  expect(await week('2027-01-04', '2027-01-03T10:00:00.000Z')).toEqual([['2027-01-07', null, 'Alpha Inc.', 'Earnings', false]]);
  expect(await week('2027-01-04', '2027-01-20T10:00:00.000Z')).toEqual([['2027-01-07', null, 'Alpha Inc.', 'Earnings', false]]);
  expect(await week('2027-01-25', '2027-01-20T10:00:00.000Z')).toEqual([['2027-01-27', '2027-01-27T19:00:00.000Z', 'US interest rate decision', 'Federal Reserve, date not confirmed', false]]); // its own event, and no earnings
});

test('the Federal Reserve\u2019s decisions of 2027 stand at New York\u2019s time, also while only its clocks have changed, and say that the date is not confirmed', async () => {
  const seen: string[] = [];
  for (let day = '2027-01-04'; day < '2028'; day = new Date(Date.parse(day) + 7 * 86_400_000).toISOString().slice(0, 10)) for (const d of (await readCalendar(DB, account, await watchedNames(DB, account), day, '2026-12-29', NOW)).days) for (const e of d.events) { seen.push(`${e.at!} ${ukClock(e.at!)}`); expect([e.title, e.note, e.name]).toEqual(['US interest rate decision', 'Federal Reserve, date not confirmed', null]); }
  expect(seen).toEqual(['2027-01-27T19:00:00.000Z 19:00', '2027-03-17T18:00:00.000Z 18:00', '2027-04-28T18:00:00.000Z 19:00', '2027-06-09T18:00:00.000Z 19:00', '2027-07-28T18:00:00.000Z 19:00', '2027-09-15T18:00:00.000Z 19:00', '2027-11-17T19:00:00.000Z 19:00']);
});
test('in summer the UK clock is an hour ahead of UTC', async () => {
  await release('us_cpi', '2027-07-13', '13:30');
  expect((await week('2027-07-13'))[0]).toEqual(['2027-07-13', '2027-07-13T12:30:00.000Z', 'US inflation', 'Economic release', false]);
});

test('a reminder is half an hour before, or at eight that morning; once however often it is pressed; never for what is past or gone', async () => {
  await name('AAA', 'Alpha Inc.');
  await earnings('AAA', '2027-01-12', 'amc', '2026-12-29T21:30:00.000Z'); await release('us_cpi', '2027-07-13', '13:30'); await release('us_jobs', '2026-12-29', '13:30');
  const set = (id: string, on = true): Promise<string> => setReminder(DB, account, id, on, NOW, crypto.randomUUID());
  for (const id of ['earnings:AAA:2027-01-12', 'earnings:AAA:2027-01-12', 'economy:us_cpi:2027-07-13']) expect(await set(id)).toBe('done');
  expect((await DB.prepare('SELECT fire_at FROM reminders ORDER BY fire_at').all()).results.map(r => r.fire_at)).toEqual(['2027-01-12T08:00:00.000Z', '2027-07-13T12:00:00.000Z']);
  expect([await set('economy:us_jobs:2026-12-29'), await set('earnings:AAA:2027-01-13'), await set('earnings:ZZZ:2027-01-12'), await set('x'), await set('economy:us_cpi:2027-13-40')]).toEqual(['late', 'unknown', 'unknown', 'unknown', 'unknown']);
  expect((await readCalendar(DB, account, await watchedNames(DB, account), '2027-01-12', '2026-12-29', NOW)).reminders_set).toBe(2);
  await set('earnings:AAA:2027-01-12', false);
  expect((await readCalendar(DB, account, await watchedNames(DB, account), '2027-01-12', '2026-12-29', NOW)).reminders_set).toBe(1);
});

// ---- notifications ----
const tell = (id: string, kind: string, over: { category?: string; symbol?: string; link?: string; at?: string } = {}): Promise<unknown> => DB.prepare("INSERT INTO notifications (id, account_id, kind, category, title, body, symbol, link, dedupe_key, created_at) VALUES (?1, ?2, ?3, ?4, 'A title', 'A body', ?5, ?6, ?1, ?7)")
  .bind(id, account, kind, over.category ?? 'trades', over.symbol ?? null, over.link ?? '/orders', over.at ?? NOW).run();

test('notices are newest first, with a Review button only while the proposal waits; marking all read clears the count', async () => {
  await name('BTC/USD', 'Bitcoin', { step: '0.01' });
  const p = `np${n}`;
  await cameFrom(DB, p, account);
  await DB.prepare("INSERT INTO proposals (id, run_id, account_id, call_id, symbol, side, qty, order_type, reference_price, initial_status, mode, created_at) VALUES (?1, ?1, ?2, 'c', 'AAA', 'buy', '1', 'limit', '1', 'awaiting_approval', 'paper', '2026-12-29T21:00:00.000Z')").bind(p, account).run();
  await tellProposals(DB, account, p, '2026-12-29T21:00:00.000Z'); // as the evening writes it
  await tell('2', 'something_new', { category: 'alerts', symbol: 'BTC/USD', link: '/asset/BTC%2FUSD' });
  const read = async (): Promise<Notifications> => Notifications.parse(await (await ask('/api/notifications', { env })).json());
  expect((await read()).items.map(i => [i.id, i.kind, i.review, i.name?.sub ?? null, i.unread])).toEqual([['2', 'alert', false, 'Bitcoin · Crypto', true], [expect.any(String), 'proposal', true, expect.any(String), true]]);
  await DB.prepare("INSERT INTO proposal_events (id, proposal_id, status, created_at) VALUES (?1 || ':s', ?1, 'skipped', 'x')").bind(p).run();
  expect((await read()).items[1]!.review).toBe(false);
  expect(ReadAll.parse(await (await send('/api/notifications/read', 'POST')).json()).unread).toBe(0);
  const after = await read();
  expect([after.unread, after.items.some(i => i.unread)]).toEqual([0, false]);
});

// ---- price alerts ----
const none = async (): Promise<null> => null;
const close = (symbol: string, price: string): Promise<unknown> => DB.prepare("INSERT INTO bars_daily (symbol, session_date, open, high, low, close, volume, price_source, fetched_at) VALUES (?1, '2026-12-28', ?2, ?2, ?2, ?2, '1', ?3, '2026-12-29T01:00:00.000Z')").bind(symbol, price, symbol.includes('/') ? 'alpaca_us' : 'sip').run();

test.each([['412.6', '0.01', '0.1'], ['84.2', '0.01', '0.01'], ['5', '0.01', '0.01'], ['91000', '0.01', '10'], ['0.35', '0.0001', '0.0001'], ['0.00002', '0.000000001', '0.00000001']])('at %s, trading in %s, a press moves the target by %s', (price, finest, press) => {
  const units = (t: string): bigint => { const [a = '0', b = ''] = t.split('.'); return BigInt(a) * 1_000_000_000n + BigInt(b.padEnd(9, '0')); };
  expect(pressOf(units(price), units(finest))).toBe(units(press));
});

test('the form starts a little above the price; the newest price is used, and the last close when there is none', async () => {
  await name('AAA', 'Alpha Inc.'); await close('AAA', '412.6');
  expect(await readAlerts(DB, account, 'AAA', none, NOW)).toMatchObject({ name: 'Alpha Inc.', covered: true, form: { price: '412.6', priced_on: '2026-12-28', priced_at: null, price_step: '0.1', series: ['412.6'], suggested: { direction: 'above', target: '420.9', frequency: 'once', push: true } }, alerts: [] });
  expect(await readAlerts(DB, account, 'AAA', async () => ({ price: 400_000_000_000n, at: '2026-12-30T02:00:00Z' }), NOW)).toMatchObject({ form: { price: '400', priced_on: '2026-12-29', priced_at: '2026-12-30T02:00:00Z' } }); // evening in New York
  expect(await readAlerts(DB, account, 'ZZZ', none, NOW)).toBeNull();
});

test('an alert is made, listed and removed; one that has passed already is refused in words', async () => {
  await name('AAA', 'Alpha Inc.'); await close('AAA', '412.6');
  const want = { symbol: 'AAA', direction: 'above', target: '420.00', frequency: 'daily', push: false };
  const made = await send('/api/alerts', 'POST', want);
  expect(made.status).toBe(201);
  const { alert } = AlertSaved.parse(await made.json());
  expect(await DB.prepare('SELECT last_price_at AS at FROM price_alerts WHERE id = ?').bind(alert.id).first('at')).toBe('2026-12-28T21:00:00.000Z'); // the price's own time, so a split on the morning it is set counts
  expect(alert).toMatchObject({ ...want, target: '420' });
  expect(Alerts.parse(await (await ask('/api/alerts?symbol=AAA', { env })).json()).alerts).toEqual([alert]);
  for (const [change, says] of [[{ target: '410' }, 'AAA is already above $410.00. Nothing was changed.'], [{ direction: 'below', target: '412.6' }, 'AAA is already below $412.60. Nothing was changed.'], [{ symbol: 'ZZZ' }, 'Pentad does not cover this stock or coin, or has no price for it. Nothing was changed.']] as const) {
    const res = await send('/api/alerts', 'POST', { ...want, ...change });
    expect([res.status, ErrorBody.parse(await res.json()).error.message]).toEqual([422, says]);
  }
  expect((await send('/api/alerts', 'POST', { ...want, target: '-1' })).status).toBe(400);
  expect(AlertSaved.parse(await (await send(`/api/alerts/${alert.id}`, 'DELETE')).json()).alert.id).toBe(alert.id);
  expect((await send(`/api/alerts/${alert.id}`, 'DELETE')).status).toBe(404);
});

test('APP-241: every alert with its state: those that are set, by name, then those that are over; none that was removed, and none of another account', async () => {
  await name('AAA', 'Alpha Inc.'); await name('BBB', 'Beta Inc.');
  await DB.prepare("UPDATE universe_members SET valid_to = '2026-12-20' WHERE symbol = 'BBB'").run();
  const add = (id: string, symbol: string, direction: string, last: string | null, status = 'active', fired: string | null = null, seen = '2026-12-28T20:00:00.000Z', who = account): Promise<unknown> => DB.prepare(`INSERT INTO price_alerts
    (id, account_id, symbol, direction, target, frequency, push, created_at, status, last_fired_at, last_price, last_price_at) VALUES (?, ?, ?, ?, '100', 'daily', 0, '2026-12-20T10:00:00.000Z', ?, ?, ?, ?)`).bind(id, who, symbol, direction, status, fired, last, last && seen).run();
  await add('b', 'BBB', 'above', '99.99'); await add('at', 'AAA', 'above', '100'); await add('under', 'AAA', 'below', '100.01'); await add('beyond', 'AAA', 'below', '90', 'active', '2026-12-27T20:00:00.000Z'); await add('fresh', 'AAA', 'above', null);
  await add('told', 'AAA', 'above', '101', 'fired', '2026-12-26T20:00:00.000Z', '2026-12-26T20:00:00.000Z'); await add('cut', 'ZZZ', 'above', '50', 'split'); await add('gone', 'AAA', 'above', '1', 'removed'); await add('theirs', 'AAA', 'above', '1', 'active', null, undefined, 'somebody');
  const { alerts, most } = AlertCentre.parse(await (await ask('/api/alerts/all', { env })).json());
  expect([alerts.map(a => [a.id, a.state, a.covered, a.last_fired_at]), most]).toEqual([[
    ['at', 'past', true, null], ['beyond', 'past', true, '2026-12-27T20:00:00.000Z'], ['fresh', 'not_seen', true, null], ['under', 'waiting', true, null], ['b', 'waiting', false, null],
    ['cut', 'split', false, null], ['told', 'went_off', true, '2026-12-26T20:00:00.000Z'],
  ], 50]);
  expect(alerts[0]).toEqual({ id: 'at', symbol: 'AAA', logo: null, name: 'Alpha Inc.', covered: true, direction: 'above', target: '100', frequency: 'daily', push: false, state: 'past', last_fired_at: null, last_price: '100', last_price_at: '2026-12-28T20:00:00.000Z', created_at: '2026-12-20T10:00:00.000Z' });
});

test('a name that has left the list keeps its alerts: they are shown and can be removed, and no new one can be set; so it is without a price', async () => {
  await name('AAA', 'Alpha Inc.'); await close('AAA', '412.6'); await name('NEW', 'New Inc.');
  const alert = (id: string, symbol: string, who = account): Promise<unknown> => DB.prepare("INSERT INTO price_alerts (id, account_id, symbol, direction, target, frequency, push, created_at) VALUES (?, ?, ?, 'above', '500', 'always', 1, 'x')").bind(id, who, symbol).run();
  await alert('left', 'AAA'); await alert('new', 'NEW'); await alert('theirs', 'AAA', 'somebody');
  await DB.prepare("UPDATE universe_members SET valid_to = '2026-12-20' WHERE symbol = 'AAA'").run();
  const read = async (symbol: string): Promise<unknown> => { const a = Alerts.parse(await (await ask(`/api/alerts?symbol=${symbol}`, { env })).json()); return [a.covered, a.form, a.alerts.map(x => x.id)]; };
  expect([await read('AAA'), await read('NEW')]).toEqual([[false, null, ['left']], [true, null, ['new']]]);
  expect((await send('/api/alerts', 'POST', { symbol: 'AAA', direction: 'above', target: '600', frequency: 'once', push: false })).status).toBe(422);
  expect((await send('/api/alerts/theirs', 'DELETE')).status).toBe(404); // another account's
  expect((await send('/api/alerts/left', 'DELETE')).status).toBe(200);
  expect([(await send('/api/alerts/new', 'DELETE')).status, await read('NEW')]).toEqual([200, [true, null, []]]); // in the list, without a price: the screen says that, and not that it is not covered
  expect((await ask('/api/alerts?symbol=AAA', { env })).status).toBe(404); // nothing left to show
  expect(await DB.prepare("SELECT status FROM price_alerts WHERE id = 'theirs'").first('status')).toBe('active');
});

test('JRN-005: each change that went well is in the journal with what was asked, and a refused one is not', async () => {
  await name('AAA', 'Alpha'); await addNews(DB, [story('1')]);
  await DB.prepare("INSERT INTO bars_daily (symbol, session_date, open, high, low, close, volume, price_source, fetched_at) VALUES ('AAA', '2026-12-28', '100', '100', '100', '100', '1', 'sip', '2026-12-29T00:00:00.000Z')").run();
  const from = (await DB.prepare('SELECT COALESCE(MAX(rowid), 0) AS n FROM owner_actions').first<number>('n'))!, id = (await DB.prepare('SELECT id FROM news_items').first<string>('id'))!;
  const want = { symbol: 'AAA', target: '110', direction: 'above', frequency: 'once', push: false };
  const { alert } = AlertSaved.parse(await (await send('/api/alerts', 'POST', want)).json());
  await send('/api/alerts', 'POST', { ...want, target: '90' }); await send('/api/news/nothing/save', 'POST'); // both refused
  await send(`/api/alerts/${alert.id}`, 'DELETE'); await send(`/api/news/${id}/save`, 'POST'); await send(`/api/news/${id}/save`, 'DELETE');
  await send(`/api/alerts/${alert.id}`, 'DELETE'); await send(`/api/news/${id}/save`, 'DELETE'); await send('/api/notifications/read', 'POST'); // nothing left to change
  expect((await DB.prepare('SELECT action, subject_kind AS kind, subject_id AS id, shown_json AS shown FROM owner_actions WHERE rowid > ? ORDER BY rowid').bind(from).all<{ action: string; kind: string; id: string | null; shown: string }>()).results.map(r => [r.action, r.kind, r.id, JSON.parse(r.shown)])).toEqual([
    ['alert_added', 'alert', alert.id, want], ['alert_removed', 'alert', alert.id, {}], ['news_saved', 'news', id, {}], ['news_unsaved', 'news', id, {}]
  ]);
});

test('JRN-005: a reminder set and removed and a list read are in the journal, and what changed nothing is not', async () => {
  await name('AAA', 'Alpha'); await earnings('AAA', '2099-01-12', 'amc', '2026-12-29T21:30:00.000Z'); await tell('unread-1', 'order_filled');
  const from = (await DB.prepare('SELECT COALESCE(MAX(rowid), 0) AS n FROM owner_actions').first<number>('n'))!, id = 'earnings:AAA:2099-01-12';
  for (const method of ['POST', 'DELETE', 'DELETE']) expect((await send(`/api/reminders/${id}`, method)).status, method).toBe(200);
  for (const time of [1, 2]) expect((await send('/api/notifications/read', 'POST')).status, String(time)).toBe(200);
  expect((await DB.prepare('SELECT action, subject_kind AS kind, subject_id AS id FROM owner_actions WHERE rowid > ? ORDER BY rowid').bind(from).all()).results).toEqual([
    { action: 'reminder_set', kind: 'event', id }, { action: 'reminder_removed', kind: 'event', id }, { action: 'all_read', kind: 'notifications', id: null },
  ]);
});

test('fifty alerts are enough', async () => {
  await name('AAA', 'Alpha Inc.'); await close('AAA', '10');
  const add = (k: number): ReturnType<typeof addAlert> => addAlert(DB, account, { symbol: 'AAA', direction: 'above', target: '11', frequency: 'once', push: true }, `many-${k}`, none, NOW);
  for (let k = 0; k < 50; k++) expect(await add(k)).toHaveProperty('alert');
  expect(await add(50)).toEqual({ refused: 'full' });
});

// ---- the whole ----
test('with nothing real yet each of them says so; on the sample the sample answers', async () => {
  for (const path of ['/api/news', '/api/calendar', '/api/notifications', '/api/alerts?symbol=NOVA']) {
    expect((await ask(path, { env })).status, path).toBe(503);
    expect((await (await ask(path)).json<{ sample: boolean }>()).sample, path).toBe(true);
  }
  await name('AAA', 'Alpha Inc.');
  for (const [path, shape] of [['/api/news', News], ['/api/calendar', Calendar], ['/api/notifications', Notifications]] as const) expect(shape.parse(await (await ask(path, { env })).json()), path).toMatchObject({ sample: false });
  for (const path of ['/api/news?tab=x', '/api/calendar?week=x']) expect((await ask(path, { env })).status, path).toBe(400);
});
