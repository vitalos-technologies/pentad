import type { Context } from 'hono';
import trading from '../../../../config/trading.json';
import { percentToBps } from '@pentad/core/rules';
import { mayGoToTheModel } from '../agents/sources.ts';
import { notNormal, readSignals } from '../ops/watchdog.ts';
import { demoAgents } from '@pentad/shared/demo';
import type { Agents } from '@pentad/shared/schemas';
import { ENDED } from '../broker/ledger.ts';
import { areBuysStopped } from '../broker/state.ts';
import type { Env } from '../env.ts';
import { HELD, accountOf, firstPin } from './rows.ts';

const { X_ENABLED, X_DAILY_BUDGET_USD, AI_DAILY_BUDGET_USD } = trading.budgets;
const CAUSES = ['owner', 'reconciliation', 'broker', 'overspend', 'no_stop', 'journal'] as const;
interface Round { started_at: string; ended_at: string | null; good_at: string | null; watched: number }
interface Switch { id: string; state: 'on' | 'off'; cause: string; at: string }

/** So long without a good round, while something needs watching, is too long (docs/45-broker-spec.md section 3). */
const LATE_MS = 10 * 60_000;
/**
 * What the last round with the broker says. With an order open or something held a round runs every minute, so an old good
 * one means that nobody is watching. With nothing to watch there are none, and the screen says how old the last answer is.
 */
function brokerState(env: Pick<Env, 'BROKER'>, round: Round | undefined, now: number): Agents['broker'] {
  if (env.BROKER !== 'alpaca') return { set_up: false, connected: false, reason: 'Not set up yet', answered_at: null };
  if (!round) return { set_up: true, connected: false, reason: 'Alpaca has not been asked yet', answered_at: null };
  const { started_at, ended_at, good_at, watched } = round;
  const failed = good_at === null || (ended_at !== null && ended_at >= started_at && good_at < started_at), late = !failed && watched === 1 && Date.parse(good_at) < now - LATE_MS;
  return { set_up: true, connected: !failed && !late, reason: failed ? 'Alpaca did not answer' : late ? 'Pentad is not watching your orders' : null, answered_at: good_at };
}

/** Screen 13. Three trips to the database. */
export async function agents(c: Context<{ Bindings: Env }>): Promise<Response> {
  const { DB: db, TRADING_MODE: mode, DATA_SOURCE } = c.env;
  if (DATA_SOURCE === 'demo') return c.json(demoAgents(mode));
  const now = Date.now(), account = await accountOf(db);
  const [last, pin, blocked, push, round, loss, signals] = account === null ? [] : await db.batch([
    db.prepare('SELECT id, state, cause, created_at AS at FROM switch_events WHERE account_id = ? ORDER BY rowid DESC LIMIT 1').bind(account), firstPin(db, account),
    db.prepare("SELECT p.id FROM proposals p JOIN v_proposal_status s ON s.proposal_id = p.id WHERE p.account_id = ? AND p.mode = ? AND s.status = 'blocked' ORDER BY p.created_at DESC, p.rowid DESC LIMIT 1").bind(account, mode),
    db.prepare('SELECT 1 AS found FROM push_subscriptions WHERE account_id = ? AND proposal_alerts = 1 LIMIT 1').bind(account),
    db.prepare(`SELECT started_at, ended_at, good_at, (EXISTS (SELECT 1 FROM orders o JOIN v_order_status s ON s.order_id = o.id WHERE o.account_id = ?1 AND o.created_at <= ?2 AND COALESCE(s.status, '') NOT IN (SELECT value FROM json_each(?3)))
      OR EXISTS (SELECT 1 FROM ${HELD}) AND (SELECT MAX(taken_at) FROM equity_snapshots WHERE account_id = ?1) <= ?2) AS watched FROM broker_rounds WHERE account_id = ?1`).bind(account, new Date(now - LATE_MS).toISOString(), JSON.stringify(ENDED)),
    db.prepare('SELECT MAX(london_date) AS day FROM loss_days WHERE account_id = ?').bind(account), readSignals(db),
  ]);
  const event = last?.results[0] as Switch | undefined, on = event?.state === 'on';
  const lossDay = (loss?.results[0] as { day: string | null } | undefined)?.day ?? null;
  return c.json({
    as_of: new Date(now).toISOString(), mode, sample: false, run_time: trading.run.RUN_TIME_LONDON, x_on: X_ENABLED, filings_only: !mayGoToTheModel(DATA_SOURCE).has('finnhub'),
    broker: brokerState(c.env, round?.results[0] as Round | undefined, now), live_locked: mode !== 'live',
    limits: { max_position_bps: Number(percentToBps(trading.risk.MAX_POSITION_PCT)), daily_loss_bps: Number(percentToBps(trading.risk.DAILY_LOSS_LIMIT_PCT)), daily_budget_cents: Math.round((X_ENABLED ? X_DAILY_BUDGET_USD : AI_DAILY_BUDGET_USD) * 100) },
    device: { installed: null, proposal_alerts: (push?.results.length ?? 0) > 0 },
    switch: on ? { on, event: event.id, cause: CAUSES.find(x => x === event.cause) ?? null, at: event.at } : { on, event: null, cause: null, at: null },
    not_normal: notNormal((signals?.results ?? []) as Parameters<typeof notNormal>[0], now),
    buys_stopped: account !== null && lossDay !== null && await areBuysStopped(db, account) ? lossDay : null,
    chart_symbol: (pin?.results[0] as { symbol: string } | undefined)?.symbol ?? null, blocked_id: (blocked?.results[0] as { id: string } | undefined)?.id ?? null,
  } satisfies Agents);
}
