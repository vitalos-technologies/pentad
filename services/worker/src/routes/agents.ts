import type { Context } from 'hono';
import trading from '../../../../config/trading.json';
import { percentToBps } from '@pentad/core/rules';
import { demoAgents } from '@pentad/shared/demo';
import type { Agents } from '@pentad/shared/schemas';
import { areBuysStopped } from '../broker/state.ts';
import type { Env } from '../env.ts';
import { accountOf, firstPin } from './rows.ts';

const { X_ENABLED, X_DAILY_BUDGET_USD, AI_DAILY_BUDGET_USD } = trading.budgets;
const CAUSES = ['owner', 'reconciliation', 'broker', 'overspend', 'no_stop'] as const;
interface Round { started_at: string; ended_at: string | null; good_at: string | null }
interface Switch { id: string; state: 'on' | 'off'; cause: string; at: string }

/** What the last round with the broker says (`broker_rounds`). Only a round that ended without going well is bad news. */
function brokerState(env: Pick<Env, 'BROKER'>, round: Round | undefined): Agents['broker'] {
  if (env.BROKER !== 'alpaca') return { set_up: false, connected: false, reason: 'Not set up yet' };
  if (!round) return { set_up: true, connected: false, reason: 'Alpaca has not been asked yet' };
  const failed = round.good_at === null || (round.ended_at !== null && round.ended_at >= round.started_at && round.good_at < round.started_at);
  return failed ? { set_up: true, connected: false, reason: 'Alpaca did not answer' } : { set_up: true, connected: true, reason: null };
}

/** Screen 13. Three trips to the database. */
export async function agents(c: Context<{ Bindings: Env }>): Promise<Response> {
  const { DB: db, TRADING_MODE: mode, DATA_SOURCE } = c.env;
  if (DATA_SOURCE === 'demo') return c.json(demoAgents(mode));
  const account = await accountOf(db);
  const [last, pin, blocked, push, round, loss] = account === null ? [] : await db.batch([
    db.prepare('SELECT id, state, cause, created_at AS at FROM switch_events WHERE account_id = ? ORDER BY rowid DESC LIMIT 1').bind(account), firstPin(db, account),
    db.prepare("SELECT p.id FROM proposals p JOIN v_proposal_status s ON s.proposal_id = p.id WHERE p.account_id = ? AND p.mode = ? AND s.status = 'blocked' ORDER BY p.created_at DESC, p.rowid DESC LIMIT 1").bind(account, mode),
    db.prepare('SELECT 1 AS found FROM push_subscriptions WHERE account_id = ? AND proposal_alerts = 1 LIMIT 1').bind(account),
    db.prepare('SELECT started_at, ended_at, good_at FROM broker_rounds WHERE account_id = ?').bind(account),
    db.prepare('SELECT MAX(london_date) AS day FROM loss_days WHERE account_id = ?').bind(account),
  ]);
  const event = last?.results[0] as Switch | undefined, on = event?.state === 'on';
  const lossDay = (loss?.results[0] as { day: string | null } | undefined)?.day ?? null;
  return c.json({
    as_of: new Date().toISOString(), mode, sample: false, run_time: trading.run.RUN_TIME_LONDON, x_on: X_ENABLED,
    broker: brokerState(c.env, round?.results[0] as Round | undefined), live_locked: mode !== 'live',
    limits: { max_position_bps: Number(percentToBps(trading.risk.MAX_POSITION_PCT)), daily_loss_bps: Number(percentToBps(trading.risk.DAILY_LOSS_LIMIT_PCT)), daily_budget_cents: Math.round((X_ENABLED ? X_DAILY_BUDGET_USD : AI_DAILY_BUDGET_USD) * 100) },
    device: { installed: null, proposal_alerts: (push?.results.length ?? 0) > 0 },
    switch: on ? { on, event: event.id, cause: CAUSES.find(x => x === event.cause) ?? null, at: event.at } : { on, event: null, cause: null, at: null },
    buys_stopped: account !== null && lossDay !== null && await areBuysStopped(db, account) ? lossDay : null,
    chart_symbol: (pin?.results[0] as { symbol: string } | undefined)?.symbol ?? null, blocked_id: (blocked?.results[0] as { id: string } | undefined)?.id ?? null,
  } satisfies Agents);
}
