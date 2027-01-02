// Proposals and what became of them: screens 15, 16 and 17, from the journal. Only Review order asks the broker, once, for
// the cash and the market's hours; what it does not answer is null.
import { byCode } from '../agents/setups.ts';
import type { Context } from 'hono';
import { parseDecimal } from '@pentad/core/decimal';
import { costCents, orderTerms } from '@pentad/core/sizing';
import { demoProposal, demoProposals } from '@pentad/shared/demo';
import type { Check, Proposal, ProposalDetail, Proposals } from '@pentad/shared/schemas';
import { APPROVAL_MS, LOST, RUN_BEGAN, WAITING, loadOrders, type JournalOrder, type ProposalStatus } from '../broker/ledger.ts';
import { isSwitchOn, readGateState, type Desk, type GateState } from '../broker/state.ts';
import { isCancelWanted } from '../broker/watch.ts';
import type { App, Env } from '../env.ts';
import { fail } from '../respond.ts';
import { coinCredit } from '../storage/company.ts';
import { nameOf } from '../storage/members.ts';
import { LATEST, WAITS, accountOf, expiredBecause, named, nextRunAt, statusNow, stillOpen } from './rows.ts';
import { fillsOf, gainOf, lossAtStop } from './trade-figures.ts';
import { againstIt } from './verdicts.ts';

interface Row {
  id: string; symbol: string; name: string | null; side: 'buy' | 'sell'; weight: number | null; notional: number | null; qty: string; type: 'limit' | 'market';
  limit_price: string | null; stop_price: string | null; cost: number | null; initial: ProposalStatus; status: ProposalStatus; since: string; madeAt: string; note: string | null; origin: 'owner' | null; runBegan: number;
  checks: string; limits: string; reasons: string | null; portfolio: string | null; reference: string; f: string | null; s: string | null; t: string | null; run: string | null; /** Its three verdicts, as JSON. */ made: string | null;
}
/** One line of each check: the short reason, or what the check wrote when it had none. */
const why = (check: string, orElse: 'label' | 'text'): string => `(SELECT COALESCE(CASE WHEN v.check_name = 'technicals' OR ${byCode('(SELECT o.prompt_version FROM runs o WHERE o.id = v.run_id)')} THEN v.short_reason END, v.${orElse}) FROM verdicts v WHERE v.run_id = p.run_id AND v.symbol = p.symbol AND v.check_name = '${check}')`;
/** Strongest first. `where` is written here in code; the account is ?1 and the mode ?2. */
const select = (db: D1Database, where: string, ...values: string[]): D1PreparedStatement => db.prepare(`
  SELECT p.id, p.symbol, ${nameOf('p.symbol')} AS name, p.side, p.weight_bps AS weight, p.notional_cents AS notional, p.qty, p.order_type AS type, p.limit_price, p.stop_price, p.max_cost_cents AS cost,
    p.initial_status AS initial, s.status, s.since, p.created_at AS madeAt, s.note, p.origin, ${RUN_BEGAN} AS runBegan, r.checks_json AS checks, r.limits_json AS limits, r.portfolio_json ->> 'reasons' AS reasons,
    COALESCE(r.portfolio_json ->> '$.risk.portfolioValueCents', r.portfolio_json ->> '$.portfolioValueCents') AS portfolio, p.reference_price AS reference,
    ${why('fundamentals', 'label')} AS f, ${why('sentiment', 'label')} AS s, ${why('technicals', 'text')} AS t, CASE WHEN (SELECT e.status FROM v_run_status e WHERE e.run_id = p.run_id) IN ('complete', 'degraded') THEN p.run_id END AS run,
    (SELECT json_group_array(json_object('check', v.check_name, 'signal', v.signal, 'label', v.label, 'text', v.text, 'short', v.short_reason)) FROM verdicts v WHERE v.run_id = p.run_id AND v.symbol = p.symbol AND ${byCode('(SELECT o.prompt_version FROM runs o WHERE o.id = v.run_id)')}) AS made
  FROM proposals p JOIN v_proposal_status s ON s.proposal_id = p.id
    JOIN risk_reviews r ON r.rowid = (SELECT MAX(x.rowid) FROM risk_reviews x WHERE x.proposal_id = p.id)
    LEFT JOIN candidates k ON k.run_id = p.run_id AND k.symbol = p.symbol
  WHERE p.account_id = ?1 AND p.mode = ?2 AND ${where} ORDER BY k.score DESC, p.weight_bps DESC, p.symbol`).bind(...values);

const isCoin = (symbol: string): boolean => symbol.includes('/');
const limitsOf = (r: Row): { maxPositionBps: string; stopLossBps: string } => JSON.parse(r.limits) as { maxPositionBps: string; stopLossBps: string };
const shape = (r: Row, now: string): Proposal => {
  // An own order lasts ten minutes from when it was made, and no longer than until the evening run.
  const own = r.origin === 'owner', due = Date.parse(nextRunAt(Date.parse(r.madeAt))), ends = own ? Math.min(Date.parse(r.madeAt) + APPROVAL_MS, due) : due;
  const loss = lossAtStop(r.qty, r.side === 'buy' ? r.stop_price : null, r.cost, r.portfolio);
  return {
    id: r.id, ...named(r.symbol, r.name), name: r.name ?? r.symbol, side: r.side, status: statusNow(r, now), expired_because: expiredBecause(r, now), created_at: r.madeAt,
    ...(statusNow(r, now) === 'approved' && { lapses_at: new Date(Math.min(Date.parse(own ? r.madeAt : r.since) + APPROVAL_MS, ends)).toISOString() }),
    ...(WAITING.includes(statusNow(r, now)) && { ends_at: new Date(ends).toISOString() }),
    unit: isCoin(r.symbol) ? 'units' : 'shares', qty: r.qty, weight_bps: r.weight, notional_cents: r.notional, order_type: r.type, limit_price: r.limit_price,
    time_in_force: orderTerms(r.side, isCoin(r.symbol) ? 'crypto' : 'us_equity').timeInForce,
    stop_loss: r.stop_price, stop_below_bps: r.stop_price === null ? null : Number(limitsOf(r).stopLossBps), max_cost_cents: r.cost, loss_at_stop_cents: loss.cents, loss_at_stop_bps: loss.bps,
    why: { fundamentals: r.f, sentiment: r.s, technicals: r.t }, against: againstIt(r.side, JSON.parse(r.made ?? '[]') as unknown[]), sold_by_you_at: null, run_id: r.run, origin: r.origin, checks: JSON.parse(r.checks) as Check[],
    // Why the last check failed, or what to look at before approving a sale.
    reasons: r.reasons !== null && (own ? ['failed_recheck', 'blocked'] : ['failed_recheck', 'awaiting_approval']).includes(statusNow(r, now)) ? JSON.parse(r.reasons) as string[] : [],
  };
};

/** What a sale that can still go is worth, at the broker's price or else the proposal's, and its gain. */
async function saleOf(db: D1Database, account: string, mode: string, r: Row, state: GateState | null): Promise<NonNullable<ProposalDetail['sale']>> {
  const qty = parseDecimal(r.qty), held = state?.positions?.find(h => h.symbol === r.symbol && h.qty === qty);
  const [fills, stops] = await Promise.all([fillsOf(db, account, mode, r.symbol), loadOrders(db, "o.account_id = ? AND o.mode = ? AND o.symbol = ? AND o.purpose = 'stop'", account, mode, r.symbol)]);
  const value = held?.valueCents ?? costCents(qty, parseDecimal(r.reference)), gain = gainOf(r.symbol, fills, qty, qty, value);
  return { value_cents: Number(value), gain_cents: gain.cents, gain_bps: gain.bps, stop_cancelled: stops.some(s => (s.status === 'accepted' || s.status === 'partially_filled') && s.note !== LOST) };
}

/** An order the broker says it never got may go again, while its proposal stands and the Owner has not cancelled it (decide.ts holds the same). */
export const canSendAgain = async (db: D1Database, order: JournalOrder | undefined, proposal: ProposalStatus, old: boolean): Promise<boolean> =>
  order?.status === 'not_sent' && proposal === 'confirmed' && !old && !(await isCancelWanted(db, order.id));

type C = Context<App>;
type DeskFor = (env: Env) => Desk | null;

/** Screen 15. Three trips to the database, none to the broker. */
export const proposals = (deskFor: DeskFor) => async (c: C): Promise<Response> => {
  const { DB: db, TRADING_MODE: mode, DATA_SOURCE } = c.env;
  if (DATA_SOURCE === 'demo') return c.json(demoProposals(mode));
  const now = deskFor(c.env)?.now() ?? new Date().toISOString(), account = await accountOf(db);
  const [rows, stopped] = account === null ? [[], false] : await Promise.all([
    select(db, `p.origin IS NULL AND p.created_at >= MIN(?3, COALESCE((SELECT created_at FROM runs WHERE id = ${LATEST}), ?3)) AND (s.status IN ${WAITS} OR (p.initial_status = 'blocked' AND p.run_id = ${LATEST}))`, account, mode, stillOpen(now)).all<Row>().then(r => r.results),
    isSwitchOn(db, account),
  ]);
  const all = rows.map(r => shape(r, now)), waiting = all.filter(p => WAITING.includes(p.status)), blocked = all.filter(p => p.status === 'blocked');
  return c.json({ as_of: now, mode, sample: false, credit: await coinCredit(c.env, [...waiting, ...blocked].map(p => p.symbol), now), switch_on: stopped, waiting, blocked } satisfies Proposals);
};

/** Screens 16 and 17. The broker is asked only while there is something to confirm. */
export const proposal = (deskFor: DeskFor) => async (c: C): Promise<Response> => {
  const { DB: db, TRADING_MODE: mode, DATA_SOURCE } = c.env, id = c.req.param('id')!;
  const missing = (): Response => fail(c, 404, 'not_found', 'There is no such proposal.');
  if (DATA_SOURCE === 'demo') { const found = demoProposal(mode, id); return found ? c.json(found) : missing(); }
  const desk = deskFor(c.env), now = desk?.now() ?? new Date().toISOString(), account = await accountOf(db);
  const row = account === null ? null : await select(db, 'p.id = ?3', account, mode, id).first<Row>();
  if (!row) return missing();
  const p = shape(row, now);
  const old = statusNow({ ...row, status: 'awaiting_approval' }, now) === 'expired';
  const unsent = p.status === 'confirmed' && await canSendAgain(db, (await loadOrders(db, "o.proposal_id = ? AND o.purpose IN ('entry', 'exit')", id))[0], p.status, old);
  const state = desk && (unsent || WAITING.includes(p.status)) ? await readGateState(desk, account!, id) : null;
  const cash = !state || state.cashCents === null || state.reservedCents === null ? null : Number(state.cashCents - state.reservedCents);
  return c.json({
    as_of: now, mode, sample: false, credit: await coinCredit(c.env, [p.symbol], now), proposal: p, position_limit_bps: Number(limitsOf(row).maxPositionBps),
    market: isCoin(p.symbol) ? 'always' : state?.clock ? (state.clock.isOpen ? 'open' : 'closed') : null,
    cash_before_cents: cash, cash_after_cents: cash === null || p.max_cost_cents === null ? null : cash - p.max_cost_cents, unsent,
    sale: p.side === 'sell' && (unsent || WAITING.includes(p.status)) ? await saleOf(db, account!, mode, row, state) : null,
  } satisfies ProposalDetail);
};
