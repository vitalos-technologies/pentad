// Screen 37: what is used of each limit and what stops buying (APP-237). The figures are the risk gate's own: its reading of the account and
// its check of the day's loss. It changes nothing, and what could not be read is said to be unknown.
import type { Context } from 'hono';
import trading from '../../../../config/trading.json';
import { weightBps } from '@pentad/core/holding';
import { tradingRules } from '@pentad/core/rules';
import { reviewRisk } from '@pentad/core/risk';
import { demoRisk } from '@pentad/shared/demo';
import type { NoBuys, Risk } from '@pentad/shared/schemas';
import { MIN_ORDER_CENTS, areBuysStopped, buysApprovedToday, isSwitchOn, orNull, readGateState, type Desk, type GateState } from '../broker/state.ts';
import type { App, Env } from '../env.ts';
import { nameOf } from '../storage/members.ts';
import { named as shown, shownNames } from '../storage/names.ts';
import { openIncidents } from './incident.ts';
import { accountOf, named } from './rows.ts';

const { limits } = tradingRules(trading);

/** The part of the day's limit that is used, in the gate's own words, and whether the gate refuses a buy for it. A round writes the day of loss down later. Null: not known. */
function lossUsed(state: GateState): { used: string; isFull: boolean } | null {
  const { ok, value } = reviewRisk({
    side: 'buy', proposalId: '', heldQty: null, qty: null, limitPrice: null, referencePrice: null, stopPrice: null, priceSteps: null, brokerCanRestStop: null,
    approvedBuyIdsToday: null, killSwitchOn: null, buysStopped: false, portfolioValueCents: state.portfolioValueCents, previousCloseValueCents: state.previousCloseValueCents, netFlowsCents: state.netFlowsCents,
  }, limits).checks.find(c => c.key === 'daily_loss')!;
  return value.includes(' of ') ? { used: value.split(' of ')[0]!, isFull: !ok } : null;
}

/** Null when something is held whose value is not known: another one might be the largest. */
export function largestOf({ positions, portfolioValueCents: value }: Pick<GateState, 'positions' | 'portfolioValueCents'>): { symbol: string | null; weightBps: number } | null {
  if (!positions) return null;
  const held = positions.filter(p => p.qty > 0n);
  if (!held.length) return { symbol: null, weightBps: 0 };
  if (value === null || value <= 0n || held.some(p => p.valueCents === null)) return null;
  const top = held.reduce((a, b) => (b.valueCents! > a.valueCents! ? b : a));
  return { symbol: top.symbol, weightBps: Number(weightBps(top.valueCents!, value)) };
}

export const risk = (deskFor: (env: Env) => Desk | null) => async (c: Context<App>): Promise<Response> => {
  const { DB: db, TRADING_MODE: mode, DATA_SOURCE } = c.env;
  if (DATA_SOURCE === 'demo') return c.json(demoRisk(mode));
  const desk = deskFor(c.env), now = desk?.now() ?? new Date().toISOString(), account = await accountOf(db);
  const state = desk && account !== null ? await readGateState(desk, account) : null;
  // Three of them stand in our own records, and are known without a broker.
  const [on, stopped, today] = state ? [state.killSwitchOn, state.buysStopped, state.approvedBuyIdsToday]
    : account === null ? [false, false, []] : await Promise.all([orNull(isSwitchOn(db, account)), orNull(areBuysStopped(db, account)), orNull(buysApprovedToday(db, account, now))]);

  const loss = state && lossUsed(state), largest = state && largestOf(state), reasons: Risk['buying']['reasons'] = [];
  const add = (why: NoBuys, holds: boolean, names: readonly string[] = []): void => { if (holds) reasons.push({ why, names: [...names] }); };
  add('switch_on', on === true); add('loss_day', stopped === true || loss?.isFull === true); add('trades_used', today !== null && today.length >= limits.maxNewTradesPerDay); add('not_connected', !state);
  if (state) {
    add('account_blocked', state.canTrade === false); add('account_not_safe', state.isSafe === false); add('other_account', state.mode !== null && state.mode !== mode);
    add('no_cash', state.cashCents !== null && state.reservedCents !== null && state.cashCents - state.reservedCents < MIN_ORDER_CENTS.us_equity); add('no_stop', (state.withoutStop?.length ?? 0) > 0, state.withoutStop ?? []);
    add('unanswered', (state.unanswered ?? 0) > 0); add('stranger', (state.strangers?.length ?? 0) > 0, state.strangers ?? []);
  }
  add('unread', [on, stopped, today].includes(null) || (state !== null && (Object.values(state).includes(null) || loss === null)));

  const names = await shownNames(db), open = account === null ? [] : await openIncidents(db, account, mode);
  const name = largest?.symbol ? named(largest.symbol, await db.prepare(`SELECT ${nameOf('?1')} AS name`).bind(largest.symbol).first<string>('name')) : null;
  return c.json({
    as_of: now, mode, sample: false, read_at: state?.positions && state.cashCents !== null ? now : null, buying: { state: reasons.length ? 'stopped' : 'open', reasons }, switch_on: on,
    incidents: open.map(({ symbol, ...i }) => ({ ...i, name: symbol === null ? null : shown(names, symbol) })),
    position: { limit_bps: Number(limits.maxPositionBps), largest: largest && { name, weight_bps: largest.weightBps } },
    daily_loss: { limit_bps: Number(limits.dailyLossLimitBps), used: loss && loss.used, stopped }, new_trades: { limit: limits.maxNewTradesPerDay, used: today && today.length }, stop_loss_bps: Number(limits.stopLossBps),
    cash: state && state.cashCents !== null && state.reservedCents !== null ? { cents: Number(state.cashCents), reserved_cents: Number(state.reservedCents) } : null,
  } satisfies Risk);
};
