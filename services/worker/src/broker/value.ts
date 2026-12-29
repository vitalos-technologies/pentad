// What the account is worth, the snapshots of it, and the daily loss (SCR-001, RSK-025).
import { londonDate } from '@pentad/core/days';
import { formatDecimal } from '@pentad/core/decimal';
import { reviewRisk } from '@pentad/core/risk';
import type { Broker, BrokerAccount, BrokerPosition } from './broker.ts';
import { once, readGateStateAgain, type Desk } from './state.ts';
import { expireProposals, newId, writeIf, type Row } from './ledger.ts';
import { notify } from './notify.ts';

/** An error when any of it is not known. */
export async function readValue(broker: Broker): Promise<{ account: BrokerAccount; positions: BrokerPosition[]; valueCents: bigint }> {
  const [account, all] = await Promise.all([broker.account(), broker.positions()]);
  const positions = once(all, p => p.symbol);
  let valueCents = account.cashCents;
  for (const p of positions) {
    if (p.valueCents === null) throw new Error('a holding has no price');
    valueCents += p.valueCents;
  }
  return { account, positions, valueCents };
}

type Reason = 'start' | 'fill' | 'close';
export async function snapshotRow(desk: Desk, accountId: string, id: string, reason: Reason, takenAt: string, sessionDate: string | null): Promise<Row> {
  const { account, positions, valueCents } = await readValue(desk.broker);
  return {
    id, account_id: accountId, taken_at: takenAt, session_date: sessionDate, reason, value_cents: Number(valueCents), cash_cents: Number(account.cashCents), invested_cents: Number(valueCents - account.cashCents),
    positions_json: JSON.stringify(positions.map(p => ({ symbol: p.symbol, qty: formatDecimal(p.qty), price: p.price === null ? null : formatDecimal(p.price), value_cents: Number(p.valueCents) }))), created_at: desk.now(),
  };
}
/** `id` is fixed by what the snapshot is of, so a step that runs again takes no second one. */
export async function takeSnapshot(desk: Desk, accountId: string, id: string, reason: Reason, takenAt: string, sessionDate: string | null): Promise<void> {
  await writeIf(desk.db, 'equity_snapshots', await snapshotRow(desk, accountId, id, reason, takenAt, sessionDate), 'NOT EXISTS (SELECT 1 FROM equity_snapshots WHERE id = ?)', id);
}

/**
 * RSK-025: measures the day's loss, and when the limit is reached writes the day down once and expires waiting buys. From
 * then on `watch` cancels every open buy. False when the loss could not be measured: the evening run then says so, and
 * buys that are stopped stay stopped.
 */
export async function lossCheck(desk: Desk, accountId: string): Promise<boolean> {
  const now = desk.now();
  const { portfolioValueCents: value, previousCloseValueCents: baseline, netFlowsCents: flows } = await readGateStateAgain(desk, accountId);
  if (value === null || baseline === null || flows === null) return false;
  // The gate's own check, asked on its own. The other checks have nothing to go on and are not read.
  const { ok, value: shown } = reviewRisk({
    side: 'buy', proposalId: '', heldQty: null, qty: null, limitPrice: null, referencePrice: null, stopPrice: null, priceSteps: null, brokerCanRestStop: null,
    approvedBuyIdsToday: null, killSwitchOn: null, buysStopped: false, portfolioValueCents: value, previousCloseValueCents: baseline, netFlowsCents: flows,
  }, desk.rules.limits).checks.find(c => c.key === 'daily_loss')!;
  if (ok) return true;
  if (shown === 'Unknown') return false;

  const day = londonDate(now);
  await writeIf(desk.db, 'loss_days', {
    id: newId(now), account_id: accountId, london_date: day, breached_at: now, baseline_cents: Number(baseline), net_flows_cents: Number(flows), value_cents: Number(value),
  }, 'NOT EXISTS (SELECT 1 FROM loss_days WHERE account_id = ? AND london_date = ?)', accountId, day);
  const expired = await expireProposals(desk.db, accountId, now, { side: 'buy', note: 'the daily loss limit was reached' });
  if (expired.length) await desk.db.batch(expired);
  // A split that the paper account does not carry out takes its part off the value, once. The limit holds all the same; the words say why (RSK-033).
  const split = await desk.db.prepare("SELECT symbol FROM notifications WHERE dedupe_key IN (SELECT ?1 || ':split-price:' || n.symbol || ':' || ?2 FROM notifications n WHERE n.account_id = ?1 AND n.symbol IS NOT NULL) LIMIT 1").bind(accountId, day).first<string>('symbol');
  const body = split === null ? 'The daily loss limit was reached. You can still sell.' : `The daily loss limit was reached. ${split} split today and your paper account did not follow, which is probably why. You can still sell.`;
  await notify(desk.db, accountId, { kind: 'safety', category: 'trades', title: 'Buys stopped', body, symbol: null, link: '/agents', key: `loss-day:${day}` }, now);
  return true;
}
