// Screens 13 and 15 to 19 from the mockup's sample data, and what their buttons answer while it is served. Nothing here
// is kept and nothing is sent: the next read is the mockup again.
import demo from './fixtures/demo.json' with { type: 'json' };
import type { Agents, ApproveResult, CancelResult, Check, ConfirmResult, Incident, Limits, Order, Orders, OrderStatus, Passkeys, Proposal, ProposalDetail, Proposals, Protection, PushState, Reconciliation, Risk, SkipResult, Switched, TradeFilter, Trades } from './schemas/index.ts';
import { assetOf, bps, cents, envelope, named, type Mode } from './demo-common.ts';

const at = (day: number, clock: string): string => `2026-12-${day}T${clock}:00Z`;
const { NOVA } = demo.research;

/** Bought at its limit and sold at its stop-loss. */
const lossAt = (p: { max_cost: number; qty: number; stop_loss: number }): number => cents(p.max_cost) - Math.floor(p.qty * p.stop_loss * 100);

function proposal(id: string): Proposal | null {
  const p = demo.proposals.find(x => x.id === id);
  if (!p) return null;
  const { name, unit } = assetOf(p.symbol);
  return {
    id, ...named(p.symbol), name, side: p.side as 'buy', status: p.status as 'blocked', expired_because: null,
    created_at: p.status === 'blocked' ? at(21, '21:42') : demo.meta.as_of,
    unit: unit as 'shares', qty: String(p.qty), weight_bps: bps(p.weight_pct), notional_cents: cents(p.notional),
    order_type: 'limit', limit_price: p.limit_price.toFixed(2), time_in_force: unit === 'shares' ? 'day' : 'gtc',
    stop_loss: p.stop_loss.toFixed(2), stop_below_bps: -bps(p.stop_pct), max_cost_cents: cents(p.max_cost),
    ...(p.status === 'awaiting_approval' && { ends_at: at(29, '21:15') }), loss_at_stop_cents: lossAt(p), loss_at_stop_bps: bps((lossAt(p) / cents(demo.portfolio.value)) * 100),
    why: p.symbol === 'NOVA' ? { fundamentals: NOVA.fundamentals.short, sentiment: NOVA.sentiment.short, technicals: NOVA.technicals.short } : { fundamentals: null, sentiment: null, technicals: null },
    against: null, sold_by_you_at: null, run_id: 'demo', origin: null,
    checks: p.risk.checks.map((c): Check => ({ ...(c as Check), ...(!c.ok && { title: p.block_title!, text: p.block_text! }) })), reasons: [],
  };
}

/** Screen 15. ORBT was blocked a week before, so it is not in the latest run's list. */
export const demoProposals = (mode: Mode): Proposals => ({
  ...envelope(mode), credit: null, switch_on: false, waiting: demo.proposals.filter(p => p.status === 'awaiting_approval').map(p => proposal(p.id)!), blocked: [],
});

/** Screens 16 and 17. The mockup's Review order comes after Approve, so NOVA is approved here. */
export function demoProposal(mode: Mode, id: string): ProposalDetail | null {
  const p = proposal(id);
  if (!p) return null;
  const waiting = p.status === 'awaiting_approval';
  const before = cents(demo.portfolio.cash);
  return {
    ...envelope(mode), credit: null, proposal: { ...p, status: waiting ? 'approved' : p.status },
    position_limit_bps: 1000, market: p.unit === 'units' ? 'always' : 'closed', cash_before_cents: before, cash_after_cents: before - p.max_cost_cents!, unsent: false, sale: null,
  };
}
const risk = (checks: readonly Check[]): NonNullable<ConfirmResult['risk']> => ({ passed: checks.filter(c => c.ok).length, of: 5, checks: [...checks] });
export const demoApprove = (mode: Mode, id: string): ApproveResult | null => {
  const d = demoProposal(mode, id);
  if (!d) return null;
  const { proposal: p, cash_before_cents, cash_after_cents } = d;
  const approved = p.status === 'approved';
  return {
    ...envelope(mode), proposal_id: id, approved, risk: risk(p.checks), reasons: [],
    order: approved ? {
      qty: p.qty, limit_price: p.limit_price, stop_price: p.stop_loss, max_cost_cents: p.max_cost_cents,
      symbol: p.symbol, side: p.side, order_type: p.order_type, time_in_force: p.time_in_force, cash_before_cents, cash_after_cents, market: { open: false, next_open: at(29, '14:30') },
    } : null,
  };
};
export const demoConfirm = (mode: Mode, id: string): ConfirmResult | null => {
  const p = proposal(id);
  if (!p) return null;
  const blocked = p.status === 'blocked';
  return { ...envelope(mode), proposal_id: id, outcome: blocked ? 'blocked' : 'sent', message: blocked ? 'A risk check failed. Nothing was sent.' : 'This is the sample order. Nothing was sent.', order_id: blocked ? null : demo.order_status.id, risk: risk(p.checks), reasons: [] };
};
export const demoSkip = (mode: Mode, id: string): SkipResult | null => (proposal(id) ? { ...envelope(mode), proposal_id: id, skipped: true } : null);

const held = new Set(demo.portfolio.holdings.map(h => h.symbol));
/** The mockup shows days, not times. NOVA's order is the one on Order status, approved at 21:46. */
const ORDERS: readonly Order[] = demo.orders.flatMap(day => day.items.map(o => {
  const [, qty, unit, type] = /^([\d.]+) (shares|units) · (Limit|Market)$/.exec(o.sub)!;
  const queued = o.status === 'Queued';
  return {
    id: queued ? demo.order_status.id : `demo-${o.symbol.toLowerCase()}`, ...named(o.symbol), side: o.title.startsWith('Buy') ? 'buy' as const : 'sell' as const,
    order_type: type!.toLowerCase() as 'limit', unit: unit as 'shares', qty: qty!, filled_qty: o.status === 'Filled' ? qty! : '0', status: o.status.toLowerCase() as 'queued',
    amount_cents: o.amount === null ? null : cents(o.amount), created_at: at(Number.parseInt(day.date, 10), queued ? '21:46' : '15:00'), held: held.has(o.symbol), outside: false, origin: null,
  };
}));

/** Screen 19. */
export const demoOrders = (mode: Mode): Orders => ({ ...envelope(mode), switch_on: false, questions: [], orders: [...ORDERS] });

/** Screen 30: the orders of the mockup that filled, each in one part. */
export const demoTrades = (mode: Mode, filter: TradeFilter = 'all', name: string | null = null): Trades => ({
  ...envelope(mode), next: null, items: ORDERS.filter(o => o.status === 'filled' && (filter === 'all' || filter === `${o.side}s`) && (name === null || o.symbol === name)).map((o, k) => ({
    id: `f:${k + 1}`, kind: 'fill', at: o.created_at, day_only: false, name: named(o.symbol), side: o.side, qty: o.filled_qty, unit: o.unit, price: (o.amount_cents! / 100 / Number(o.filled_qty)).toFixed(2), amount_cents: o.amount_cents, returned: false, order_id: o.id, part: null,
  })),
});

/** Screen 18. The mockup draws NOVA's queued order; the others show how a finished one looks. */
export function demoOrder(mode: Mode, id: string): OrderStatus | null {
  const order = ORDERS.find(o => o.id === id);
  if (!order) return null;
  const step = (name: OrderStatus['timeline'][number]['step'], when: string | null, state: 'done' | 'waiting' | 'todo' = 'done', opens: string | null = null): OrderStatus['timeline'][number] => ({ step: name, state, at: when, opens_at: opens });
  const start = [step('checks_passed', order.status === 'queued' ? demo.meta.as_of : order.created_at), step('approved', order.created_at)];
  const filled = order.status === 'filled', queued = order.status === 'queued';
  const holding = demo.portfolio.holdings.find(h => h.symbol === order.symbol);
  return {
    ...envelope(mode), order,
    limit_price: queued ? demo.order_status.limit_price.toFixed(2) : order.order_type === 'limit' && holding ? holding.avg_cost.toFixed(2) : null,
    stop_price: null, average_price: filled && order.amount_cents !== null ? (order.amount_cents / 100 / Number(order.qty)).toFixed(2) : null, gain_cents: null, gain_bps: null, cash_reserved_cents: queued ? cents(demo.order_status.cash_reserved) : 0, stop_resting: filled && holding ? holding.stop_loss.toFixed(2) : null, can_cancel: queued, unsent_proposal: null, reason: null,
    timeline: queued ? [...start, step('waiting_open', null, 'waiting', at(29, '14:30')), step('awaiting_fill', null, 'todo')] : [...start, step(filled ? 'filled' : 'cancelled', order.created_at)],
  };
}
export function demoCancel(mode: Mode, id: string): CancelResult | null {
  const o = demoOrder(mode, id);
  if (!o) return null;
  const { order, can_cancel: open } = o;
  return { ...envelope(mode), order_id: order.id, outcome: open ? 'cancelled' : 'too_late', filled_qty: order.filled_qty, message: open ? 'Cancelled in the sample. The order above is drawn as it was.' : 'Too late: this order has already ended.' };
}

/** Screen 38: each of the sample's holdings with its stop-loss at rest. */
export const demoProtection = (mode: Mode): Protection => ({
  ...envelope(mode), connected: true, holdings: demo.portfolio.holdings.map(h => ({
    name: named(h.symbol), qty: String(h.qty), unit: h.symbol === 'ORBT' ? 'units' as const : 'shares' as const, broker: { state: 'whole' as const, covers: String(h.qty), stop: h.stop_loss.toFixed(2) }, sent: false,
    watch: { state: h.symbol === 'ORBT' ? 'on' as const : 'closed' as const, stop: h.stop_loss.toFixed(2), priced_at: demo.meta.as_of },
  })),
});

/** Screen 39: the sample's records and its account agree. */
export const demoReconciliation = (mode: Mode): Reconciliation => ({ ...envelope(mode), connected: true, state: 'match', compared_at: demo.meta.as_of, failed_at: null, differences: [], orders: [], rounds: 0, questions: [], switch_on: false });

/** Screen 40: the sample's one incident, a stop-loss that was away for a while. */
export const demoIncident = (mode: Mode): Incident => ({
  ...envelope(mode), id: 'demo', kind: 'no_stop', cause: null, name: named('MERI'), seen_at: '2026-12-21T15:04:00Z', state: 'over', over_at: '2026-12-21T15:07:00Z', more: false,
  steps: ([['15:04', 'told', false], ['15:05', 'stop_taken', true], ['15:07', 'stop_confirmed', true]] as const).map(([at, what, isOrder]) => ({ at: `2026-12-21T${at}:00Z`, what, name: named('MERI'), order: isOrder ? 'demo' : null })),
});

/** Screen 37, from the sample's holdings, its queued order and its limits. */
export function demoRisk(mode: Mode): Risk {
  const { holdings, cash, value } = demo.portfolio, top = holdings.reduce((a, b) => (b.value > a.value ? b : a));
  return {
    ...envelope(mode), read_at: demo.meta.as_of, buying: { state: 'open', reasons: [] }, switch_on: false, incidents: [],
    position: { limit_bps: 1000, largest: { name: named(top.symbol), weight_bps: Math.round((top.value * 10_000) / value) } },
    daily_loss: { limit_bps: 200, used: '0.0%', stopped: false }, new_trades: { limit: 3, used: 1 }, stop_loss_bps: 800, cash: { cents: cents(cash), reserved_cents: cents(demo.order_status.cash_reserved) },
  };
}

/** Screen 65, with the limits of the sample's Agents. */
export const demoLimits = (mode: Mode): Limits => ({
  ...envelope(mode), no_raise: null, limits: ([['max_position', 1_000], ['daily_loss', 200], ['ai_budget', 2_000_000]] as const).map(([name, value]) => ({ name, in_force: value, kept: value, waits: null })),
});

/** Screen 13. The mockup was drawn with X switched on, at $2 a day. */
export const demoAgents = (mode: Mode): Agents => ({
  ...envelope(mode), run_time: demo.meta.run_time_uk, x_on: true, news_on: true, filings_only: false,
  broker: { state: 'ok', set_up: true, connected: demo.broker.connected, reason: null, answered_at: null }, live_locked: demo.broker.live_locked,
  limits: { max_position_bps: 1000, daily_loss_bps: 200, daily_budget_cents: 200 },
  device: { installed: demo.device.installed, proposal_alerts: demo.device.proposal_alerts }, switch: { on: false, event: null, cause: null, at: null }, buys_stopped: null, not_normal: [],
  chart_symbol: demo.watchlist.items[0]?.symbol ?? null, blocked_id: demo.proposals.find(p => p.status === 'blocked')?.id ?? null,
});
export const demoSwitch = (mode: Mode, on: boolean): Switched => ({ ...envelope(mode), done: true, switch: on ? { on, event: 'stop_demo', cause: 'owner', at: demo.meta.as_of } : { on, event: null, cause: null, at: null } });
/** Two invented devices. A real passkey is never made for the sample: nothing would keep it. */
export const demoPasskeys = (mode: Mode): Passkeys => ({
  ...envelope(mode), ever: true, notices: [], code: true, reset: null, standing: 'ok',
  passkeys: [{ id: 'sample-phone', name: 'Phone', created_at: at(10, '18:20') }, { id: 'sample-computer', name: 'Computer', created_at: at(10, '18:26') }],
});
export const demoPush = (mode: Mode, on: boolean): PushState => ({ ...envelope(mode), proposal_alerts: on });
