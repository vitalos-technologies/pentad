// Every screen built so far, with the answers that put it in each of its own states. The state tests and the pictures
// (pictures.mjs) both read this, so a screen that is not in both is in neither.
import { FRED } from '@pentad/shared/credits';
import * as demo from '@pentad/shared/demo';
/** A later screen writes `of.Allocation`: the list of names below stays as it is, so that two of them do not meet in it. */
import type * as of from '@pentad/shared/schemas';
import type { Agents, Alerts, Calendar, Asset, Bars, Discover, Menu, News, Notifications, OrderStatus, Orders,  Portfolio, Position, ProposalDetail, Proposals, Run, Scorecard, Today } from '@pentad/shared/schemas';

export interface ScreenCase {
  id: string;
  path: string;
  /** Null for a screen of what only the phone keeps: it asks nothing, so there is nothing to load, to fail or to save. */
  api: string | null;
  /** What the phone has kept already when such a screen is opened. */
  kept?: Record<string, string>;
  answer: { mode: 'paper' | 'live'; sample: boolean };
  /** Words that only an answer brings: gone while loading, failed or signed out. */
  figure: string;
  /** False where the mockup has no mode pill on the sample data (09). */
  pill?: boolean;
  /** States of this screen beyond the ones every screen has: a name, and the answer that shows it. */
  states: Record<string, object>;
}

/** One that asks the Worker, as all 20 of the mockup do. */
export type Asking = ScreenCase & { api: string };

const today: Today = demo.demoToday('paper');
const menu: Menu = demo.demoMenu('paper');
const portfolio: Portfolio = demo.demoPortfolio('paper');
const position: Position = demo.demoPosition('paper', 'MERI', 'All')!;
const agents: Agents = demo.demoAgents('paper');
const proposals: Proposals = demo.demoProposals('paper');
const nova: ProposalDetail = demo.demoProposal('paper', 'prop_demo_nova')!;
const orbt: ProposalDetail = demo.demoProposal('paper', 'prop_demo_orbt')!;
const order: OrderStatus = demo.demoOrder('paper', 'demo')!;
const orders: Orders = demo.demoOrders('paper');
const rejected: OrderStatus = { ...order, order: { ...order.order, status: 'rejected', amount_cents: null }, can_cancel: false, cash_reserved_cents: 0, reason: 'Insufficient buying power', timeline: [...order.timeline.slice(0, 2), { step: 'rejected', state: 'done', at: order.as_of, opens_at: null }] };
const discover: Discover = demo.demoDiscover('paper', 'today');
const watchlist: of.Watchlist = demo.demoWatchlist('paper');
const asset: Asset = demo.demoAsset('paper', 'NOVA')!;
const bars: Bars = demo.demoBars('paper', 'NOVA', '3M')!;
const alerts: Alerts = demo.demoAlerts('paper', 'NOVA')!;
const run: Run = demo.demoRun('paper', 'latest')!;
const lastRun = run.run!;
const scorecard: Scorecard = demo.demoScorecard('paper', 'all');
const news: News = demo.demoNews('paper', 'watchlist');
const calendar: Calendar = demo.demoCalendar('paper');
const notifications: Notifications = demo.demoNotifications('paper');

const NO_PRICE = { price: null, change_bps: null, priced_on: null };
const NOT_YET: Asset['research']['technicals'] = { state: 'none', label: 'No verdict', text: 'No run has looked at it yet.', bullish_bps: null, unchanged_since: null };
/** A stop-loss that sold: it has a stop price, no limit, and was approved with its buy and not by itself. */
const stopSold: OrderStatus = { ...order, order: { ...order.order, id: 'stop', side: 'sell', order_type: 'stop', status: 'filled', filled_qty: '9.895', amount_cents: 376_010 }, limit_price: null, stop_price: '380.00', cash_reserved_cents: 0, can_cancel: false, timeline: [{ step: 'filled', state: 'done', at: '2026-12-30T16:01:00Z', opens_at: null }] };
/** Part of a buy filled, then it ended. What was bought is held, with its stop. */
const partFilled: OrderStatus = { ...order, order: { ...order.order, id: 'part', status: 'cancelled', filled_qty: '4', amount_cents: 165_200, held: true }, cash_reserved_cents: 0, can_cancel: false, stop_resting: '379.96', timeline: [...order.timeline.slice(0, 2), { step: 'partly_filled', state: 'done', at: '2026-12-29T14:31:00Z', opens_at: null }, { step: 'cancelled', state: 'done', at: '2026-12-29T15:05:00Z', opens_at: null }] };

export const SCREENS: readonly Asking[] = [
  { id: '01-today', path: '/', api: '/api/today', answer: today, figure: '$102,420', states: {
    empty: { ...today, run: null, watchlist: [], proposals: { waiting: 0, first: null }, equity: { pentad_cents: [], benchmark_cents: [] } } satisfies Today,
    'first-day': { ...today, portfolio: { value_cents: null, since_start_bps: null, benchmark_bps: null }, equity: { pentad_cents: [], benchmark_cents: [] }, run: null, watchlist: [], proposals: { waiting: 0, first: null } } satisfies Today,
    running: { ...today, run: { status: 'running', done: 64, total: 150, finished_at: null, practice: false } } satisfies Today,
    incomplete: { ...today, run: { status: 'degraded', done: 141, total: 150, finished_at: today.as_of, practice: false } } satisfies Today,
    failed: { ...today, run: { status: 'failed', done: 0, total: 150, finished_at: null, practice: false } } satisfies Today,
    // The evenings before a broker is connected (ADR-020).
    practice: { ...today, portfolio: { value_cents: null, since_start_bps: null, benchmark_bps: null }, equity: { pentad_cents: [], benchmark_cents: [] }, run: { ...today.run!, practice: true }, proposals: { waiting: 0, first: null }, watchlist: today.watchlist.map(w => ({ ...w, held: false })) } satisfies Today,
  } },
  { id: '02-menu', path: '/menu', api: '/api/menu', answer: menu, figure: '$102,420.00', states: {
    empty: { ...menu, unread: 0, run_status: null, alerts_symbol: null } satisfies Menu,
    'first-day': { ...menu, value_cents: null, unread: 0, run_status: null, alerts_symbol: null } satisfies Menu,
    failed: { ...menu, run_status: 'failed' } satisfies Menu,
  } },
  { id: '03-portfolio', path: '/portfolio', api: '/api/portfolio', answer: portfolio, figure: '$17,977.80', states: {
    empty: { ...portfolio, value_cents: 10_000_000, since_start_bps: 0, invested_cents: 0, cash_cents: 10_000_000, mix: [], holdings: [] } satisfies Portfolio,
    'first-day': { ...portfolio, valued_at: null, value_cents: null, since_start_bps: null, invested_cents: null, cash_cents: null, mix: [], holdings: [] } satisfies Portfolio,
    'no-answer': { ...portfolio, valued_at: '2026-12-28T21:00:00Z', since_start_bps: null } satisfies Portfolio,
    'no-price': { ...portfolio, value_cents: null, since_start_bps: null, invested_cents: null, mix: [], holdings: [...portfolio.holdings.slice(0, 2), { ...portfolio.holdings[2]!, value_cents: null, return_bps: null }] } satisfies Portfolio,
  } },
  { id: '04-position', path: '/portfolio/MERI', api: '/api/positions/MERI?range=All', answer: position, figure: '$7,840.80', states: {
    'no-stop': { ...position, stop_loss: null } satisfies Position,
    'just-bought': { ...position, series: { range: 'All', prices: ['196.02'] } } satisfies Position,
    'cost-not-known': { ...position, return_cents: null, return_bps: null, avg_cost: null, series: { range: 'All', prices: [] } } satisfies Position,
    'no-answer': { ...position, valued_at: '2026-12-28T21:00:00Z', value_cents: null, return_cents: null, return_bps: null, last_price: null, weight_bps: null } satisfies Position,
  } },
  { id: '05-discover', path: '/discover', api: '/api/discover?period=today', answer: discover, figure: '$84.20', states: {
    credit: { ...discover, credit: { text: 'Powered by CoinGecko API', url: 'https://www.coingecko.com/' } } satisfies Discover,
    'free-slot': { ...discover, names: discover.names.map(n => (n.symbol === 'KITE' ? { ...n, pinned: false } : n)) } satisfies Discover,
  } },
  { id: '06-watchlist', path: '/watchlist', api: '/api/watchlist', answer: watchlist, figure: 'Meridian Cloud', states: {
    empty: { ...watchlist, items: [] } satisfies of.Watchlist,
    'free-slots': { ...watchlist, items: watchlist.items.slice(0, 3) } satisfies of.Watchlist,
    'choose-a-slot': { ...watchlist, adding: { symbol: 'LUMA', sub: 'Luma Networks', logo: null, held: false } } satisfies of.Watchlist,
  } },
  { id: '07-market-news', path: '/news', api: '/api/news?tab=watchlist', answer: news, figure: 'Meridian adds two cloud regions', states: {
    empty: { ...news, feature: null, latest: [] } satisfies News,
    'no-pictures': { ...news, feature: { ...news.feature!, image: null }, latest: news.latest.map((n, k) => ({ ...n, image: null, ...(k === 1 && { kind: 'economy' as const }) })) } satisfies News,
  } },
  { id: '08-calendar', path: '/calendar', api: '/api/calendar', answer: calendar, figure: 'US inflation', states: {
    empty: { ...calendar, days: calendar.days.map(d => ({ ...d, events: [] })), reminders_set: 0 } satisfies Calendar,
    credit: { ...calendar, credit: FRED } satisfies Calendar,
  } },
  { id: '09-asset', path: '/asset/NOVA', api: '/api/assets/NOVA', answer: asset, figure: '$412.60', pill: false, states: {
    'no-verdict': demo.demoAsset('paper', 'LUMA')!,
    unchanged: { ...asset, proposal: null, research: { ...asset.research, fundamentals: { ...asset.research.fundamentals, unchanged_since: '2026-12-27T21:19:00Z' }, technicals: { ...asset.research.technicals, state: 'none', label: 'No verdict', text: 'Not enough history.' } }, agree: { count: 1, of: 2 } } satisfies Asset,
    waiting: { ...asset, call: 'hold', agree: { count: 0, of: 3 }, proposal: null, waiting: 'Rose too fast: waiting' } satisfies Asset,
    'an-older-close': { ...asset, priced_on: '2026-12-24' } satisfies Asset,
    'first-day': { ...asset, ...NO_PRICE, call: null, pinned: false, proposal: null, series: { prices: [], average: [] }, research: { fundamentals: NOT_YET, sentiment: NOT_YET, technicals: NOT_YET }, agree: { count: 0, of: 0 } } satisfies Asset,
  } },
  { id: '10-advanced-chart', path: '/asset/NOVA/chart', api: '/api/assets/NOVA/bars?range=3M', answer: bars, figure: '$412.60', states: {
    'not-enough-history': { ...bars, average: bars.average.map(() => null), trend: null } satisfies Bars,
    fail: { ...bars, trend: { result: 'fail', above_bps: -340, rising_weeks: 0 } } satisfies Bars,
    mixed: { ...bars, trend: { result: 'mixed', above_bps: 210, rising_weeks: 0 } } satisfies Bars,
    'first-day': { ...bars, ...NO_PRICE, bars: [], average: [], trend: null } satisfies Bars,
  } },
  { id: '11-price-alert', path: '/asset/NOVA/alert', api: '/api/alerts?symbol=NOVA', answer: alerts, figure: '$412.60', states: {
    'left-the-list': { ...alerts, covered: false, form: null, alerts: [{ id: 'a1', symbol: 'NOVA', direction: 'above', target: '410.00', frequency: 'daily', push: true }, { id: 'a2', symbol: 'NOVA', direction: 'below', target: '380.00', frequency: 'once', push: false }] } satisfies Alerts,
    'no-price': { ...alerts, form: null, alerts: [{ id: 'a1', symbol: 'NOVA', direction: 'above', target: '410.00', frequency: 'daily', push: true }, { id: 'a2', symbol: 'NOVA', direction: 'below', target: '380.00', frequency: 'once', push: false }] } satisfies Alerts,
    'alerts-set': { ...alerts, alerts: [{ id: 'a1', symbol: 'NOVA', direction: 'above', target: '410.00', frequency: 'daily', push: true }, { id: 'a2', symbol: 'NOVA', direction: 'below', target: '380.00', frequency: 'once', push: false }] } satisfies Alerts,
  } },
  { id: '12-notifications', path: '/notifications', api: '/api/notifications', answer: notifications, figure: 'NOVA crossed $410', states: {
    empty: { ...notifications, unread: 0, items: [] } satisfies Notifications,
    'all-read': { ...notifications, unread: 0, items: notifications.items.map(n => ({ ...n, unread: false })) } satisfies Notifications,
  } },
  { id: '13-agents', path: '/agents', api: '/api/agents', answer: agents, figure: 'X data budget', states: {
    stopped: { ...agents, switch: { on: true, event: 'stop_1', cause: 'owner', at: '2026-12-28T21:50:00Z' } } satisfies Agents,
    // On real data only: alerts are on, and this phone is not among those that get them.
    'not-on-this-phone': { ...agents, sample: false } satisfies Agents,
    'not-normal': { ...agents, not_normal: ['run', 'quality', 'orders', 'round', 'stops', 'reconciliation', 'providers', 'spend', 'journal', 'backups', 'live_version', 'watchdog'] } satisfies Agents,
    'buys-stopped': { ...agents, buys_stopped: '2026-12-28' } satisfies Agents,
    'not-connected': { ...agents, broker: { state: 'no_answer', set_up: true, connected: false, reason: 'Alpaca did not answer', answered_at: '2026-12-28T21:31:00Z' } } satisfies Agents,
    'x-off': { ...agents, x_on: false, limits: { ...agents.limits, daily_budget_cents: 600 }, device: { installed: false, proposal_alerts: false } } satisfies Agents,
  } },
  { id: '14-daily-run', path: '/runs/latest', api: '/api/runs/latest', answer: run, figure: '27 min', states: {
    empty: { ...run, run: null } satisfies Run,
    running: { ...run, run: { ...lastRun, status: 'running', finished_at: null, done: 64, total: 150, proposals: [], timeline: lastRun.timeline.map((t, k) => (k < 2 ? t : { ...t, note: 'Waiting', at: null })) } } satisfies Run,
    incomplete: { ...run, run: { ...lastRun, status: 'degraded', done: 141, total: 150, missing: ['9 names had no news: the news provider did not answer.'] } } satisfies Run,
    failed: { ...run, run: { ...lastRun, status: 'failed', done: 0, total: 150, proposals: [], last_good_id: 'demo', missing: ['Prices could not be collected.'], timeline: [] } } satisfies Run,
    'no-trade': { ...run, run: { ...lastRun, proposals: [], no_trade: 'No name passed two checks.', coins_only: true } } satisfies Run,
  } },
  { id: '15-proposals', path: '/proposals', api: '/api/proposals', answer: proposals, figure: '$414.00', states: {
    empty: { ...proposals, waiting: [], blocked: [orbt.proposal] } satisfies Proposals,
    stopped: { ...proposals, waiting: [], switch_on: true } satisfies Proposals,
    'failed-recheck': { ...proposals, waiting: [{ ...proposals.waiting[0]!, status: 'failed_recheck', checks: proposals.waiting[0]!.checks.map(c => (c.key === 'daily_loss' ? { ...c, ok: false, value: '2.1% of 2%', title: 'Daily loss limit reached', text: 'The portfolio is down 2.1% today. The limit is 2%.' } : c)) }] } satisfies Proposals,
    'failed-elsewhere': { ...proposals, waiting: [{ ...proposals.waiting[0]!, status: 'failed_recheck', reasons: ['There is not enough cash for this order.'] }] } satisfies Proposals,
    several: { ...proposals, waiting: [proposals.waiting[0]!, { ...orbt.proposal, status: 'awaiting_approval', weight_bps: 400, notional_cents: 409_680, qty: '70.784', max_cost_cents: 409_627, checks: nova.proposal.checks, why: nova.proposal.why }] } satisfies Proposals,
  } },
  { id: '16-risk-review', path: '/proposals/prop_demo_orbt/risk', api: '/api/proposals/prop_demo_orbt', answer: orbt, figure: 'Position too large', states: {} },
  { id: '17-review-order', path: '/proposals/prop_demo_nova/review', api: '/api/proposals/prop_demo_nova', answer: nova, figure: '$4,096.53', states: {
    'market-open': { ...nova, market: 'open' } satisfies ProposalDetail,
    'not-known': { ...nova, market: null, cash_before_cents: null, cash_after_cents: null } satisfies ProposalDetail,
    'review-again': { ...nova, proposal: { ...nova.proposal, status: 'awaiting_approval' } } satisfies ProposalDetail,
    expired: { ...nova, proposal: { ...nova.proposal, status: 'expired' } } satisfies ProposalDetail,
  } },
  { id: '18-order-status', path: '/orders/demo', api: '/api/orders/demo', answer: order, figure: '0 of 9.895', states: {
    'partly-filled': { ...order, order: { ...order.order, status: 'partly_filled', filled_qty: '3.2', amount_cents: 132_480 } } satisfies OrderStatus,
    filled: demo.demoOrder('paper', 'demo-meri')!,
    cancelled: demo.demoOrder('paper', 'demo-helx')!,
    checking: { ...order, order: { ...order.order, status: 'checking' }, timeline: [...order.timeline.slice(0, 2), { step: 'checking', state: 'waiting', at: null, opens_at: null }] } satisfies OrderStatus,
    rejected,
    'stop-sold': stopSold,
    'part-filled': partFilled,
    cancelling: { ...order, can_cancel: false, order: { ...order.order, status: 'cancelling' } } satisfies OrderStatus,
  } },
  { id: '19-order-history', path: '/orders', api: '/api/orders', answer: orders, figure: '$4,096.53', states: {
    empty: { ...orders, orders: [] } satisfies Orders,
    stopped: { ...orders, switch_on: true } satisfies Orders,
    'part-filled': { ...orders, orders: [partFilled.order, { ...orders.orders[0]!, id: 'c', status: 'cancelling' }, ...orders.orders.slice(1)] } satisfies Orders,
    outside: { ...orders, orders: [{ ...orders.orders[0]!, id: 'x', symbol: 'KITE', logo: orders.orders[1]!.logo, qty: '20', filled_qty: '20', order_type: null, status: 'filled', amount_cents: 47_500, outside: true, held: false }, ...orders.orders] } satisfies Orders,
    question: { ...orders, questions: [{ id: 'q1', kind: 'order', symbol: 'KITE', amount_cents: 47_500, at: '2026-12-28T18:05:00Z', text: 'An order to buy 20 shares of KITE for about $475.00 was placed in Alpaca\'s own app.' }] } satisfies Orders,
  } },
  { id: '20-scorecard', path: '/scorecard', api: '/api/scorecard?range=all', answer: scorecard, figure: '24 of 42 calls correct', states: {
    empty: { ...scorecard, trial: null } satisfies Scorecard,
    'no-line-yet': { ...scorecard, trial: { ...scorecard.trial!, week: 1 }, pentad_bps: null, benchmark_bps: null, equity: { pentad_cents: [], benchmark_cents: [] }, max_drawdown_bps: null, calls: { right: 0, total: 0, let_go: 0 }, accuracy: scorecard.accuracy.map(a => ({ ...a, pct: null })), recent: [] } satisfies Scorecard,
    marked: { ...scorecard, marks: [{ date: '2026-12-02', at: 12, symbol: 'USD', kind: 'paid_in' }, { date: '2026-12-09', at: 18, symbol: 'KITE', kind: 'not_explained' }, { date: '2026-12-15', at: 23, symbol: 'HELX', kind: 'not_comparable' }], left_out: ['LUMA'], dividends_added_cents: 2_000, calls: { ...scorecard.calls, let_go: 3 } } satisfies Scorecard,
    'first-week': { ...scorecard, trial: { ...scorecard.trial!, week: 1 }, pentad_bps: -40, benchmark_bps: 20, calls: { right: 2, total: 3, let_go: 0 }, accuracy: scorecard.accuracy.map(a => ({ ...a, pct: null })) } satisfies Scorecard,
  } },
];

// What the later screens' answers below are made from, by group. A name begins with its screen's: `movers`, `moversMany`.
// Portfolio
const cash: of.Cash = demo.demoCash('paper');
// Markets
// Activity
// Research
// Safety
const risk: of.Risk = demo.demoRisk('paper');
const protection: of.Protection = demo.demoProtection('paper');
const reconciliation: of.Reconciliation = demo.demoReconciliation('paper');
const incident: of.Incident = demo.demoIncident('paper');
const brokerPage: of.BrokerPage = demo.demoBrokerPage('paper');
// App

/** The screens after the 20 of the mockup, in the order of their numbers (ADR-026). They pass the same tests, in a list of their own because Phase 6 counts the 20. */
export const LATER: readonly ScreenCase[] = [
  // 21
  // 22
  // 23
  // 24
  { id: '24-cash-ledger', path: '/cash', api: '/api/cash?filter=all', answer: cash, figure: 'Bought 40 MERI', states: {
    // Each kind of line, with long names and amounts, a figure apart and another page.
    'every-kind': { ...cash, at_alpaca_cents: 123_456_789, buying_power_cents: 123_047_136, next: '2026-12-01T00:00:00.000Z~event:1', items: ([['bought', -409_653], ['sold', 251_000], ['outside', 47_500], ['dividend', 1_250], ['fee', -9], ['paid_in', 100_000_000], ['paid_out', -5_000], ['accepted', -1], ['other', 12]] as const)
      .map(([what, amount_cents], k) => ({ ...cash.items[0]!, id: `event:${k}`, what, amount_cents, day_only: k > 2, name: k < 5 ? { symbol: 'BTC/USD', sub: 'Bitcoin', logo: null } : null, qty: k < 3 ? '0.123456789' : null, order: k < 2 ? 'demo' : null })) } satisfies of.Cash,
    'not-known': { ...cash, at_alpaca_cents: null, reserved_cents: null, buying_power_cents: null } satisfies of.Cash,
    'not-connected': { ...cash, connected: false, at_alpaca_cents: null, by_records_cents: null, reserved_cents: null, buying_power_cents: null, start: null, items: [] } satisfies of.Cash,
    unchanged: { ...cash, by_records_cents: 10_000_000, at_alpaca_cents: 10_000_000, items: [] } satisfies of.Cash,
  } },
  // 25
  // 26
  // 27
  // 28
  // 29
  // 30
  // 31
  // 32
  // 33
  // 34
  // 35
  // 36
  // 37
  { id: '37-risk-dashboard', path: '/risk', api: '/api/risk', answer: risk, figure: 'Buying is open', states: {
    'nothing-held': { ...risk, position: { ...risk.position, largest: { name: null, weight_bps: 0 } }, new_trades: { limit: 3, used: 0 }, cash: { cents: 10_000_000, reserved_cents: 0 } } satisfies of.Risk,
    // Everything that can stop a buy at once, with long lists of names.
    stopped: { ...risk, switch_on: true, incidents: [{ id: 'demo', kind: 'stopped', name: null, seen_at: '2026-12-28T15:04:00Z' }, { id: 'demo2', kind: 'no_stop', name: protection.holdings![0]!.name, seen_at: '2026-12-28T14:54:00Z' }], daily_loss: { limit_bps: 200, used: '2.4%', stopped: true }, new_trades: { limit: 3, used: 3 }, buying: { state: 'stopped', reasons: (['switch_on', 'loss_day', 'trades_used', 'account_blocked', 'account_not_safe', 'no_stop', 'unanswered', 'stranger'] as const).map(why => ({ why, names: why === 'no_stop' ? ['MERI', 'ORBT', 'HELX'] : why === 'stranger' ? ['LUMA', 'BTC/USD'] : [] })) } } satisfies of.Risk,
    unread: { ...risk, read_at: null, position: { ...risk.position, largest: null }, daily_loss: { limit_bps: 200, used: null, stopped: null }, new_trades: { limit: 3, used: null }, cash: null, switch_on: null, buying: { state: 'stopped', reasons: [{ why: 'unread', names: [] }] } } satisfies of.Risk,
    'not-connected': { ...risk, read_at: null, position: { ...risk.position, largest: null }, daily_loss: { limit_bps: 200, used: null, stopped: false }, new_trades: { limit: 3, used: 0 }, cash: null, buying: { state: 'stopped', reasons: [{ why: 'not_connected', names: [] }] } } satisfies of.Risk,
  } },
  // 38
  { id: '38-position-protection', path: '/protection', api: '/api/protection', answer: protection, figure: 'Confirmed at $170.20', states: {
    'nothing-held': { ...protection, holdings: [] } satisfies of.Protection,
    // Every state of each of the two, with long names and numbers.
    mixed: { ...protection, holdings: ([
      ['LUMA', '1', { state: 'none', covers: '0', stop: null }, false, 'not_ours'], ['MERI', '40', { state: 'none', covers: '0', stop: null }, true, 'on'], ['HELX', '50', { state: 'unknown', covers: null, stop: null }, false, 'unknown'], ['KITE', '1234.567891', { state: 'part', covers: '1200.000001', stop: '1082.80' }, false, 'late'],
      ['NOVA', '9.895', { state: 'selling', covers: '0', stop: null }, false, 'no_price'], ['BTC/USD', '0.00001', { state: 'crumb', covers: '0', stop: null }, false, 'buying'], ['VOLT', '100', { state: 'whole', covers: '100', stop: '49.68' }, false, 'closed'],
    ] satisfies [string, string, of.Protected['broker'], boolean, of.Protected['watch']['state']][]).map(([symbol, qty, broker, sent, state]) => ({ ...protection.holdings![0]!, name: { symbol, sub: symbol, logo: null }, qty, unit: symbol.includes('/') ? 'units' as const : 'shares' as const, broker, sent, watch: { state, stop: '170.20', priced_at: protection.as_of } })) } satisfies of.Protection,
    unread: { ...protection, holdings: null } satisfies of.Protection,
    'not-connected': { ...protection, connected: false, holdings: null } satisfies of.Protection,
  } },
  // 39
  { id: '39-reconciliation', path: '/reconciliation', api: '/api/reconciliation', answer: reconciliation, figure: 'Everything matches', states: {
    apart: { ...reconciliation, state: 'apart', rounds: 3, switch_on: true, differences: [{ kind: 'cash', alpaca_cents: 1_234_567_890, pentad_cents: 0 }, { kind: 'holding', symbol: 'MERI', alpaca_qty: '40', pentad_qty: '39.123456789' }], orders: [{ id: 'o1', symbol: 'NOVA', open_at: 'pentad' }, { id: 'o2', symbol: 'BTC/USD', open_at: 'alpaca' }],
      questions: [{ id: 'q1', text: 'A trade in KITE was made outside Pentad.', at: '2026-12-28T18:05:00Z' }, { id: 'q2', text: 'A transfer was made outside Pentad.', at: '2026-12-20T09:05:00Z' }] } satisfies of.Reconciliation,
    'found-once': { ...reconciliation, state: 'apart', rounds: 1, differences: [{ kind: 'cash', alpaca_cents: 999, pentad_cents: 1_000 }] } satisfies of.Reconciliation,
    accepted: { ...reconciliation, state: 'accepted', switch_on: true } satisfies of.Reconciliation,
    failed: { ...reconciliation, compared_at: '2026-12-28T18:05:00Z', failed_at: reconciliation.as_of } satisfies of.Reconciliation,
    never: { ...reconciliation, state: 'never', compared_at: null } satisfies of.Reconciliation,
    'not-connected': { ...reconciliation, connected: false, state: 'never', compared_at: null } satisfies of.Reconciliation,
  } },
  // 40
  { id: '40-incident', path: '/incidents/demo', api: '/api/incidents/demo', answer: incident, figure: 'MERI had no working stop-loss', states: {
    open: { ...incident, state: 'open', over_at: null, steps: incident.steps.slice(0, 2) } satisfies of.Incident,
    // Every step, of a stop by the Owner, and more than the list holds.
    stopped: { ...incident, kind: 'stopped', cause: 'owner', name: null, more: true, steps: (['told', 'trading_stopped', 'proposals_ended', 'order_cancelled', 'trading_resumed'] as const).map(what => ({ at: what === 'trading_resumed' ? incident.over_at! : incident.seen_at, what, name: what === 'order_cancelled' ? { symbol: 'BTC/USD', sub: 'Bitcoin', logo: null } : null, order: what === 'order_cancelled' ? 'demo' : null })) } satisfies of.Incident,
    'before-the-record': { ...incident, state: 'unknown', over_at: null, steps: [] } satisfies of.Incident,
    other: { ...incident, kind: 'other', name: null, state: 'unknown', over_at: null, steps: [] } satisfies of.Incident,
  } },
  // 41
  // 42
  // 43
  // 44
  { id: '44-broker-and-account', path: '/account', api: '/api/broker', answer: brokerPage, figure: 'Alpaca answers', states: {
    'not-connected': { ...brokerPage, state: 'not_set_up', answered_at: null, allows: null, buying_power_cents: null, compared: { state: 'never', compared_at: null, failed_at: null } } satisfies of.BrokerPage,
    'no-answer': { ...brokerPage, state: 'no_answer', answered_at: '2026-12-28T18:05:00Z', allows: null, buying_power_cents: null, compared: { state: 'match', compared_at: '2026-12-28T18:05:00Z', failed_at: brokerPage.as_of } } satisfies of.BrokerPage,
    'not-safe': { ...brokerPage, state: 'not_safe', allows: { trading: true, fractions: null, shorting: true, borrowing: true }, compared: { ...brokerPage.compared, state: 'apart' } } satisfies of.BrokerPage,
    late: { ...brokerPage, state: 'late' } satisfies of.BrokerPage,
    blocked: { ...brokerPage, state: 'blocked', allows: { ...brokerPage.allows!, trading: false } } satisfies of.BrokerPage,
    ...Object.fromEntries((['keys_refused', 'wrong_kind'] as const).map(state => [state.replace('_', '-'), { ...brokerPage, state, answered_at: '2026-12-28T18:05:00Z', allows: null, buying_power_cents: null } satisfies of.BrokerPage])),
  } },
  // 45
  // 46
  // 47
  // 48
  // 49
  // 50
];
/** Every screen there is. */
export const ALL: readonly ScreenCase[] = [...SCREENS, ...LATER];
/** Those that ask the Worker, and those that only show what the phone keeps. */
export const asks = (s: ScreenCase): s is Asking => s.api !== null;
export const OWN: readonly ScreenCase[] = ALL.filter(s => !asks(s));
