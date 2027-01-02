import { env as bindings } from 'cloudflare:workers';
import { Hono } from 'hono';
import { beforeEach, expect, test, vi } from 'vitest';
import { Activity, AgentReport, Agents, AiUsage, AlertCentre, Alerts, AlertSaved, Allocation, ApproveResult, Asset, AssetIntelligence, Audit, Bars, BrokerPage, Calendar, CancelResult, Cash, ClosedPositions, ConfirmResult, DecisionJournal, Differences, Discover, ErrorBody, Health, Incident, IntelAlerts, IntelCrypto, IntelFeed, IntelFindings, Intelligence, IntelReport, IntelScorecard, IntelSectors, IntelSources, Limits, Lines, Marked, Menu, Movers, Names, News, NewsArticle, NoticeSettings, Notifications, Now, Orders, OrderStatus, PaperBalance, Passkeys, Performance, Portfolio, PortfolioHistory, Position, ProfitLoss, ProposalDetail, Proposals, Protection, PushDevices, PushKey, PushState, ReadAll, Reconciliation, ResearchCentre, Risk, Run, SavedLists, Schedule, Scorecard, SearchIndex, Security, SkipResult, Switched, System, Ticket, Today, Trades, WaitingList, Watchlist } from '@pentad/shared/schemas';
import { configProblems, SECRET_NAMES, whyNoBuys, type App, type Env } from '../src/env.ts';
import words from '../../../scripts/banned_words.yaml';
import { idempotent } from '../src/idempotency.ts';
import worker, { app } from '../src/index.ts';
import { ask, makeEnv, previewEnv, serveKeys } from './helpers.ts';
import { RULES } from '../../../scripts/secret_rules.mjs';

beforeEach(async () => { vi.restoreAllMocks(); serveKeys(); await bindings.DB.prepare('DELETE FROM idempotency_keys').run(); });

/** Every read: its route, an address that has an answer, and the shape of that answer. */
const ROUTES = [
  ['/api/health', '/api/health', Health], ['/api/now', '/api/now', Now], ['/api/activity', '/api/activity?filter=orders', Activity], ['/api/paper-balance', '/api/paper-balance', PaperBalance], ['/api/today', '/api/today', Today], ['/api/menu', '/api/menu', Menu], ['/api/notification-settings', '/api/notification-settings', NoticeSettings], ['/api/security', '/api/security', Security], ['/api/search', '/api/search', SearchIndex], ['/api/names', '/api/names', Names], ['/api/lines', '/api/lines', Lines],
  ['/api/portfolio', '/api/portfolio', Portfolio], ['/api/positions/:symbol', '/api/positions/MERI?range=1M', Position],
  ['/api/allocation', '/api/allocation', Allocation], ['/api/profit-loss', '/api/profit-loss?range=30', ProfitLoss],
  ['/api/portfolio-history', '/api/portfolio-history', PortfolioHistory], ['/api/performance', '/api/performance?range=90', Performance],
  ['/api/agents', '/api/agents', Agents], ['/api/passkeys', '/api/passkeys', Passkeys], ['/api/universe/waiting', '/api/universe/waiting', WaitingList], ['/api/differences', '/api/differences', Differences], ['/api/proposals', '/api/proposals', Proposals], ['/api/proposals/:id', '/api/proposals/prop_demo_nova', ProposalDetail],
  ['/api/discover', '/api/discover?period=week', Discover], ['/api/movers', '/api/movers?period=week', Movers], ['/api/watchlist', '/api/watchlist?add=LUMA', Watchlist], ['/api/alerts', '/api/alerts?symbol=NOVA', Alerts], ['/api/alerts/all', '/api/alerts/all', AlertCentre],
  ['/api/assets/:symbol', '/api/assets/NOVA', Asset], ['/api/assets/:symbol/bars', '/api/assets/NOVA/bars?range=3M', Bars], ['/api/assets/:symbol/ticket', '/api/assets/NOVA/ticket', Ticket],
  ['/api/intelligence', '/api/intelligence', Intelligence], ['/api/intelligence/feed', '/api/intelligence/feed?before=2026-12-28T00:00:00.000Z~sample', IntelFeed], ['/api/intelligence/assets/:symbol', '/api/intelligence/assets/NOVA', AssetIntelligence],
  ['/api/intelligence/sectors', '/api/intelligence/sectors', IntelSectors], ['/api/intelligence/crypto', '/api/intelligence/crypto', IntelCrypto], ['/api/intelligence/findings', '/api/intelligence/findings', IntelFindings], ['/api/intelligence/sources', '/api/intelligence/sources', IntelSources],
  ['/api/intelligence/scorecard', '/api/intelligence/scorecard', IntelScorecard], ['/api/intelligence/reports/:id', '/api/intelligence/reports/sample-NOVA-2026-12-27', IntelReport], ['/api/intelligence/alerts', '/api/intelligence/alerts', IntelAlerts],
  ['/api/articles/:id', '/api/articles/economy-us-cpi-2026-12-16', NewsArticle],
  ['/api/limits', '/api/limits', Limits], ['/api/lists', '/api/lists', SavedLists], ['/api/closed-positions', '/api/closed-positions', ClosedPositions], ['/api/trades', '/api/trades?filter=buys', Trades], ['/api/risk', '/api/risk', Risk], ['/api/cash', '/api/cash?filter=trades', Cash], ['/api/broker', '/api/broker', BrokerPage], ['/api/incidents/:id', '/api/incidents/demo', Incident], ['/api/protection', '/api/protection', Protection], ['/api/reconciliation', '/api/reconciliation', Reconciliation], ['/api/runs/:id', '/api/runs/latest', Run], ['/api/research', '/api/research', ResearchCentre], ['/api/research/:symbol', '/api/research/NOVA', AgentReport], ['/api/decisions', '/api/decisions', DecisionJournal], ['/api/ai-usage', '/api/ai-usage', AiUsage], ['/api/system', '/api/system', System], ['/api/audit', '/api/audit?filter=trading', Audit], ['/api/schedule', '/api/schedule', Schedule], ['/api/scorecard', '/api/scorecard?range=30', Scorecard], ['/api/news', '/api/news?tab=all', News],
  ['/api/calendar', '/api/calendar?week=2027-02-03', Calendar], ['/api/notifications', '/api/notifications', Notifications],
  ['/api/orders', '/api/orders', Orders], ['/api/push/key', '/api/push/key', PushKey], ['/api/push/devices', '/api/push/devices', PushDevices], ['/api/orders/:id', '/api/orders/demo', OrderStatus],
] as const;
/** The one read that is not JSON. */
const CSV = '/api/orders/export.csv', TRADES_CSV = '/api/trades/export.csv';
/** Bytes and no JSON: pictures.test.ts. */
const PICTURE = '/api/pictures/:id';
/** A line that stays open, with what it says checked on both sides (test/live.test.ts). */
const STREAM = '/api/live';
const READS = [...ROUTES.map(([, path]) => path), CSV, TRADES_CSV];

test('API-004: every read has a schema here, and its answer matches it', async () => {
  const routes = app.routes.filter(r => r.method === 'GET' && r.path.startsWith('/api/')).map(r => r.path);
  expect(routes.sort()).toEqual([...ROUTES.map(([route]) => route), CSV, TRADES_CSV, PICTURE, STREAM].sort());
  for (const [, path, schema] of ROUTES) {
    const answer: unknown = await (await ask(path)).json(), body = schema.parse(answer);
    expect(body, path).toEqual(answer); // nothing the schema does not name, such as a provider's own fields (API-011)
    expect([path, body.sample]).toEqual([path, true]); // one source for all that a screen asks for (CMP-004)
    expect(body.mode).toBe('paper'); // API-003
    expect(Date.parse(body.as_of)).toBeGreaterThan(0);
  }
});

test('Today is the mockup, in cents and basis points', async () => {
  const body = Today.parse(await (await ask('/api/today')).json());
  expect(body.sample).toBe(true);
  expect(body.portfolio).toEqual({ value_cents: 10_242_000, since_start_bps: 242, benchmark_bps: 110, last_day: null });
  expect(body.equity.pentad_cents.at(-1)).toBe(10_242_000);
  expect(body.equity.benchmark_cents).toHaveLength(body.equity.pentad_cents.length);
  expect(body.proposals).toEqual({ waiting: 1, first: { side: 'buy', symbol: 'NOVA', weight_bps: 400 } });
  expect(body.watchlist.map(w => [w.symbol, w.price, w.change_bps, w.call])).toEqual([
    ['NOVA', '412.60', 180, 'buy'], ['MERI', '196.02', 90, 'hold'], ['ORBT', '57.30', 40, 'hold'], ['HELX', '88.14', -60, 'hold'], ['KITE', '23.75', -290, 'sell'],
  ]);
});

test('Portfolio and Position are the mockup, and the figures agree with each other', async () => {
  const p = Portfolio.parse(await (await ask('/api/portfolio')).json());
  expect([p.value_cents, p.invested_cents, p.cash_cents]).toEqual([10_242_000, 1_797_780, 8_444_220]);
  expect(p.invested_cents! + p.cash_cents!).toBe(p.value_cents);
  expect(p.holdings.reduce((sum, h) => sum + h.value_cents!, 0)).toBe(p.invested_cents);
  expect(p.mix).toEqual([{ symbol: 'MERI', pct: 44 }, { symbol: 'ORBT', pct: 32 }, { symbol: 'HELX', pct: 24 }]);
  for (const h of p.holdings) {
    const one = Position.parse(await (await ask(`/api/positions/${h.symbol}`)).json());
    expect([one.value_cents, one.return_bps, one.series.range, one.series.prices.at(-1)]).toEqual([h.value_cents, h.return_bps, 'All', one.last_price]);
    expect(one.series.days).toHaveLength(one.series.prices.length);
  }
});

test('Position: a name that is not held is 404, and a range that does not exist is 400', async () => {
  for (const [path, status] of [['/api/positions/NOVA', 404], ['/api/positions/nothing', 404], ['/api/positions/MERI?range=5Y', 400]] as const) {
    const res = await ask(path);
    expect(res.status).toBe(status);
    ErrorBody.parse(await res.json());
  }
});

/** Every change the app can send, the shape of its answer, and one that is about nothing. */
const CHANGES = [
  ['POST', '/api/proposals/prop_demo_nova/approve', ApproveResult], ['POST', '/api/proposals/prop_demo_nova/confirm', ConfirmResult], ['POST', '/api/proposals/prop_demo_nova/skip', SkipResult],
  ['POST', '/api/orders/demo/cancel', CancelResult], ['POST', '/api/switch', Switched], ['POST', '/api/news/news_demo_1/save', Marked], ['DELETE', '/api/news/news_demo_1/save', Marked], ['POST', '/api/reminders/event_demo_2027-01-12_0', Marked], ['DELETE', '/api/reminders/event_demo_2027-01-12_0', Marked],
  ['POST', '/api/notifications/read', ReadAll], ['POST', '/api/push/subscribe', PushState], ['DELETE', '/api/push/subscribe', PushState],
] as const;
/** What Review order shows for the two sample proposals. */
const ORDERS_SHOWN = { nova: { qty: '9.895', limit_price: '414.00', stop_price: '379.60', max_cost_cents: 409_653, proof: null }, orbt: { qty: '212.379', limit_price: '57.87', stop_price: '52.72', max_cost_cents: 1_229_037, proof: null } };
let n = 0;
const change1 = async (method: string, path: string, DATA_SOURCE: Env['DATA_SOURCE'] = 'demo', body = path.endsWith('/confirm') ? JSON.stringify(ORDERS_SHOWN[path.includes('orbt') ? 'orbt' : 'nova']) : '{"state":"on"}'): Promise<Response> => {
  // The limit of 10 a minute has its own tests; here each change starts a fresh minute.
  await bindings.DB.prepare('DELETE FROM idempotency_keys').run();
  return ask(path, { method, body, headers: { origin: ORIGIN, 'Idempotency-Key': `change-${n++}-xxxxxxxxxxxx` }, env: makeEnv({ DATA_SOURCE }) });
};

test('on the sample data every change answers in its shape, and the journal stays empty', async () => {
  for (const [method, path, schema] of CHANGES) schema.parse(await (await change1(method, path)).json());
  for (const table of ['orders', 'order_events', 'proposal_events', 'owner_actions', 'switch_events', 'push_subscriptions']) expect(await bindings.DB.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first('n'), table).toBe(0);
});

test('on any other data every change is refused and says nothing was changed', async () => {
  // The switch and the phones are built: test/broker/reconcile.test.ts and push.test.ts.
  for (const DATA_SOURCE of ['live', 'recorded'] as const) for (const [k, [method, path]] of CHANGES.filter(c => c[1] !== '/api/switch' && !c[1].startsWith('/api/push/')).entries()) {
    if (k === 0) await bindings.DB.prepare('DELETE FROM idempotency_keys').run(); // a minute later: ten changes a minute (API-005)
    const res = await change1(method, path, DATA_SOURCE);
    // Stories, reminders, notices and price alerts are built: they are refused because there is nothing real to change here.
    const why = /^\/api\/(news|reminders|notifications|alerts)\b/.test(path) ? 'There is no real data yet.' : 'This is not built yet.';
    expect([path, res.status, ErrorBody.parse(await res.json()).error.message]).toEqual([path, 503, `${why} Nothing was changed.`]);
  }
});

test('a change about nothing is 404, one that makes no sense is 400, and a blocked proposal gives no order', async () => {
  for (const path of ['/api/proposals/none/approve', '/api/proposals/none/confirm', '/api/proposals/none/skip', '/api/orders/none/cancel']) expect((await change1('POST', path)).status, path).toBe(404);
  for (const body of ['', '{}', '{"state":"yes"}', '{"state":"off"}', '{"state":"off","ends":"x","more":1}', '{"state":"off","ends":"x","proof":"yes"}', '{"on":true}']) expect((await change1('POST', '/api/switch', 'demo', body)).status, body).toBe(400);
  for (const body of ['{"state":"on","ends":"x"}', '{"state":"on","more":1}']) expect((await change1('POST', '/api/switch', 'demo', body)).status, body).toBe(200); // a Stop always works
  expect(ConfirmResult.parse(await (await change1('POST', '/api/proposals/prop_demo_orbt/confirm')).json()).order_id).toBeNull();
});

test('a coin\'s name, slash and all, reaches its route when it is encoded', async () => {
  for (const [path, code] of [['/api/assets/BTC%2FUSD', 'not_in_universe'], ['/api/assets/BTC%2FUSD/bars', 'not_in_universe'], ['/api/alerts?symbol=BTC%2FUSD', 'not_in_universe'], ['/api/positions/BTC%2FUSD', 'not_held'], ['/api/assets/BTC/USD', 'not_found']] as const) {
    expect([path, ErrorBody.parse(await (await ask(path)).json()).error.code]).toEqual([path, code]);
  }
  expect((await ask('/api/assets/%4EOVA')).status).toBe(200); // the route reads the name decoded
});

test('a notification leads to a place in the app, a coin\'s screen included, and nowhere else', async () => {
  const body = Notifications.parse(await (await ask('/api/notifications')).json());
  const fits = (link: string): boolean => Notifications.safeParse({ ...body, items: [{ ...body.items[0]!, link }] }).success;
  for (const link of ['/asset/BTC%2FUSD', '/asset/BTC%2FUSD/chart', '/portfolio/ETH%2FUSD', '/orders?q=NOVA', '/']) expect([link, fits(link)]).toEqual([link, true]);
  for (const link of ['//evil.example', '/%2Fevil.example', '/%2F%2Fevil.example', '/asset/%2FBTC', '/asset/BTC%2F', '/asset/BTC%2F%2FUSD', '/asset/BTC%5CUSD', '/asset/BTC%2fUSD', '/\\evil.example', 'https://evil.example', 'javascript:alert(1)', '']) expect([link, fits(link)]).toEqual([link, false]);
});

test('an order by hand is switched off: on real data the ticket says so, and nothing can be made (ADR-036)', async () => {
  expect((await ask('/api/assets/ZZZ/ticket')).status).toBe(404);
  for (const source of ['live', 'recorded'] as const) {
    const res = await ask('/api/assets/NOVA/order', { method: 'POST', headers: { 'idempotency-key': `off-${source}`.padEnd(16, 'x'), origin: 'https://pentad-preview.example.workers.dev' }, body: JSON.stringify({ side: 'sell' }), env: makeEnv({ DATA_SOURCE: source }) });
    expect([source, res.status, ErrorBody.parse(await res.json()).error.code]).toEqual([source, 409, 'practice']);
  }
  expect(app.routes.filter(r => r.method !== 'GET' && /\/(?:assets|ticket|order$)/.test(r.path)).map(r => r.path)).toEqual(['/api/assets/:symbol/order']);
});

test('the market screens: a wrong range or period is 400, a name Pentad does not cover is 404', async () => {
  for (const [path, status] of [['/api/assets/NOVA/bars?range=5Y', 400], ['/api/discover?period=year', 400], ['/api/assets/ZZZ', 404], ['/api/assets/ZZZ/bars', 404], ['/api/alerts?symbol=ZZZ', 404], ['/api/alerts', 404], ['/api/assets/constructor', 404]] as const) {
    const res = await ask(path);
    expect([path, res.status]).toEqual([path, status]);
    ErrorBody.parse(await res.json());
  }
});

test('every name in the sample has its screens, and its chart ends at its price', async () => {
  const { names, movers } = Discover.parse(await (await ask('/api/discover')).json());
  expect(movers).toEqual(['LUMA', 'KITE', 'NOVA', 'VOLT', 'ORBT']);
  for (const { symbol, price } of names) {
    const asset = Asset.parse(await (await ask(`/api/assets/${symbol}`)).json());
    const { bars, average } = Bars.parse(await (await ask(`/api/assets/${symbol}/bars`)).json());
    expect([symbol, asset.price, asset.series.prices.at(-1), bars.at(-1)!.close]).toEqual([symbol, price, price, price]);
    expect([asset.series.average.length, asset.series.days.length, average.length]).toEqual([asset.series.prices.length, asset.series.prices.length, bars.length]);
    for (const b of bars) expect(Number(b.low) <= Math.min(Number(b.open), Number(b.close)) && Number(b.high) >= Math.max(Number(b.open), Number(b.close)), JSON.stringify(b)).toBe(true);
    expect(bars.map(b => b.at)).toEqual(bars.map(b => b.at).sort());
    Alerts.parse(await (await ask(`/api/alerts?symbol=${symbol}`)).json());
  }
});

test('saving the watchlist and an alert: what is taken, what is refused, and nothing is stored', async () => {
  const put = (symbols: unknown, source?: Env['DATA_SOURCE']): Promise<Response> => change1('PUT', '/api/watchlist', source, JSON.stringify({ symbols }));
  expect(Watchlist.parse(await (await put(['LUMA', 'NOVA'])).json()).items.map(i => i.symbol)).toEqual(['LUMA', 'NOVA']);
  for (const [symbols, status] of [[['NOVA', 'NOVA'], 400], ['NOVA', 400], [['nova'], 400], [['ZZZ'], 422], [['NOVA', 'MERI', 'ORBT', 'HELX', 'KITE', 'LUMA'], 422]] as const) expect((await put(symbols)).status, JSON.stringify(symbols)).toBe(status);
  const alert = { symbol: 'NOVA', direction: 'above', target: '420.00', frequency: 'once', push: true };
  const post = (body: object, source?: Env['DATA_SOURCE']): Promise<Response> => change1('POST', '/api/alerts', source, JSON.stringify(body));
  expect(AlertSaved.parse(await (await post(alert)).json()).alert).toMatchObject(alert);
  for (const [more, status] of [[{ target: '-1' }, 400], [{ direction: 'sideways' }, 400], [{ frequency: 'hourly' }, 400], [{ symbol: 'ZZZ' }, 422]] as const) expect((await post({ ...alert, ...more })).status, JSON.stringify(more)).toBe(status);
  expect((await post(alert, 'live')).status).toBe(503);
  for (const table of ['watchlist_items', 'price_alerts']) expect(await bindings.DB.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first('n'), table).toBe(0);
});

test('the report screens: what is refused, and the figures against each other', async () => {
  for (const [path, status] of [['/api/runs/none', 404], ['/api/scorecard?range=7', 400], ['/api/news?tab=Markets', 400], ['/api/calendar?week=2027-02-31', 400], ['/api/calendar?week=soon', 400], ['/api/calendar?week=', 400]] as const) {
    const res = await ask(path);
    expect([path, res.status]).toEqual([path, status]);
    ErrorBody.parse(await res.json());
  }
  for (const path of ['/api/news/none/save', '/api/reminders/none']) expect((await change1('POST', path)).status, path).toBe(404);
  const { days } = Calendar.parse(await (await ask('/api/calendar?week=2027-02-28')).json());
  expect([days[0]!.date, days[6]!.date]).toEqual(['2027-02-22', '2027-02-28']); // a Sunday belongs to the week before it
  const all = Scorecard.parse(await (await ask('/api/scorecard')).json());
  expect([all.pentad_bps, all.benchmark_bps]).toEqual([242, 110]);
  const seen = Notifications.parse(await (await ask('/api/notifications')).json());
  expect(seen.items.filter(n => n.unread)).toHaveLength(seen.unread);
  expect(seen.unread).toBe(Menu.parse(await (await ask('/api/menu')).json()).unread);
});

test('confirm refuses an order that is not the one proposed', async () => {
  for (const change of [{ qty: '98.95' }, { limit_price: '415.00' }, { limit_price: null }, { stop_price: '1.00' }, { max_cost_cents: 409_654 }]) {
    const res = await change1('POST', '/api/proposals/prop_demo_nova/confirm', 'demo', JSON.stringify({ ...ORDERS_SHOWN.nova, ...change }));
    expect([res.status, ErrorBody.parse(await res.json()).error.code], JSON.stringify(change)).toEqual([409, 'screen_differs']);
  }
  for (const body of ['', '{}', JSON.stringify({ ...ORDERS_SHOWN.nova, extra: 1 })]) expect((await change1('POST', '/api/proposals/prop_demo_nova/confirm', 'demo', body)).status, body).toBe(400);
});

test('the order screens are the mockup, and their figures agree with each other', async () => {
  const { proposal: p, cash_before_cents, cash_after_cents } = ProposalDetail.parse(await (await ask('/api/proposals/prop_demo_nova')).json());
  expect([p.qty, p.limit_price, p.max_cost_cents, cash_before_cents, cash_after_cents]).toEqual(['9.895', '414.00', 409_653, 8_444_220, 8_034_567]);
  expect(cash_before_cents! - p.max_cost_cents!).toBe(cash_after_cents);
  const { orders } = Orders.parse(await (await ask('/api/orders')).json());
  for (const o of orders) expect(OrderStatus.parse(await (await ask(`/api/orders/${o.id}`)).json()).order).toEqual(o);
  expect(orders.map(o => o.created_at)).toEqual(orders.map(o => o.created_at).sort().reverse());
  // ADR-015: a coin buy is a limit order.
  expect(orders.filter(o => o.unit === 'units' && o.side === 'buy').map(o => o.order_type)).toEqual(['limit']);
  for (const path of ['/api/proposals/none', '/api/orders/none']) expect((await ask(path)).status).toBe(404);
});

test('the activity file has a line per order and nothing a spreadsheet would run', async () => {
  const res = await ask(CSV);
  expect(res.headers.get('content-type')).toContain('text/csv');
  expect(res.headers.get('content-disposition')).toContain('attachment');
  const lines = (await res.text()).trimEnd().split('\r\n');
  expect(lines).toHaveLength(6);
  expect(lines[1]).toBe('2026-12-28T21:46:00Z,demo,order,NOVA,buy,limit,9.895,0,shares,queued,');
  for (const cell of lines.flatMap(l => l.split(','))) expect(cell).not.toMatch(/^[=+\-@]/);
});

/** The reads that answer from the database (screens.test.ts). With nothing in it they say what is not known. */
const REAL = ['/api/notification-settings', '/api/security', '/api/search', '/api/paper-balance', '/api/limits', '/api/lists', '/api/closed-positions', '/api/trades?filter=buys', '/api/broker', '/api/cash?filter=trades', '/api/protection', '/api/risk', '/api/protection', '/api/reconciliation', '/api/schedule', '/api/names', '/api/activity?filter=orders', '/api/research', '/api/decisions', '/api/ai-usage', '/api/system', '/api/audit?filter=trading', '/api/differences', '/api/passkeys', '/api/universe/waiting', '/api/push/key', '/api/push/devices', '/api/watchlist?add=LUMA', '/api/portfolio', '/api/allocation', '/api/profit-loss?range=30', '/api/portfolio-history', '/api/performance?range=90', '/api/now', '/api/today', '/api/menu', '/api/agents', '/api/runs/latest', '/api/proposals', '/api/orders', '/api/scorecard?range=30'];
/** One thing by its id: the sample's ids are not in the database. */
const BY_ID = ['/api/incidents/demo', '/api/articles/economy-us-cpi-2026-12-16', '/api/research/NOVA', '/api/proposals/prop_demo_nova', '/api/orders/demo'];
test('on real data no screen shows the sample: it answers from the database, or says that there is no data yet', async () => {
  for (const DATA_SOURCE of ['live', 'recorded'] as const) for (const path of READS.slice(1)) {
    const res = await ask(path, { env: makeEnv({ DATA_SOURCE }) });
    if (REAL.includes(path)) { expect([path, res.status, (await res.json<{ sample: boolean }>()).sample]).toEqual([path, 200, false]); continue; }
    if (BY_ID.includes(path)) { expect([path, res.status]).toEqual([path, 404]); continue; }
    if (path === CSV || path === TRADES_CSV) { expect([res.status, (await res.text()).trimEnd().split('\r\n').length, res.headers.get('content-disposition')]).toEqual([200, 1, `attachment; filename="pentad-${path === CSV ? 'activity' : 'trades'}.csv"`]); continue; }
    expect(res.status).toBe(503);
    expect(ErrorBody.parse(await res.json())).toMatchObject({ error: { code: 'no_data_yet' }, mode: 'paper' });
  }
});

test('API-002: a read changes nothing', async () => {
  const count = async (): Promise<unknown> => {
    const { results } = await bindings.DB.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE '\\_cf%' ESCAPE '\\' AND name NOT LIKE 'sqlite%'").all<{ name: string }>();
    return Promise.all(results.map(async r => [r.name, await bindings.DB.prepare(`SELECT COUNT(*) AS n FROM "${r.name}"`).first('n')]));
  };
  const before = await count();
  for (const path of READS) await ask(path);
  expect(await count()).toEqual(before);
});

const KEY = 'k'.repeat(20);
const ORIGIN = 'https://pentad-preview.example.workers.dev';
const change = (key: string | null, body = '{"a":1}'): RequestInit => ({ method: 'POST', body, headers: { origin: ORIGIN, ...(key && { 'Idempotency-Key': key }) } });

test('a change that does not come from our own page is refused before anything is done', async () => {
  const { app: probe, ran } = counting();
  for (const origin of [undefined, 'null', '', 'https://evil.example', `${ORIGIN}.evil.example`, ORIGIN.replace('https', 'http'), 'https://pentad.example.workers.dev']) {
    const headers = { 'Idempotency-Key': KEY, ...(origin !== undefined && { origin }) };
    for (const method of ['POST', 'PUT', 'DELETE']) expect((await ask('/api/probe', { method, headers, app: probe })).status, `${method} ${origin}`).toBe(403);
  }
  expect(ran()).toBe(0);
});

test('on our own address a change from a neighbour is refused as well: the browser counts them as the same site', async () => {
  const { app: probe, ran } = counting(), own = 'https://pentad.vitalos.co.uk';
  const from = async (origin: string): Promise<number> => (await ask('/api/probe', { method: 'POST', origin: own, headers: { 'Idempotency-Key': KEY, origin }, app: probe })).status;
  for (const origin of ['https://vitalos.co.uk', 'https://x.vitalos.co.uk', 'https://x.pentad.vitalos.co.uk', 'http://pentad.vitalos.co.uk', ORIGIN]) expect(await from(origin), origin).toBe(403);
  expect(ran()).toBe(0);
  expect(await from(own)).not.toBe(403);
});

test('API-002: a change without a key is refused', async () => {
  for (const key of [null, 'short', 'has a space in it 1234']) {
    const res = await ask('/api/today', change(key));
    expect(res.status).toBe(400);
    expect(ErrorBody.parse(await res.json()).error.code).toBe('no_idempotency_key');
  }
});

/** A route that counts how often it really ran: Phase 0 has no changing route of its own. */
const counting = (): { app: { fetch: typeof worker.fetch }; ran: () => number } => {
  let n = 0;
  const probe = new Hono<App>();
  probe.use('/api/*', idempotent);
  probe.post('/api/*', async c => { n++; await new Promise(r => setTimeout(r, 5)); return c.json({ n }, 201); });
  return { app: probe, ran: () => n };
};

test('API-002: repeating a key returns the first answer, and two at once run once', async () => {
  const { app: probe, ran } = counting();
  const [a, b] = await Promise.all([ask('/api/probe', { ...change(KEY), app: probe }), ask('/api/probe', { ...change(KEY), app: probe })]);
  expect([a.status, b.status].sort()).toEqual([201, 409]);
  const again = await ask('/api/probe', { ...change(KEY), app: probe });
  expect([again.status, await again.json()]).toEqual([201, { n: 1 }]);
  expect(ran()).toBe(1);
  expect((await ask('/api/probe', { ...change(KEY, '{"a":2}'), app: probe })).status).toBe(422);
  expect((await ask('/api/probe', { ...change('z'.repeat(20)), app: probe })).status).toBe(201);
  expect(ran()).toBe(2);
});

test('API-002: a change whose answer cannot be kept still gives it, and is never made twice', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const { app: probe, ran } = counting();
  const real = makeEnv();
  const DB = { prepare: (sql: string) => { if (sql.startsWith('UPDATE')) throw new Error('down'); return real.DB.prepare(sql); } } as unknown as D1Database;
  expect((await ask('/api/probe', { ...change('u'.repeat(20)), app: probe, env: makeEnv({ DB }) })).status).toBe(201);
  expect((await ask('/api/probe', { ...change('u'.repeat(20)), app: probe })).status).toBe(409);
  expect(ran()).toBe(1);
});

test('API-005: ten new changes a minute; repeats are free, and turning the kill switch on is never refused', async () => {
  const { app: probe, ran } = counting();
  const send = async (path: string, key: string, body?: string): Promise<number> => (await ask(path, { ...change(key.padEnd(20, '-'), body), app: probe })).status;
  for (let n = 0; n < 10; n++) expect(await send('/api/probe', `n${n}`)).toBe(201);
  expect(await send('/api/probe', 'n3')).toBe(201);
  expect(ran()).toBe(10);
  expect(await send('/api/probe', 'eleventh')).toBe(429);
  expect(await send('/api/switch', 'off', '{"state":"off"}')).toBe(429);
  expect(await send('/api/switch', 'broken', 'state=on')).toBe(429);
  expect(await send('/api/other', 'elsewhere', '{"state":"on"}')).toBe(429);
  expect(await send('/api/switch', 'on', '{"state":"on"}')).toBe(201);
  await bindings.DB.prepare('UPDATE idempotency_keys SET created_at = ?').bind(new Date(Date.now() - 61_000).toISOString()).run();
  expect(await send('/api/probe', 'eleventh')).toBe(201); // refused before, so its key was not used up
});

test('API-002: stop, resume, then the first stop again: trading is stopped, and a late resume cannot undo it', async () => {
  const state: string[] = [];
  const probe = new Hono<App>();
  probe.use('/api/*', idempotent);
  probe.post('/api/switch', async c => { state.push((await c.req.json<{ state: string }>()).state); return c.json({ state: state.at(-1) }, 201); });
  const send = async (key: string, to: string): Promise<[number, unknown]> => { const res = await ask('/api/switch', { ...change(key.padEnd(20, '-'), `{"state":"${to}"}`), app: probe }); return [res.status, await res.json()]; };
  expect(await send('stop', 'on')).toEqual([201, { state: 'on' }]);
  expect(await send('resume', 'off')).toEqual([201, { state: 'off' }]);
  expect(await send('stop', 'on')).toEqual([201, { state: 'on' }]);
  expect((await send('resume', 'off'))[0]).toBe(409);
  expect(state).toEqual(['on', 'off', 'on']);
});

test('API-002, API-005: approve, confirm and skip run each time they are sent, and each time counts', async () => {
  const { app: probe, ran } = counting();
  const send = async (path: string, over = {}): Promise<[number, unknown]> => { const res = await ask(path, { ...change(KEY), app: probe, ...over }); return [res.status, await res.json()]; };
  for (const [k, step] of ['approve', 'confirm', 'skip'].entries()) for (const n of [1, 2]) expect(await send(`/api/proposals/p1/${step}`)).toEqual([201, { n: 2 * k + n }]);
  expect((await send('/api/proposals/p1/confirm', change(null)))[0]).toBe(400);
  // Neighbours that only look like them keep the stored answer.
  for (const path of ['/api/proposals/p1/confirm/x', '/api/orders/o1/cancel']) {
    const key = { ...change(path.replace(/\W/g, '-').padEnd(20, '-')) };
    expect((await send(path, key))[1]).toEqual((await send(path, key))[1]);
  }
  expect(ran()).toBe(8);
  for (const status of [201, 201, 429]) expect((await send('/api/proposals/p1/confirm'))[0]).toBe(status);
  expect(ran()).toBe(10);
});

test('API-002: a confirm whose Worker died half way can be sent again', async () => {
  const dies = new Hono<App>();
  dies.use('/api/*', idempotent);
  dies.post('/api/*', () => { throw new Error('died'); });
  vi.spyOn(console, 'error').mockImplementation(() => {});
  expect((await ask('/api/proposals/p1/confirm', { ...change(KEY), app: dies })).status).toBe(500);
  expect((await ask('/api/proposals/p1/confirm', { ...change(KEY), app: counting().app })).status).toBe(201);
});

test('API-005: taps at the same moment cannot pass the limit together', async () => {
  const { app: probe, ran } = counting();
  await Promise.all(Array.from({ length: 15 }, (_, n) => ask('/api/probe', { ...change(`together-${n}-----------`), app: probe })));
  expect(ran()).toBe(10);
});

test('YAML files are read as text', () => expect(words).toContain('allowed_phrases:'));

test('CMP-001: there is no way to add a second person', async () => {
  const words = /sign-?up|register|invite|share|account|user|member|login/i;
  expect(app.routes.filter(r => words.test(r.path))).toEqual([]);
  const accounts = (): Promise<unknown> => bindings.DB.prepare('SELECT COUNT(*) AS n FROM accounts').first('n');
  const before = await accounts();
  for (const [n, path] of ['/api/accounts', '/api/users', '/api/signup', '/api/invite', '/api/share'].entries()) {
    const res = await ask(path, { method: 'POST', body: '{"email":"other@example.invalid"}', headers: { origin: 'https://pentad-preview.example.workers.dev', 'Idempotency-Key': `second-person-${n}-xxxx` } });
    expect(res.status).toBe(404);
  }
  expect(await accounts()).toBe(before);
});

test('SEC-003, SEC-013: no answer or log holds a secret or anything shaped like one', async () => {
  const logs = (['log', 'warn', 'error'] as const).map(k => vi.spyOn(console, k).mockImplementation(() => {}));
  const env = makeEnv();
  const broken = makeEnv({ ASSETS: { fetch: () => { throw new Error(`failed with ${env.ANTHROPIC_API_KEY}`); } } as unknown as Fetcher });
  const texts = [];
  for (const path of [...READS, '/', '/api/nothing']) for (const jwt of [undefined, null]) for (const e of [env, broken]) {
    const res = await ask(path, { env: e, ...(jwt === null && { jwt }) });
    texts.push(await res.text(), JSON.stringify([...res.headers]));
  }
  texts.push(JSON.stringify(logs.flatMap(l => l.mock.calls)));
  expect(texts.join('\n')).toContain('went wrong');
  for (const text of texts) {
    for (const name of SECRET_NAMES) expect(text).not.toContain(env[name]);
    for (const [kind, rule] of RULES) expect(rule.test(text), kind).toBe(false);
  }
});

test('SEC-007: a strict policy on every answer, refusals and failures included', async () => {
  for (const res of [await ask('/'), await ask('/api/today'), await ask('/', { jwt: null }), await ask('/api/nothing')]) {
    const csp = res.headers.get('content-security-policy')!;
    expect(csp).toContain("default-src 'none'");
    expect(csp).not.toMatch(/unsafe|http|\*|data:/);
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('pentad-worker')).toBe('1');
  }
});

test('API answers are never cached; built files are', async () => {
  expect((await ask('/api/today')).headers.get('cache-control')).toBe('no-store');
  expect((await ask('/', { jwt: null })).headers.get('cache-control')).toBe('no-store');
  expect((await ask('/assets/app-1.js')).headers.get('cache-control')).toContain('immutable');
});

test('a page is never kept nor written into on its way, and the files of the app stay compressible', async () => {
  const files: Record<string, string> = { '/': 'text/html; charset=utf-8', '/portfolio': 'text/html', '/assets/gone.js': 'text/html', '/assets/app-1.js': 'text/javascript', '/sw.js': 'text/javascript', '/manifest.webmanifest': 'application/manifest+json' };
  // As Cloudflare's own part hands them over.
  const env = makeEnv({ ASSETS: { fetch: async (r: Request) => new Response('x', { headers: { 'content-type': files[new URL(r.url).pathname]!, 'cache-control': 'public, max-age=0, must-revalidate' } }) } as unknown as Fetcher });
  for (const [path, type] of Object.entries(files)) {
    const says = (await ask(path, { env })).headers.get('cache-control')!;
    if (type.startsWith('text/html')) expect(says, path).toBe('no-store, no-transform'); else expect(says, path).not.toContain('no-transform');
  }
  expect((await ask('/assets/app-1.js', { env })).headers.get('cache-control')).toBe('private, max-age=31536000, immutable');
});

test('FND-005, ARC-007: health names what is missing, never a value', async () => {
  const well = Health.parse(await (await ask('/api/health')).json());
  expect(well).toMatchObject({ ok: true, build: 'abc123', migration: bindings.TEST_MIGRATIONS.map(m => m.name).sort().at(-1), problems: [] });
  expect(well.migrations).toEqual(bindings.TEST_MIGRATIONS.map(m => m.name));
  const res = await ask('/api/health', { env: { ...makeEnv(), FRED_API_KEY: undefined } as unknown as Env });
  const ill = Health.parse(await res.json());
  expect([res.status, ill.ok, ill.secrets.FRED_API_KEY, ill.problems]).toEqual([503, false, false, ['secret FRED_API_KEY is missing']]);
});

test('the key of a provider that is switched off by choice is shown as not there and is no problem (ADR-019)', async () => {
  const well = Health.parse(await (await ask('/api/health', { env: { ...makeEnv(), FINNHUB_API_KEY: undefined, COINGECKO_API_KEY: undefined } as unknown as Env })).json());
  expect([well.ok, well.problems, well.secrets.FINNHUB_API_KEY, well.secrets.COINGECKO_API_KEY]).toEqual([true, [], false, false]);
});

test('preview holds no key that can trade or spend, and its health does not miss them', async () => {
  const well = Health.parse(await (await ask('/api/health', { env: previewEnv() })).json());
  expect([well.ok, well.problems]).toEqual([true, []]);
  expect(Object.keys(well.secrets)).not.toContain('ALPACA_SECRET_KEY');
  for (const over of [{ BROKER: 'alpaca' }, { ALPACA_KEY_ID: 'x' }, { ALPACA_SECRET_KEY: 'x' }, { ANTHROPIC_API_KEY: 'x' }] as const) {
    const env = previewEnv(over);
    expect((await ask('/api/today', { env })).status).toBe(503);
    expect(Health.parse(await (await ask('/api/health', { env })).json()).problems).not.toEqual([]);
  }
});

test('FND-005: health shows a provider\'s last success and ignores its failures, and a look at the balance is none', async () => {
  const add = (id: string, status: number, at: string, endpoint = 'alpaca.stock_bars'): Promise<unknown> => bindings.DB.prepare("INSERT INTO raw_fetches VALUES (?, 'alpaca', ?, 'h', ?, 1, NULL, ?)").bind(id, endpoint, status, at).run();
  await add('1', 200, '2026-12-01T00:00:00Z');
  await add('2', 500, '2026-12-02T00:00:00Z');
  await add('3', 200, '2026-12-03T00:00:00Z', 'alpaca.account');
  const { providers } = Health.parse(await (await ask('/api/health')).json());
  expect(providers).toMatchObject({ alpaca: '2026-12-01T00:00:00Z', fred: null, anthropic: null });
});

test('BRK-024: health gives the time of the last good round, for a check from outside', async () => {
  const last = async (): Promise<unknown> => Health.parse(await (await ask('/api/health')).json()).last_round_at;
  const round = (good: string | null, ended: string): Promise<unknown> => bindings.DB.prepare('INSERT INTO broker_rounds (account_id, started_at, ended_at, good_at) VALUES (?1, ?2, ?2, ?3) ON CONFLICT (account_id) DO UPDATE SET started_at = ?2, ended_at = ?2, good_at = ?3').bind('health', ended, good).run();
  expect(await last()).toBeNull();
  await round('2026-12-29T15:00:00.000Z', '2026-12-29T15:00:00.000Z');
  await round('2026-12-29T15:00:00.000Z', '2026-12-29T15:05:00.000Z'); // a later one that failed
  expect(await last()).toBe('2026-12-29T15:00:00.000Z');
});

test('OPS-030: health tells how the last ten evenings ended, the worse of two ends, and one that could not start', async () => {
  const add = (run: string, status: string, at: string): Promise<unknown> => bindings.DB.prepare('INSERT INTO run_events (id, run_id, status, note, created_at) VALUES (?, ?, ?, NULL, ?)').bind(`${run}:${status}`, run, status, at).run();
  const evenings = async (): Promise<unknown> => Health.parse(await (await ask('/api/health')).json()).evenings;
  const day = (n: number): string => `2031-01-${String(n).padStart(2, '0')}`;
  for (let n = 1; n <= 12; n++) { await add(`daily-owner-${day(n)}`, 'running', `${day(n)}T21:15:01.000Z`); if (n < 12) await add(`daily-owner-${day(n)}`, 'complete', `${day(n)}T21:40:00.000Z`); }
  await add(`daily-none-${day(11)}`, 'failed', `${day(11)}T21:50:00.000Z`);
  await add(`replay-${day(20)}`, 'failed', `${day(20)}T21:50:00.000Z`);
  expect(await evenings()).toEqual([12, 11, 10, 9, 8, 7, 6, 5, 4, 3].map(n => ({ date: day(n), began: `${day(n)}T21:15:01.000Z`, ended: n === 12 ? null : `${day(n)}T21:${n === 11 ? 50 : 40}:00.000Z`, status: n === 12 ? 'running' : n === 11 ? 'failed' : 'complete' })));
});

test('health still answers when the database does not', async () => {
  const DB = { prepare: () => { throw new Error('down'); } } as unknown as D1Database;
  const body = Health.parse(await (await ask('/api/health', { env: makeEnv({ DB }) })).json());
  expect([body.ok, body.migration, body.problems]).toEqual([false, null, ['the database did not answer']]);
});

test('ARC-009: live trading is refused at start-up, with or without a made-up unlock', async () => {
  for (const LIVE_UNLOCK of [undefined, '', 'open sesame']) {
    const env = { ...makeEnv({ TRADING_MODE: 'live' }), LIVE_UNLOCK } as Env;
    for (const path of READS.filter(p => p !== '/api/health')) expect((await ask(path, { env })).status, path).toBe(503);
    expect(Health.parse(await (await ask('/api/health', { env })).json()).problems).toContain('TRADING_MODE is live without the unlock');
  }
  const unlock = '41ef4bb0b23661e66301aac36066912dac037827b4ae63a7b1165a5aa93ed4eb'; // SHA-256 of "open sesame"
  expect(await configProblems({ ...makeEnv({ TRADING_MODE: 'live' }), LIVE_UNLOCK: 'open sesame' }, unlock)).toEqual([]);
  expect(await configProblems({ ...makeEnv({ TRADING_MODE: 'live' }), LIVE_UNLOCK: 'open sesame!' }, unlock)).toHaveLength(1);
});

test('ARC-007: a model that is not set stops the app and is named', async () => {
  for (const name of ['AI_MODEL_RESEARCH', 'AI_MODEL_MANAGER'] as const) expect(await configProblems(makeEnv({ [name]: '' }))).toEqual([`${name} is not set`]);
});

test('with a setting wrong the kill switch still turns on; turning it off, and every buy, waits', async () => {
  const env = makeEnv({ AI_MODEL_RESEARCH: '' });
  const send = async (key: string, body: string, path = '/api/switch', jwt?: null): Promise<number> => (await ask(path, { ...change(key.padEnd(20, '-'), body), env, ...(jwt === null && { jwt }) })).status;
  expect(await send('on', '{"state":"on"}')).toBe(200);
  expect(await send('off', '{"state":"off"}')).toBe(503);
  expect(await send('broken', 'state=on')).toBe(503);
  expect(await send('elsewhere', '{"state":"on"}', '/api/orders')).toBe(503);
  expect(await send('nobody', '{"state":"on"}', '/api/switch', null)).toBe(401);
  expect(await whyNoBuys(env)).toBe('Settings: AI_MODEL_RESEARCH is not set');
  expect(await whyNoBuys(makeEnv())).toBeNull();
});

test('with a setting wrong the page still opens, for the Owner alone, and the API says which setting', async () => {
  const env = makeEnv({ BROKER: 'alpacca' as 'alpaca' });
  for (const path of ['/', '/portfolio', '/assets/app-1.js']) {
    expect((await ask(path, { env })).status, path).toBe(200);
    expect((await ask(path, { env, jwt: null })).status, path).toBe(401);
  }
  const { error } = ErrorBody.parse(await (await ask('/api/today', { env })).json());
  expect([error.code, error.message]).toEqual(['not_configured', 'Pentad is not set up correctly: BROKER is not one of fake, alpaca.']);
  expect((await ask('/api', { env })).status).toBe(503);
});

test('settings that are unsafe together stop the app', async () => {
  for (const over of [{ BROKER: 'alpaca', DATA_SOURCE: 'demo', APP_ENV: 'production' }, { BROKER: 'alpaca', DATA_SOURCE: 'recorded', APP_ENV: 'production' }, { BROKER: 'alpaca', DATA_SOURCE: 'live', APP_ENV: 'preview' }] as const) expect((await ask('/api/today', { env: makeEnv(over) })).status).toBe(503);
  expect(await configProblems(makeEnv({ BROKER: 'alpaca', DATA_SOURCE: 'live', APP_ENV: 'production' }))).toEqual([]);
});

test('ARC-007, ARC-008: a setting outside its list stops the app and is named', async () => {
  for (const [name, value] of Object.entries({ DATA_SOURCE: 'demoo', BROKER: '', TRADING_MODE: 'LIVE', APP_ENV: 'prod' })) {
    const res = await ask('/api/today', { env: { ...makeEnv(), [name]: value } });
    expect(res.status).toBe(503);
    expect(ErrorBody.parse(await res.json()).error.message).toContain(name);
  }
});

test('TST-001: a test that calls the network fails', async () => {
  vi.restoreAllMocks();
  expect((await fetch('https://example.com/')).status).toBe(599);
});
