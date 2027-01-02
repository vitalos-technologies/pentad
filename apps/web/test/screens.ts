// Every screen built so far, with the answers that put it in each of its own states. The state tests and the pictures
// (pictures.mjs) both read this, so a screen that is not in both is in neither.
import { FRED } from '@pentad/shared/credits';
import * as demo from '@pentad/shared/demo';
/** A later screen writes `of.Allocation`: the list of names below stays as it is, so that two of them do not meet in it. */
import { AUDIT } from '@pentad/shared/schemas';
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
/** The same order by the Owner's own hand (ADR-036): no agent's reasons, and ten minutes for the passkey. */
const byHand: ProposalDetail['proposal'] = { ...nova.proposal, origin: 'owner', status: 'approved', lapses_at: '2026-12-28T21:56:00Z', run_id: null, against: null, why: { fundamentals: null, sentiment: null, technicals: null } };
const orbt: ProposalDetail = demo.demoProposal('paper', 'prop_demo_orbt')!;
const order: OrderStatus = demo.demoOrder('paper', 'demo')!;
const orders: Orders = demo.demoOrders('paper');
const rejected: OrderStatus = { ...order, order: { ...order.order, status: 'rejected', amount_cents: null }, can_cancel: false, cash_reserved_cents: 0, reason: 'Insufficient buying power', timeline: [...order.timeline.slice(0, 2), { step: 'rejected', state: 'done', at: order.as_of, opens_at: null }] };
const discover: Discover = demo.demoDiscover('paper', 'today');
const watchlist: of.Watchlist = demo.demoWatchlist('paper');
const asset: Asset = demo.demoAsset('paper', 'NOVA')!;
const ticket: of.Ticket = demo.demoTicket('paper', 'NOVA')!;
const bars: Bars = demo.demoBars('paper', 'NOVA', '3M')!;
const alerts: Alerts = demo.demoAlerts('paper', 'NOVA')!;
const run: Run = demo.demoRun('paper', 'latest')!;
const lastRun = run.run!;
const scorecard: Scorecard = demo.demoScorecard('paper', 'all');
const news: News = demo.demoNews('paper'), edition = news.edition!;
const NO_NEWS = { lead: null, yours: [], subjects: [] }, NO_RECORDS: News['official'] = { records: [], credits: [], kept_out: null, week: null };
const calendar: Calendar = demo.demoCalendar('paper');
const notifications: Notifications = demo.demoNotifications('paper');

const NO_PRICE = { price: null, change_bps: null, priced_on: null };
const NOT_YET: Asset['research']['technicals'] = { state: 'none', label: 'No verdict', text: 'No run has looked at it yet.', bullish_bps: null, unchanged_since: null };
/** A stop-loss that sold: it has a stop price, no limit, and was approved with its buy and not by itself. */
const stopSold: OrderStatus = { ...order, order: { ...order.order, id: 'stop', side: 'sell', order_type: 'stop', status: 'filled', filled_qty: '9.895', amount_cents: 376_010 }, limit_price: null, stop_price: '380.00', average_price: '380', gain_cents: -32_654, gain_bps: -799, cash_reserved_cents: 0, can_cancel: false, timeline: [{ step: 'filled', state: 'done', at: '2026-12-30T16:01:00Z', opens_at: null }] };
/** Part of a buy filled, then it ended. What was bought is held, with its stop. */
const partFilled: OrderStatus = { ...order, order: { ...order.order, id: 'part', status: 'cancelled', filled_qty: '4', amount_cents: 165_200, held: true }, cash_reserved_cents: 0, can_cancel: false, stop_resting: '379.96', timeline: [...order.timeline.slice(0, 2), { step: 'partly_filled', state: 'done', at: '2026-12-29T14:31:00Z', opens_at: null }, { step: 'cancelled', state: 'done', at: '2026-12-29T15:05:00Z', opens_at: null }] };

export const SCREENS: readonly Asking[] = [
  { id: '01-today', path: '/', api: '/api/today', answer: today, figure: '$102,420', states: {
    empty: { ...today, run: null, watchlist: [], proposals: { waiting: 0, first: null }, equity: { days: [], pentad_cents: [], benchmark_cents: [] } } satisfies Today,
    'first-day': { ...today, portfolio: { value_cents: null, since_start_bps: null, benchmark_bps: null, last_day: null }, equity: { days: [], pentad_cents: [], benchmark_cents: [] }, run: null, watchlist: [], proposals: { waiting: 0, first: null } } satisfies Today,
    'last-day': { ...today, portfolio: { ...today.portfolio, last_day: { from: '2026-12-24', to: null, change_cents: -31_050, change_bps: -30, largest: { symbol: 'MERI', change_cents: -28_000 } } } } satisfies Today,
    'last-day-morning': { ...today, portfolio: { ...today.portfolio, last_day: { from: '2026-12-23', to: '2026-12-24', change_cents: 31_050, change_bps: 30, largest: { symbol: 'NOVA', change_cents: 24_500 } } } } satisfies Today,
    running: { ...today, run: { status: 'running', done: 64, total: 150, finished_at: null, practice: false } } satisfies Today,
    incomplete: { ...today, run: { status: 'degraded', done: 141, total: 150, finished_at: today.as_of, practice: false } } satisfies Today,
    failed: { ...today, run: { status: 'failed', done: 0, total: 150, finished_at: null, practice: false } } satisfies Today,
    // The evenings before a broker is connected (ADR-020).
    practice: { ...today, portfolio: { value_cents: null, since_start_bps: null, benchmark_bps: null, last_day: null }, equity: { days: [], pentad_cents: [], benchmark_cents: [] }, run: { ...today.run!, practice: true }, proposals: { waiting: 0, first: null }, watchlist: today.watchlist.map(w => ({ ...w, held: false })) } satisfies Today,
  } },
  { id: '02-menu', path: '/menu', api: '/api/menu', answer: menu, figure: '$102,420.00', states: {
    empty: { ...menu, unread: 0, run_status: null } satisfies Menu,
    'first-day': { ...menu, value_cents: null, unread: 0, run_status: null } satisfies Menu,
    failed: { ...menu, run_status: 'failed' } satisfies Menu,
  } },
  { id: '03-portfolio', path: '/portfolio', api: '/api/portfolio', answer: portfolio, figure: '$17,977.80', states: {
    empty: { ...portfolio, value_cents: 10_000_000, since_start_bps: 0, invested_cents: 0, cash_cents: 10_000_000, mix: [], holdings: [] } satisfies Portfolio,
    'first-day': { ...portfolio, valued_at: null, value_cents: null, since_start_bps: null, invested_cents: null, cash_cents: null, mix: [], holdings: [] } satisfies Portfolio,
    'last-day': { ...portfolio, last_day: { from: '2026-12-24', to: null, change_cents: -31_050, change_bps: -30, largest: { symbol: 'MERI', change_cents: -28_000 } } } satisfies Portfolio,
    'last-day-unknown': { ...portfolio, last_day: { from: '2026-12-24', to: null, change_cents: null, change_bps: null, largest: null } } satisfies Portfolio,
    'no-answer': { ...portfolio, valued_at: '2026-12-28T21:00:00Z', since_start_bps: null } satisfies Portfolio,
    'no-price': { ...portfolio, value_cents: null, since_start_bps: null, invested_cents: null, mix: [], holdings: [...portfolio.holdings.slice(0, 2), { ...portfolio.holdings[2]!, value_cents: null, return_bps: null }] } satisfies Portfolio,
  } },
  { id: '04-position', path: '/portfolio/MERI', api: '/api/positions/MERI?range=All', answer: position, figure: '$7,840.80', states: {
    'last-day': { ...position, last_day: { from: '2026-12-24', to: null, change_cents: -5_240, change_bps: -66, largest: null } } satisfies Position,
    'no-stop': { ...position, stop_loss: null } satisfies Position,
    'just-bought': { ...position, series: { range: 'All', days: ['2026-12-28'], prices: ['196.02'] } } satisfies Position,
    'cost-not-known': { ...position, return_cents: null, return_bps: null, avg_cost: null, series: { range: 'All', days: [], prices: [] } } satisfies Position,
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
  { id: '07-market-news', path: '/news', api: '/api/news?tab=all', answer: news, figure: 'Meridian adds two cloud regions', states: {
    empty: { ...news, pentad: [], sections: ['names'], edition: NO_NEWS, official: NO_RECORDS } satisfies News,
    'only-official-news': { ...news, pentad: [], outlets: [], edition: NO_NEWS } satisfies News,
    'no-article': { ...news, pentad: [], sections: news.sections.filter(s => s !== 'pentad') } satisfies News,
    'no-pictures': { ...news, edition: { ...edition, lead: { ...edition.lead!, image: null }, yours: edition.yours.map((n, k) => ({ ...n, image: null, ...(k === 1 && { kind: 'economy' as const }) })) } } satisfies News,
    'an-outlet-leads': { ...news, edition: { ...edition, lead: { ...edition.subjects[0]!.first, standfirst: 'The yard has work until 2031.' }, yours: [...edition.yours, edition.lead!] } } satisfies News,
    'two-answered-before': { ...news, outlets: news.outlets.slice(1).map((o, k) => (k < 2 ? { ...o, at: '2026-12-28T18:12:00Z', state: 'old' as const } : o)) } satisfies News,
    'nobody-answered': { ...news, pentad: [], official: NO_RECORDS, alpaca: { at: null, state: 'silent' }, outlets: [], sections: ['names'], edition: { ...NO_NEWS, lead: edition.lead, yours: edition.yours } } satisfies News,
    'the-evening-comes-first': { ...news, waits: true } satisfies News,
  } },
  { id: '08-calendar', path: '/calendar', api: '/api/calendar', answer: calendar, figure: 'US inflation', states: {
    empty: { ...calendar, days: calendar.days.map(d => ({ ...d, events: [] })), reminders_set: 0 } satisfies Calendar,
    credit: { ...calendar, credit: FRED } satisfies Calendar,
  } },
  { id: '09-asset', path: '/asset/NOVA', api: '/api/assets/NOVA', answer: asset, figure: '$412.60', pill: false, states: {
    'no-verdict': demo.demoAsset('paper', 'LUMA')!,
    unchanged: { ...asset, proposal: null, research: { ...asset.research, fundamentals: { ...asset.research.fundamentals, unchanged_since: '2026-12-27T21:19:00Z' }, technicals: { ...asset.research.technicals, state: 'none', label: 'No verdict', text: 'Not enough history.' } }, agree: { count: 1, of: 2 } } satisfies Asset,
    against: { ...asset, against: { check: 'fundamentals', undecided: false, label: null, fact: 'long-term debt was $14.25 billion more than cash' } } satisfies Asset,
    'against-a-loss': { ...asset, against: { check: 'fundamentals', undecided: false, label: null, fact: 'free cash flow was \u2212$1.25 billion' } } satisfies Asset,
    waiting: { ...asset, call: 'hold', agree: { count: 0, of: 0 }, proposal: null, waiting: 'Rose too fast: waiting' } satisfies Asset,
    'an-older-close': { ...asset, priced_on: '2026-12-24' } satisfies Asset,
    held: { ...asset, holding: { at: '2026-12-28T17:55:00Z', qty: '20', value_cents: 825_200, return_cents: -12_300, return_bps: -147 } } satisfies Asset,
    'first-day': { ...asset, ...NO_PRICE, day: null, holding: null, news: [], call: null, pinned: false, proposal: null, series: { days: [], prices: [], average: [] }, research: { fundamentals: NOT_YET, sentiment: NOT_YET, technicals: NOT_YET }, agree: { count: 0, of: 0 } } satisfies Asset,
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
    'not-normal': { ...agents, not_normal: ['run', 'quality', 'orders', 'round', 'stops', 'reconciliation', 'providers', 'spend', 'journal', 'backups', 'live_version', 'money', 'watchdog'] } satisfies Agents,
    'buys-stopped': { ...agents, buys_stopped: '2026-12-28' } satisfies Agents,
    'not-connected': { ...agents, broker: { state: 'no_answer', set_up: true, connected: false, reason: 'Alpaca did not answer', answered_at: '2026-12-28T21:31:00Z' } } satisfies Agents,
    'x-off': { ...agents, x_on: false, limits: { ...agents.limits, daily_budget_cents: 600 }, device: { installed: false, proposal_alerts: false } } satisfies Agents,
  } },
  { id: '14-daily-run', path: '/runs/latest', api: '/api/runs/latest', answer: run, figure: '27 min', states: {
    empty: { ...run, run: null } satisfies Run,
    running: { ...run, run: { ...lastRun, status: 'running', finished_at: null, done: 64, total: 150, proposals: [], timeline: lastRun.timeline.map((t, k) => (k < 2 ? t : { ...t, note: 'Waiting', at: null })) } } satisfies Run,
    incomplete: { ...run, run: { ...lastRun, status: 'degraded', done: 141, total: 150, missing: ['9 names had no news: the news provider did not answer.'] } } satisfies Run,
    failed: { ...run, run: { ...lastRun, status: 'failed', done: 0, total: 150, proposals: [], last_good_id: 'demo', missing: ['Prices could not be collected.'], timeline: [] } } satisfies Run,
    'no-trade': { ...run, run: { ...lastRun, proposals: [], no_trade: 'No stock or coin passed two checks.', coins_only: true } } satisfies Run,
  } },
  { id: '15-proposals', path: '/proposals', api: '/api/proposals', answer: proposals, figure: '$414.00', states: {
    empty: { ...proposals, waiting: [], blocked: [orbt.proposal] } satisfies Proposals,
    stopped: { ...proposals, waiting: [], switch_on: true } satisfies Proposals,
    against: { ...proposals, waiting: [{ ...proposals.waiting[0]!, why: { ...proposals.waiting[0]!.why, technicals: '3% below a falling 200-day average' }, against: { check: 'technicals', undecided: false, label: 'Fail', fact: null } }] } satisfies Proposals,
    undecided: { ...proposals, waiting: [{ ...proposals.waiting[0]!, why: { ...proposals.waiting[0]!.why, sentiment: '50% bullish' }, against: { check: 'sentiment', undecided: true, label: '50% bullish', fact: null } }] } satisfies Proposals,
    'against-a-figure': { ...proposals, waiting: [{ ...proposals.waiting[0]!, against: { check: 'fundamentals', undecided: false, label: null, fact: 'free cash flow was \u2212$1.25 billion' } }] } satisfies Proposals,
    'failed-recheck': { ...proposals, waiting: [{ ...proposals.waiting[0]!, status: 'failed_recheck', checks: proposals.waiting[0]!.checks.map(c => (c.key === 'daily_loss' ? { ...c, ok: false, value: '2.1% of 2%', title: 'Daily loss limit reached', text: 'The portfolio is down 2.1% today. The limit is 2%.' } : c)) }] } satisfies Proposals,
    'failed-elsewhere': { ...proposals, waiting: [{ ...proposals.waiting[0]!, status: 'failed_recheck', reasons: ['There is not enough cash for this order.'] }] } satisfies Proposals,
    several: { ...proposals, waiting: [proposals.waiting[0]!, { ...orbt.proposal, status: 'awaiting_approval', weight_bps: 400, notional_cents: 409_680, qty: '70.784', max_cost_cents: 409_627, loss_at_stop_cents: 36_453, loss_at_stop_bps: 36, checks: nova.proposal.checks, why: nova.proposal.why }] } satisfies Proposals,
  } },
  { id: '16-risk-review', path: '/proposals/prop_demo_orbt/risk', api: '/api/proposals/prop_demo_orbt', answer: orbt, figure: 'Position too large', states: {} },
  { id: '17-review-order', path: '/proposals/prop_demo_nova/review', api: '/api/proposals/prop_demo_nova', answer: nova, figure: '$4,096.53', states: {
    'market-open': { ...nova, market: 'open' } satisfies ProposalDetail,
    approved: { ...nova, proposal: { ...nova.proposal, lapses_at: '2026-12-28T21:56:00Z' } } satisfies ProposalDetail,
    sale: { ...nova, market: 'open', cash_after_cents: null, proposal: { ...nova.proposal, id: 'sale', symbol: 'MERI', sub: 'Meridian Cloud', name: 'Meridian Cloud', logo: demo.demoProtection('paper').holdings!.find(h => h.name.symbol === 'MERI')!.name.logo, side: 'sell', qty: '40', weight_bps: null, notional_cents: null, order_type: 'market', limit_price: null, stop_loss: null, stop_below_bps: null, max_cost_cents: null, loss_at_stop_cents: null, loss_at_stop_bps: null, lapses_at: '2026-12-28T21:56:00Z' }, sale: { value_cents: 784_080, gain_cents: 44_080, gain_bps: 596, stop_cancelled: true } } satisfies ProposalDetail,
    'your-own': { ...nova, proposal: byHand } satisfies ProposalDetail,
    'your-own-too-late': { ...nova, proposal: { ...byHand, status: 'expired' } } satisfies ProposalDetail,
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
    'by-you': { ...order, order: { ...order.order, origin: 'owner' } } satisfies OrderStatus,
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
    'no-line-yet': { ...scorecard, trial: { ...scorecard.trial!, week: 1 }, pentad_bps: null, benchmark_bps: null, equity: { days: [], pentad_cents: [], benchmark_cents: [] }, max_drawdown_bps: null, calls: { right: 0, total: 0, let_go: 0 }, accuracy: scorecard.accuracy.map(a => ({ ...a, pct: null })), recent: [] } satisfies Scorecard,
    marked: { ...scorecard, marks: [{ date: '2026-12-02', at: 12, symbol: 'USD', kind: 'paid_in' }, { date: '2026-12-09', at: 18, symbol: 'KITE', kind: 'not_explained' }, { date: '2026-12-15', at: 23, symbol: 'HELX', kind: 'not_comparable' }], left_out: ['LUMA'], dividends_added_cents: 2_000, calls: { ...scorecard.calls, let_go: 3 } } satisfies Scorecard,
    'first-week': { ...scorecard, trial: { ...scorecard.trial!, week: 1 }, pentad_bps: -40, benchmark_bps: 20, calls: { right: 2, total: 3, let_go: 0 }, accuracy: scorecard.accuracy.map(a => ({ ...a, pct: null })) } satisfies Scorecard,
  } },
];

// What the later screens' answers below are made from, by group. A name begins with its screen's: `movers`, `moversMany`.
// Portfolio
const cash: of.Cash = demo.demoCash('paper');
const allocation: of.Allocation = demo.demoAllocation('paper');
const profitLoss: of.ProfitLoss = demo.demoProfitLoss('paper', 'all');
const history: of.PortfolioHistory = demo.demoPortfolioHistory('paper', null);
const performance: of.Performance = demo.demoPerformance('paper', 'all');
// Markets
const movers: of.Movers = demo.demoMovers('paper', 'today');
const moversFirst = movers.shares!.names[0]!;
/** A long evening of made-up names, half of them up. */
const moversMany = Array.from({ length: 26 }, (_, k) => ({ ...moversFirst, symbol: `N${String.fromCharCode(65 + k)}`, name: 'A name', held: false, pinned: false, logo: null, price: '20.00', change_bps: 1300 - k * 100 }));
const schedule: of.Schedule = demo.demoSchedule('paper');
const alertCentre: of.AlertCentre = demo.demoAlertCentre('paper');
const alertCentreFirst = alertCentre.alerts[0]!;
// Activity
const noticeSettings: of.NoticeSettings = demo.demoNoticeSettings('paper');
const activity: of.Activity = demo.demoActivity('paper');
const lists: of.SavedLists = demo.demoSavedLists('paper');
const closed: of.ClosedPositions = demo.demoClosedPositions('paper'), closedOne = closed.items[0]!;
const trades: of.Trades = demo.demoTrades('paper'), trade = trades.items[0]!, fee = { kind: 'fee', at: '2026-12-23T00:00:00.000Z', day_only: true, side: null, price: null, order_id: null } as const;
// Research
const researchCentre: of.ResearchCentre = demo.demoResearchCentre('paper');
const agentReport: of.AgentReport = demo.demoAgentReport('paper', 'NOVA')!;
const system: of.System = demo.demoSystem('paper');
const audit: of.Audit = demo.demoAudit('paper'), auditRow = audit.items[0]!;
const researchPractice = { ...researchCentre.run!, id: 'practice-2026-12-28', practice: true };
const researchNoNews = 'News isn\'t used: no source on your list.', researchNone = { sign: 'none', label: 'No verdict' } as const;
const researchOther = (symbol: string, sub: string, over: Partial<of.ResearchName> = {}): of.ResearchName => ({ ...researchCentre.names[1]!, symbol, sub, logo: null, pinned: false, held: false, changed: [], ...over });
/** An evening with everything that can happen to a name: changed, missing, carried over, never reached. */
const researchBusy: of.ResearchCentre = {
  ...researchCentre, run: { ...researchCentre.run!, status: 'degraded' }, due: 8, done: 6, compared_with: { date: '2026-12-27', whole: false },
  names: [
    { ...researchCentre.names[0]!, changed: [{ check: 'fundamentals', from: '=', on: null }, { check: 'technicals', from: '-', on: '2026-12-23' }] }, ...researchCentre.names.slice(1).map(n => ({ ...n, changed: [] })),
    researchOther('HELD', 'A name that is held', { held: true, changed: [{ check: 'sentiment', from: '-', on: null }] }),
    researchOther('BTC/USD', 'Bitcoin', { checks: { ...researchCentre.names[1]!.checks, fundamentals: { sign: 'none', label: 'No data' } }, missing: [{ check: 'fundamentals', why: 'There was nothing to judge it on.' }] }),
    researchOther('ZZZ', 'A company with a name that is far too long for one line of a small phone, Incorporated', { call: null, changed: null, checks: { fundamentals: researchNone, sentiment: researchNone, technicals: researchNone }, missing: (['fundamentals', 'sentiment', 'technicals'] as const).map(check => ({ check, why: 'That evening did not reach it.' })) }),
  ],
};
const agentReportFact = (id: string, label: string, value: string, used: boolean): NonNullable<of.AgentReport['fundamentals']['had']>['facts'][number] => ({ id, label, value, period: 'Q3 2026', source: 'SEC 10-Q', date: '2026-11-05', used });
const agentReportFull: of.AgentReport = {
  ...agentReport, signs: { plus: ['fundamentals'], equal: ['sentiment'], minus: ['technicals'], none: [] },
  fundamentals: { ...agentReport.fundamentals, from: '2026-12-23', had: { facts: [agentReportFact('f1', 'Revenue, change on a year before', '+31%', true), agentReportFact('f2', 'Operating margin', '22.4%', true), agentReportFact('f3', 'Net income, change on a year before', '-4.2%', false), agentReportFact('f4', 'Next earnings date', '2027-01-28', false)], stories: [], missing: ['Free cash flow', 'Debt to equity'] } },
  sentiment: { ...agentReport.sentiment, verdict: { ...agentReport.sentiment.verdict, state: 'neutral', label: '50% bullish', bullish_bps: 5_000 }, had: { facts: [], missing: [], stories: [
    { id: 's1', headline: 'Novaline <b>raises</b> its guidance for the third time this year, and says demand is strong', source: 'A newsroom', published_at: '2026-12-28T14:05:00Z', read_as: 'bullish', used: true },
    { id: 's2', headline: 'Analysts ask whether the price has run ahead', source: 'Another newsroom', published_at: '2026-12-27T09:30:00Z', read_as: 'bearish', used: true },
    { id: 's3', headline: 'Novaline opens an office', source: 'A newsroom', published_at: '2026-12-26T09:30:00Z', read_as: null, used: false },
  ] } },
  technicals: { verdict: { ...agentReport.technicals.verdict, state: 'negative', label: 'Fail', text: '3% below the 200-day average.' }, above_bps: -300, rising_weeks: 0, average: '425.36' },
  manager: { call: 'hold', weight_bps: null, reason: 'Two of three checks must be positive for a buy.', note: 'Results are due within five days.' },
};
const decisionJournal: of.DecisionJournal = demo.demoDecisions('paper');
const [decisionJournalBought] = decisionJournal.items, decisionJournalReason = 'Fundamentals and Technicals are both positive.';
const decisionJournalItem = (id: string, over: Partial<of.Decision>, proposal: Partial<NonNullable<of.Decision['proposal']>> | null = {}): of.Decision => ({ ...decisionJournalBought!, id, run_id: 'demo', reason: decisionJournalReason, ...over, proposal: proposal && { ...decisionJournalBought!.proposal!, ...proposal } });
const decisionJournalLimit = { key: 'position_limit', label: 'Position limit', ok: false, value: '12% of 10%' } as const, decisionJournalSent = { id: 'demo', status: 'filled', qty: '9.895', filled_qty: '9.895', avg_fill_price: '413.20' } as const;
/** Every way a decisionJournalItem can go. */
const decisionJournalWays: of.DecisionJournal = { ...decisionJournal, next: 'call_demo_9', items: [
  decisionJournalItem('w1', { order: decisionJournalSent, grade: { of: 'trade', grade: 'right', final: false, move_bps: 320, let_go: false }, note: 'Results are due within five days.' }, { status: 'confirmed', answer: { what: 'confirmed', at: '2026-12-28T21:58:00Z' } }),
  decisionJournalItem('w2', { grade: { of: 'call', grade: 'wrong', final: true, move_bps: -410, let_go: false } }, { status: 'blocked', failed: [decisionJournalLimit] }),
  decisionJournalItem('w3', {}, { status: 'skipped', answer: { what: 'skipped', at: '2026-12-28T22:10:00Z' } }),
  decisionJournalItem('w4', {}, { status: 'expired', expired_because: 'newer_run' }),
  decisionJournalItem('w5', {}, { status: 'failed_recheck', failed: [decisionJournalLimit], answer: { what: 'approved', at: '2026-12-28T21:50:00Z' } }),
  decisionJournalItem('w6', { at: '2026-12-27T21:39:00Z', order: { ...decisionJournalSent, id: 'part', status: 'cancelled', filled_qty: '4', avg_fill_price: '413.00' } }, { status: 'closed', answer: { what: 'confirmed', at: '2026-12-27T21:58:00Z' } }),
  decisionJournalItem('w7', { at: '2026-12-27T21:39:00Z', order: { ...decisionJournalSent, id: 'none', status: 'rejected', filled_qty: '0', avg_fill_price: null } }, { status: 'closed', answer: { what: 'confirmed', at: '2026-12-27T21:58:00Z' } }),
  decisionJournalItem('w8', { at: '2026-12-27T21:39:00Z', symbol: 'BTC/USD', sub: 'Bitcoin', logo: null, call: 'hold', weight_bps: null, grade: { of: 'call', grade: 'wrong', final: true, move_bps: null, let_go: true } }, null),
  decisionJournalItem('w9', { at: '2026-12-26T21:39:00Z', practice: true, has_report: false }, null), // that evening failed
] };

const aiUsage: of.AiUsage = demo.demoAiUsage('paper', { limit_micro: 6_000_000, tell_micro: 1_000_000 });
const aiUsageDear: of.AiUsage = { ...aiUsage, month: { ...aiUsage.month, micro: aiUsage.month.micro - aiUsage.days[1]!.count!.micro + 1_310_050 }, days: aiUsage.days.map((d, k) => (k === 1 ? { ...d, count: { micro: 1_310_050, calls: 152, at_most: 2, agents: { fundamentals: 23_100, sentiment: 1_262_000, manager: 24_900, other: 50 }, runs: [{ id: 'demo', micro: 1_310_000, calls: 151 }, { id: null, micro: 50, calls: 1 }] } } : d)) };
// Intelligence
const intel = demo.demoIntelligence('paper'), intelSectors = demo.demoIntelSectors('paper'), intelCrypto = demo.demoIntelCrypto('paper'), intelFindings = demo.demoIntelFindings('paper'), intelSources = demo.demoIntelSources('paper');
const intelScorecard = demo.demoIntelScorecard('paper'), intelReport = demo.demoIntelReport('paper', 'sample-NOVA-2026-12-27')!, intelName = demo.demoAssetIntelligence('paper', 'NOVA')!;
const noReading = (reading: of.Reading['reading']): of.Reading => ({ reading, value: null, level: null, direction: null, freshness: 'unavailable', why: 'Nothing has been worked out yet.', at: null, parts: [] });
// Safety
const security: of.Security = demo.demoSecurity('paper');
const risk: of.Risk = demo.demoRisk('paper');
const ownLimits: of.Limits = demo.demoLimits('paper');
const protection: of.Protection = demo.demoProtection('paper');
const reconciliation: of.Reconciliation = demo.demoReconciliation('paper');
const incident: of.Incident = demo.demoIncident('paper');
const brokerPage: of.BrokerPage = demo.demoBrokerPage('paper');
// App
const searchIndex: of.SearchIndex = demo.demoSearch('paper');

/** The sample with other values for some names, and everything the screen adds up from them worked out again: a picture's parts make its whole. */
const valued = (values: Record<string, number | null>, cash = allocation.cash!.value_cents): of.Allocation => {
  const held = allocation.names.map(n => ({ ...n, value_cents: n.symbol in values ? values[n.symbol]! : n.value_cents })), known = held.filter(n => n.value_cents !== null);
  const sum = (all: typeof held): number => all.reduce((s, n) => s + n.value_cents!, 0), total = sum(known) + cash, weight = (cents: number): number => Math.round((cents / total) * 10_000);
  const slices = (label: (n: (typeof held)[number]) => string): of.Allocation['classes'] => [...new Set(known.map(label))]
    .map(name => ({ label: name, value_cents: sum(known.filter(n => label(n) === name)) })).map(x => ({ ...x, weight_bps: weight(x.value_cents) })).sort((a, b) => b.value_cents - a.value_cents);
  return {
    ...allocation, total_cents: total, not_valued: held.filter(n => n.value_cents === null).map(n => n.symbol), cash: { value_cents: cash, weight_bps: weight(cash) },
    names: held.map(n => ({ ...n, weight_bps: n.value_cents === null ? null : weight(n.value_cents), over_limit: n.value_cents === null ? null : n.value_cents * 10_000 > total * allocation.max_position_bps })),
    classes: slices(n => (n.class === 'coin' ? 'Coins' : 'Shares')), sectors: slices(n => (n.class === 'coin' ? 'Coins' : n.sector ?? 'No sector known')),
  };
};
const article = demo.demoArticle('paper', 'economy-us-cpi-2026-12-16')!;

/** The screens after the 20 of the mockup, in the order of their numbers (ADR-026). They pass the same tests, in a list of their own because Phase 6 counts the 20. */
export const LATER: readonly ScreenCase[] = [
  // 21
  { id: '21-activity', path: '/activity', api: '/api/activity?filter=all', answer: activity, figure: 'The daily run finished.', states: {
    empty: { ...activity, items: [] } satisfies of.Activity,
    'more-to-come': { ...activity, next: '2026-12-18T15:00:00.000Z~filled:x' } satisfies of.Activity,
    'something-else': { ...activity, items: [{ id: 'x', kind: 'system', at: activity.as_of, text: 'Another event.', amount_cents: null, name: null, link: '/agents' }, ...activity.items] } satisfies of.Activity,
  } },
  // 22
  { id: '22-search', path: '/search', api: '/api/search', answer: searchIndex, figure: 'What you type stays on this phone.', states: {
    'nothing-yet': { ...searchIndex, names: [], orders: [], decisions: [] } satisfies of.SearchIndex,
  } },
  // 23
  { id: '23-shortcuts', path: '/shortcuts', api: null, answer: { mode: 'paper', sample: false }, figure: '3 of 5', kept: { 'pentad:shortcuts': '["orders","news","risk"]' }, states: {} },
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
  { id: '25-allocation', path: '/allocation', api: '/api/allocation', answer: allocation, figure: '82.45%', states: {
    empty: { ...allocation, total_cents: allocation.cash!.value_cents, cash: { ...allocation.cash!, weight_bps: 10_000 }, names: [], classes: [], sectors: [] } satisfies of.Allocation,
    'first-day': { ...allocation, valued_at: null, total_cents: null, cash: null, names: [], classes: [], sectors: [] } satisfies of.Allocation,
    'no-price': valued({ HELX: null }),
    'over-limit': valued({ MERI: 1_167_600 }, 8_060_700),
  } },
  // 26
  { id: '26-profit-loss', path: '/profit-loss', api: '/api/profit-loss?range=all', answer: profitLoss, figure: 'Gains made by selling', states: {
    'first-day': { ...profitLoss, period: null, parts: null, names: [] } satisfies of.ProfitLoss,
    mixed: {
      ...profitLoss, period: { ...profitLoss.period!, to_cents: 9_991_336 }, cost_not_known: ['MERI'], not_explained: { names: ['HELX'], cash_cents: 11 },
      parts: { change_cents: -8_664, made_cents: null, open_cents: null, gain_cents: -58_375, income_cents: 700, fees_cents: -100, paid_cents: 50_000, not_explained_cents: -889 }, names: profitLoss.names.map(n => (n.symbol === 'HELX' ? { ...n, made_cents: null, open_cents: null, gain_cents: null } : n.symbol === 'MERI' ? { ...n, made_cents: null, open_cents: null } : n)),
    } satisfies of.ProfitLoss,
  } },
  // 27
  { id: '27-portfolio-history', path: '/portfolio-history', api: '/api/portfolio-history', answer: history, figure: 'US closes', states: {
    'first-day': { ...history, days: [], day: null } satisfies of.PortfolioHistory,
    gap: { ...history, days: history.days.map((d, k) => (k === 1 ? { ...d, value_cents: null, change_cents: null } : d)), day: null } satisfies of.PortfolioHistory,
    events: { ...history, day: { ...history.day!, events: [
      { at: '2026-12-24T15:00:00.000Z', day_only: false, kind: 'buy', symbol: 'HELX', qty: '50', cents: -450_000, ours: true }, { at: '2026-12-28T00:00:00.000Z', day_only: true, kind: 'dividend', symbol: 'MERI', qty: null, cents: 700, ours: true }, { at: '2026-12-28T00:00:00.000Z', day_only: true, kind: 'money', symbol: null, qty: null, cents: 50_000, ours: false },
    ] } } satisfies of.PortfolioHistory,
  } },
  // 28
  { id: '28-lists', path: '/lists', api: '/api/lists', answer: lists, figure: 'Energy and space', states: {
    empty: { ...lists, lists: [] } satisfies of.SavedLists,
    full: { ...lists, most: 2, lists: [{ ...lists.lists[0]!, name: 'A name of forty characters, W and nothing' }, { ...lists.lists[1]!, names: [] }] } satisfies of.SavedLists,
  } },
  // 29
  { id: '29-market-movers', path: '/movers', api: '/api/movers?period=today', answer: movers, figure: 'Rose most', states: {
    'no-two-closes': { ...movers, shares: null } satisfies of.Movers,
    many: { ...movers, shares: { ...movers.shares!, names: moversMany, left_out: 3 } } satisfies of.Movers,
    'only-up': { ...movers, shares: { ...movers.shares!, names: [moversFirst, { ...moversFirst, symbol: 'STIL', logo: null, change_bps: 0 }] } } satisfies of.Movers,
  } },
  // 30
  { id: '30-trades', path: '/trades', api: '/api/trades?filter=all', answer: trades, figure: '$2,510.00', states: {
    empty: { ...trades, items: [] } satisfies of.Trades,
    // One order in two parts, a fee of the day, one taken in the coin, a trade made in Alpaca's own app, and one without its amount.
    'every-kind': { ...trades, next: '2026-12-01T00:00:00Z~f:1', items: [
      { ...trade, id: 'f:9', qty: '60', amount_cents: 150_600, part: { n: 2, of: 2 } }, { ...trade, id: 'f:8', at: '2026-12-23T14:58:00Z', qty: '40', amount_cents: 100_400, part: { n: 1, of: 2 } },
      { ...trade, ...fee, id: 'x:3', name: null, qty: null, unit: null, amount_cents: 12 }, { ...trade, ...fee, id: 'x:2', at: '2026-12-22T00:00:00.000Z', name: { ...trade.name!, symbol: 'ORBT/USD', sub: 'Orbit · Crypto', logo: null }, qty: '0.25', unit: 'units', amount_cents: null },
      { ...trade, id: 'x:1', at: '2026-12-21T16:02:00Z', side: 'buy', order_id: null, amount_cents: null },
    ] } satisfies of.Trades,
  } },
  // 31
  { id: '31-closed-positions', path: '/closed-positions', api: '/api/closed-positions', answer: closed, figure: '+$1,742.20', states: {
    empty: { ...closed, items: [] } satisfies of.ClosedPositions,
    // A loss, one of the same day, one that nobody can tell, one bought in no record, and a name that went without a word.
    mixed: { ...closed, next: 'KITE:1', not_told: ['HELX'], items: [
      { ...closedOne, id: 'KITE:4', gain_cents: -12_345, gain_bps: -469 }, { ...closedOne, id: 'KITE:3', at: '2026-12-22T17:00:00Z', from: '2026-12-22T15:00:00Z', fills: 5, gain_cents: 0, gain_bps: 0 },
      { ...closedOne, id: 'KITE:2', at: '2026-12-21T17:00:00Z', gain_cents: null, gain_bps: null }, { ...closedOne, id: 'KITE:1', at: '2026-12-18T17:00:00Z', from: null, fills: 1, bought_cents: 0, gain_cents: null, gain_bps: null },
    ] } satisfies of.ClosedPositions,
  } },
  // 32
  { id: '32-research-centre', path: '/research', api: '/api/research', answer: researchCentre, figure: 'Run complete', states: {
    empty: { ...researchCentre, run: null, due: 0, done: 0, pinned: 0, names: [] } satisfies of.ResearchCentre,
    'changed-and-missing': researchBusy,
    'practice-without-news': { ...researchCentre, run: researchPractice, compared_with: { date: '2026-12-27', whole: true }, names: researchCentre.names.map(n => ({ ...n, changed: [], checks: { ...n.checks, sentiment: { sign: 'none', label: 'Not used' } } })) } satisfies of.ResearchCentre,
    // A US holiday: only the coin was looked at, and the shares keep what they had, each with its day.
    'coins-only': { ...researchCentre, done: 1, coins_only: true, compared_with: { date: '2026-12-27', whole: true }, names: researchCentre.names.map(n => ({ ...n, changed: [], missing: n.symbol === 'ORBT' ? [] : (['fundamentals', 'sentiment', 'technicals'] as const).map(check => ({ check, why: 'From 24 Dec: the US market was closed.' })) })) } satisfies of.ResearchCentre,
  } },
  // 33
  { id: '33-agent-report', path: '/research/demo/NOVA', api: '/api/research/NOVA?run=demo', answer: agentReport, figure: '62% bullish', states: {
    'all-that-it-had': agentReportFull,
    'practice-without-news': { ...agentReportFull, run: researchPractice, sentiment: { verdict: { state: 'none', label: 'Not used', text: researchNoNews, bullish_bps: null, unchanged_since: null }, from: null, had: null }, signs: { plus: ['fundamentals'], equal: [], minus: ['technicals'], none: ['sentiment'] } } satisfies of.AgentReport,
    'no-verdict': { ...agentReport, technicals: { verdict: NOT_YET, above_bps: null, rising_weeks: null, average: null }, manager: null, signs: { plus: ['fundamentals', 'sentiment'], equal: [], minus: [], none: ['technicals'] } } satisfies of.AgentReport,
  } },
  // 34
  { id: '34-decision-journal', path: '/decisions', api: '/api/decisions', answer: decisionJournal, figure: 'Buy NOVA · 4% of portfolio', states: {
    empty: { ...decisionJournal, items: [] } satisfies of.DecisionJournal, 'every-way': decisionJournalWays,
  } },
  // 35
  { id: '35-research-schedule', path: '/schedule', api: '/api/schedule', answer: schedule, figure: 'Martin Luther King Jr. Day', states: {
    'first-day': { ...schedule, last_good: null, has_list: false } satisfies of.Schedule,
    missed: { ...schedule, missed: [{ day: '2026-12-28', what: 'late', run_id: 'demo' }, { day: '2026-12-27', what: 'no_run', run_id: null }, { day: '2026-12-26', what: 'failed', run_id: 'demo' }, { day: '2026-12-23', what: 'not_whole', run_id: 'demo' }, { day: '2026-12-22', what: 'not_finished', run_id: 'demo' }] } satisfies of.Schedule,
    'days-not-known': { ...schedule, runs: schedule.runs.map(r => (r.closed === 'Weekend' ? r : { ...r, covers: 'not_known', closed: null })), closed_days: [], closed_known_until: '2026-12-28' } satisfies of.Schedule,
  } },
  // 36
  // 37
  { id: '37-risk-dashboard', path: '/risk', api: '/api/risk', answer: risk, figure: 'Buying is open', states: {
    'nothing-held': { ...risk, position: { ...risk.position, largest: { name: null, weight_bps: 0 } }, new_trades: { limit: 3, used: 0 }, cash: { cents: 10_000_000, reserved_cents: 0 } } satisfies of.Risk,
    // Everything that can stop a buy at once, with long lists of names.
    stopped: { ...risk, switch_on: true, incidents: [{ id: 'demo', kind: 'stopped', name: null, seen_at: '2026-12-28T15:04:00Z' }, { id: 'demo2', kind: 'no_stop', name: protection.holdings![0]!.name, seen_at: '2026-12-28T14:54:00Z' }], daily_loss: { limit_bps: 200, used: '2.4%', stopped: true }, new_trades: { limit: 3, used: 3 }, buying: { state: 'stopped', reasons: (['switch_on', 'loss_day', 'trades_used', 'account_blocked', 'account_not_safe', 'other_account', 'no_stop', 'unanswered', 'stranger'] as const).map(why => ({ why, names: why === 'no_stop' ? ['MERI', 'ORBT', 'HELX'] : why === 'stranger' ? ['LUMA', 'BTC/USD'] : [] })) } } satisfies of.Risk,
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
  { id: '41-alert-centre', path: '/alerts', api: '/api/alerts/all', answer: alertCentre, figure: 'KITE falls below $24.00', states: {
    empty: { ...alertCentre, alerts: [] } satisfies of.AlertCentre,
    'every-state': { ...alertCentre, alerts: [{ ...alertCentreFirst, id: 'a', state: 'not_seen', last_price: null, last_price_at: null, push: false, frequency: 'always' }, { ...alertCentreFirst, id: 'b', symbol: 'OLDN', logo: null, name: null, covered: false }, { ...alertCentreFirst, id: 'c', symbol: 'MERI', logo: alertCentre.alerts[2]!.logo, state: 'split' }, { ...alertCentreFirst, id: 'd', symbol: 'GONE', logo: null, name: null, covered: false, state: 'went_off', frequency: 'once', last_fired_at: '2025-12-21T16:40:00Z', last_price_at: '2025-12-21T16:40:00Z' }] } satisfies of.AlertCentre,
  } },
  // 42
  { id: '42-notification-preferences', path: '/notification-settings', api: '/api/notification-settings', answer: noticeSettings, figure: 'What may wait', states: {
    'some-off': { ...noticeSettings, muted: ['proposals', 'reminders'], quiet: null } satisfies of.NoticeSettings,
    'proposal-alerts-off': { ...noticeSettings, proposal_alerts: false } satisfies of.NoticeSettings,
    'no-device': { ...noticeSettings, proposal_alerts: false, devices: 0, quiet: null } satisfies of.NoticeSettings,
  } },
  // 43
  { id: '43-analytics', path: '/analytics', api: '/api/performance?range=all', answer: performance, figure: 'What the trades earned', states: {
    'first-day': { ...performance, period: null, right: { checks: [], names: [], sectors: [] }, earned: { names: [], sectors: [], left_out: [] } } satisfies of.Performance,
    ranked: { ...performance, right: { ...performance.right, sectors: [{ label: 'Cloud', right: 12, final: 17, ranked: true }, { label: 'Energy', right: 2, final: 2, ranked: false }] }, earned: { ...performance.earned, left_out: ['LUMA'] } } satisfies of.Performance,
  } },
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
  { id: '45-security', path: '/security', api: '/api/security', answer: security, figure: 'Not used yet', states: {
    'none-set-up': { ...security, passkeys: [], code_since: null } satisfies of.Security,
    restored: { ...security, standing: 'restored', passkeys: [], code_since: null } satisfies of.Security,
    'cannot-check': { ...security, standing: 'unknown', passkeys: [], code_since: null } satisfies of.Security,
    'code-never-typed-back': { ...security, sample: false, code_waits: true, passkeys: [...security.passkeys, { name: 'A name that somebody has made far too long, 40', created_at: security.as_of, last_used: { at: security.as_of, for: 'other' } }] } satisfies of.Security,
  } },
  // 46
  { id: '46-display', path: '/preferences', api: null, kept: { 'pentad:hide-amounts': '1' }, answer: { mode: 'paper', sample: false }, figure: 'Larger rows', states: {} },
  // 47
  { id: '47-system', path: '/system', api: '/api/system', answer: system, figure: 'Match with Alpaca', states: {
    empty: { ...system, parts: system.parts.map(p => ({ ...p, state: 'off', last_good_at: null })) } satisfies of.System,
    // One of each: what is not known, late or never went well looks like none of the others.
    trouble: { ...system, parts: system.parts.map((p, k) => ({ ...p, state: (['bad', 'late', 'ok', 'unknown', 'bad'] as const)[k]!, last_good_at: k === 4 ? null : k === 1 ? '2026-12-27T21:19:00Z' : p.last_good_at })) } satisfies of.System,
  } },
  // 48
  { id: '48-ai-usage', path: '/costs', api: '/api/ai-usage', answer: aiUsage, figure: '4 days counted since 1 Dec', states: {
    empty: { ...aiUsage, month: { ...aiUsage.month, micro: 0, days_counted: 0 }, days: aiUsage.days.map(d => ({ ...d, count: null })) } satisfies of.AiUsage, 'a-dear-day': aiUsageDear,
    'not-today': { ...aiUsage, days: aiUsage.days.map((d, k) => (k === 0 ? { ...d, count: null } : d)) } satisfies of.AiUsage,
  } },
  // 49
  { id: '49-audit', path: '/audit', api: '/api/audit?filter=all', answer: audit, figure: 'You approved a proposal: Buy NOVA', states: {
    empty: { ...audit, items: [] } satisfies of.Audit,
    'every-kind': { ...audit, next: '2026-12-01T00:00:00.000Z~a:1', items: [...Object.values(AUDIT).flat(), 'other' as const].map((kind, k) => ({ ...auditRow, id: `a:${k}`, at: new Date(Date.parse(audit.as_of) - k * 2 * 3_600_000).toISOString(), kind, name: null, side: null, order_id: null,
      ...(kind === 'stopped' && { cause: 'overspend' as const }), ...(kind === 'universe_let_in' && { names: { in: 12, out: 9 } }), ...(kind.startsWith('device') && { device: 'Windows computer' }) })) } satisfies of.Audit,
  } },
  // 50
  { id: '50-help', path: '/help', api: null, answer: { mode: 'paper', sample: false }, figure: 'Step by step', states: {} },
  { id: '51-help-topic', path: '/help/safety', api: null, answer: { mode: 'paper', sample: false }, figure: 'Stop everything, and what to do when something is wrong', states: {} },
  { id: '52-help-article', path: '/help/safety/stop-all-trading', api: null, answer: { mode: 'paper', sample: false }, figure: 'Go on again', states: {} },
  // 53
  { id: '53-start', path: '/start', api: '/api/agents', answer: agents, figure: 'Fill your watchlist', states: {
    'nothing-done': { ...agents, sample: false, device: { installed: false, proposal_alerts: false } } satisfies Agents,
  } },
  { id: '63-settings', path: '/settings', api: '/api/agents', answer: agents, figure: 'Risk limits', states: {
    'x-off': { ...agents, x_on: false, device: { installed: false, proposal_alerts: false } } satisfies Agents,
  } },
  { id: '64-order', path: '/asset/NOVA/order', api: '/api/assets/NOVA/ticket', answer: ticket, figure: 'Novaline Systems', states: {
    held: demo.demoTicket('paper', 'MERI')!,
    practice: { ...ticket, sample: false, value_cents: null, cash_cents: null, why_not: { code: 'practice', proposal_id: null } } satisfies of.Ticket,
    'not-connected': { ...ticket, sample: false, value_cents: null, cash_cents: null, why_not: { code: 'not_connected', proposal_id: null } } satisfies of.Ticket,
    stopped: { ...ticket, why_not: { code: 'stopped', proposal_id: null } } satisfies of.Ticket,
    'one-is-waiting': { ...ticket, why_not: { code: 'own_waiting', proposal_id: 'prop_demo_nova' } } satisfies of.Ticket,
    'no-price': { ...ticket, limit_price: null, stop_price: null } satisfies of.Ticket,
  } },
  { id: '65-risk-limits', path: '/settings/limits', api: '/api/limits', answer: ownLimits, figure: 'Maximum position', states: {
    'real-data': { ...ownLimits, sample: false } satisfies of.Limits,
    // A lower loss limit is kept, a higher position still waits its 12 hours, and neither is in force.
    waiting: { ...ownLimits, sample: false, limits: ownLimits.limits.map(l => (l.name === 'daily_loss' ? { ...l, kept: 100 } : l.name === 'max_position' ? { ...l, waits: { value: 1_200, counts_from: '2026-12-29T21:15:00.000Z', made_at: '2026-12-28T20:10:00.000Z' } } : l)) } satisfies of.Limits,
    stopped: { ...ownLimits, sample: false, no_raise: 'stopped' } satisfies of.Limits,
    'ai-above-6': { ...ownLimits, sample: false, limits: ownLimits.limits.map(l => (l.name === 'ai_budget' ? { ...l, in_force: 6_000_000, kept: 8_000_000 } : l)) } satisfies of.Limits,
  } },
  { id: '66-learn', path: '/learn', api: null, answer: { mode: 'paper', sample: false }, figure: 'Protect your money', states: {} },
  { id: '67-lesson', path: '/learn/stop-loss', api: null, answer: { mode: 'paper', sample: false }, figure: 'An order that waits', states: {} },
  // 68
  { id: '68-intelligence', path: '/intelligence', api: '/api/intelligence', answer: intel, figure: 'Overall reading', states: {
    'nothing-read': { ...intel, sample: false, credits: [], state: { sources_ok: 0, sources: 8, sources_off: 8, last_at: null, looked_at: null, covered: 0, names: 150, stories_24h: 0 }, market: [noReading('overall')], brief: null, moved: [], risks: [], opportunities: [], sectors: [], ahead: [], feed: [], next: null },
    'a-source-is-down': { ...intel, state: { ...intel.state, sources_ok: 6 } }, 'nothing-found': { ...intel, risks: [], opportunities: [], moved: [], feed: [], next: null },
    falling: { ...intel, market: intel.market.map(r => (r.reading === 'overall' ? { ...r, value: -38, direction: 'deteriorating', freshness: 'stale' } : r)) },
  } satisfies Record<string, of.Intelligence> },
  { id: '70-intel-sectors', path: '/intelligence/sectors', api: '/api/intelligence/sectors', answer: intelSectors, figure: '13 of 14', states: {
    'nothing-read': { ...intelSectors, sectors: [] }, 'no-prices': { ...intelSectors, sectors: intelSectors.sectors.map(s => ({ ...s, sector: `${s.sector} and what belongs to it`, performance_bps: null, feed: [] })) },
  } satisfies Record<string, of.IntelSectors> },
  { id: '71-intel-crypto', path: '/intelligence/crypto', api: '/api/intelligence/crypto', answer: intelCrypto, figure: 'Greed', states: {
    'nothing-read': { ...intelCrypto, credits: [], mood: null, market: [noReading('overall')], coins: [], feed: [] },
    'first-day': { ...intelCrypto, mood: { ...intelCrypto.mood!, value: 8, label: 'Extreme Fear', before: null, history: intelCrypto.mood!.history.slice(-1) }, coins: intelCrypto.coins.map(c => ({ ...c, symbol: 'BTC/USD', overall: null, direction: null, line: null, risk: 'critical' })) },
  } satisfies Record<string, of.IntelCrypto> },
  { id: '72-intel-findings', path: '/intelligence/findings', api: '/api/intelligence/findings', answer: intelFindings, figure: 'High', states: {
    'nothing-found': { ...intelFindings, risks: [], opportunities: [], exposure: [] }, 'nobody-has-looked': { ...intelFindings, looked_at: null, risks: [], opportunities: [], exposure: null },
  } satisfies Record<string, of.IntelFindings> },
  { id: '73-intel-sources', path: '/intelligence/sources', api: '/api/intelligence/sources', answer: intelSources, figure: '7 of 7', states: {
    'some-are-down': { ...intelSources, sources: intelSources.sources.map((s, k) => ({ ...s, state: (['down', 'late', 'off', 'ok'] as const)[k % 4]!, last_ok_at: k % 4 === 2 ? null : s.last_ok_at, good_share_pct: k % 4 === 2 ? null : 62 })) },
    'engine-off': { ...intelSources, sources: intelSources.sources.map(s => ({ ...s, state: 'off', last_ok_at: null, good_share_pct: null, items_24h: 0 })), matching: null, spend: { today_micro_usd: 0, month_micro_usd: 0, limit_micro_usd: 2_000_000 } },
    'no-outlet-answers': { ...intelSources, headlines: intelSources.headlines.map((h, k) => ({ ...h, state: (['not_asked', 'refused', 'unreadable', 'silent'] as const)[k % 4]!, at: k % 2 ? null : h.at })) },
  } satisfies Record<string, of.IntelSources> },
  { id: '74-intel-scorecard', path: '/intelligence/scorecard', api: '/api/intelligence/scorecard', answer: intelScorecard, figure: 'Winners', states: {
    'kept-back': { ...intelScorecard, kept_back: true, days: 0, began_on: null, a: null, b: null, line: [], differ: [] },
    'not-running': { ...intelScorecard, runs: false, days: 0, began_on: null, a: null, b: null, line: [], differ: [] }, 'not-begun': { ...intelScorecard, days: 0, began_on: null, a: null, b: null, line: [], differ: [], readings: [] },
    'enough-days': { ...intelScorecard, days: 90, a: { ...intelScorecard.a!, winners_pct: 54 }, b: { ...intelScorecard.b!, winners_pct: 51, return_bps: -120, swing_bps: null }, line: intelScorecard.line.map(l => ({ ...l, benchmark_cents: null })) },
  } satisfies Record<string, of.IntelScorecard> },
  { id: '75-intel-report', path: `/intelligence/reports/${intelReport.id}`, api: `/api/intelligence/reports/${intelReport.id}`, answer: intelReport, figure: 'What changed', states: {
    'of-the-market': { ...intelReport, name: null, report: { ...intelReport.report, dropped: 3 } },
  } satisfies Record<string, of.IntelReport> },
  { id: '69-name-intelligence', path: '/intelligence/NOVA', api: '/api/intelligence/assets/NOVA', answer: intelName, figure: 'Overall reading', pill: false, states: {
    'nothing-read': { ...demo.demoAssetIntelligence('paper', 'VOLT')!, sample: false, credits: [] }, 'held-and-falling': { ...demo.demoAssetIntelligence('paper', 'KITE')!, held: true, articles: { day: null, three_days: 1, since: '2026-12-27T20:16:00.000Z', until: '2026-12-28T21:16:00.000Z', usual: null, newest_at: '2026-12-28T20:59:00.000Z', events: [] } },
    'news-not-read': { ...intelName, articles: { day: null, three_days: null, since: null, until: '2026-12-26T21:16:00.000Z', usual: null, newest_at: null, events: [] } },
    long: { ...intelName, articles: { ...intelName.articles, day: 48, three_days: 131, usual: 37.5, events: ['profit_warning', 'share_issue', 'deal', 'accounting'] }, name: 'A company with a name that is far too long for one line of a small phone, Incorporated', insiders: Array.from({ length: 9 }, (_, k) => ({ ...intelName.insiders[k % 4]!, id: `x${k}`, person: 'Somebody-With A Very Longsurname', qty: '1234567.891', value_cents: 123_456_789_00 })), events: Array.from({ length: 6 }, (_, k) => ({ ...intelName.events[k % 3]!, id: `e${k}`, move_bps: null, sector_move_bps: null })) },
  } satisfies Record<string, of.AssetIntelligence> },
  { id: '77-article', path: '/news/economy-us-cpi-2026-12-16', api: '/api/articles/economy-us-cpi-2026-12-16', answer: article, figure: 'Unemployment was 4.2% in the same month.', states: {
    corrected: demo.demoArticle('paper', 'economy-us-gdp-2026-12-23')!,
    'with-a-name': demo.demoArticle('paper', 'notice-kite-2026-12-28')!,
    table: { ...demo.demoArticle('paper', 'briefing-morning-2026-12-28')!, more: [] } satisfies of.NewsArticle,
    revised: { ...article, revised: [{ text: 'Since revised: inflation in November 2026 from 2.9% to 2.8%, 14 January', at: '2027-01-14T05:37:00Z' }] } satisfies of.NewsArticle,
    withdrawn: { ...article, standfirst: '', paragraphs: [], graphics: [], notes: [], withdrawn: { text: 'The Bureau of Labor Statistics has changed its figure for November 2026: from 2.9% to 2.8%.', at: '2026-12-22T14:10:00Z' } } satisfies of.NewsArticle,
  } },
];
/** Every screen there is. */
export const ALL: readonly ScreenCase[] = [...SCREENS, ...LATER];
/** Those that ask the Worker, and those that only show what the phone keeps. */
export const asks = (s: ScreenCase): s is Asking => s.api !== null;
export const OWN: readonly ScreenCase[] = ALL.filter(s => !asks(s));
