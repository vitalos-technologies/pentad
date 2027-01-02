// What the Owner decides about a proposal: approve, confirm, skip (docs/33-risk-gate.md, docs/47-api.md section 3).
// Nothing here changes an order's terms. They are the stored proposal's, in both checks and on the broker's form.
import { formatDecimal } from '@pentad/core/decimal';
import { utcMillis } from '@pentad/core/indicators';
import { termsHash } from '@pentad/core/passkey';
import { orderTerms } from '@pentad/core/sizing';
import { check, type Checked } from './check.ts';
import type { Desk } from './state.ts';
import {
  WAITING, journalJson, journalVersion, loadOrders, loadProposal, newId, writeDecision, type JournalOrder, type JournalOrderStatus, type Proposal, type ProposalStatus, type Row,
} from './ledger.ts';
import type { ProofRefusal, Prover } from './passkeys.ts';
import { SETTLE_MS, clearOrder, lookUp, sendOrder } from './send.ts';
import { sendSale } from './stops.ts';
import { isCancelWanted } from './watch.ts';

/** The figures on the Owner's screen when he tapped Confirm. */
export interface Shown { qty: bigint; limitPrice: bigint | null; stopPrice: bigint | null; maxCostCents: bigint | null }

export type Refusal = 'not_found' | 'not_waiting' | 'expired' | 'not_approved' | 'approval_lapsed' | 'own_lapsed' | 'already_sent' | 'screen_differs' | 'busy' | ProofRefusal;
export type Decided<T> = { refused: Refusal } | T;

export const TRIES = 3;

/** Runs `attempt` against one version of the journal, and again when the journal moved meanwhile. */
async function decide<T>(desk: Desk, proposalId: string, attempt: (p: Proposal, version: string) => Promise<Decided<T> | null>): Promise<Decided<T>> {
  for (let i = 0; i < TRIES; i++) {
    const version = await journalVersion(desk.db); // read first: whatever is read after it is at least this new
    const proposal = await loadProposal(desk.db, proposalId, desk.now(), desk.runTimeLondon);
    if (!proposal) return { refused: 'not_found' };
    const result = await attempt(proposal, version);
    if (result) return result;
  }
  return { refused: 'busy' };
}

const ownerAction = (p: Proposal, action: string, shown: unknown, now: string): [string, Row] =>
  ['owner_actions', { id: newId(now), account_id: p.accountId, action, subject_kind: 'proposal', subject_id: p.id, shown_json: journalJson(shown), created_at: now }];
export const proposalEvent = (p: Proposal, status: ProposalStatus, note: string | null, now: string): [string, Row] =>
  ['proposal_events', { id: newId(now), proposal_id: p.id, status, note, created_at: now }];
export const review = (desk: Desk, p: Proposal, stage: 'proposed' | 'approved' | 'confirmed', c: Checked, now: string): [string, Row] => ['risk_reviews', {
  id: newId(now), proposal_id: p.id, stage, passed: c.risk.passed, checks_json: JSON.stringify(c.risk.checks), limits_json: journalJson(desk.rules.limits),
  portfolio_json: journalJson({ ...c.inputs, prechecks_result: c.prechecks.checks, reasons: c.reasons }), created_at: now,
}];
const failures = (c: Checked): string => [...c.risk.checks.flatMap(x => (x.ok ? [] : [x.key])), ...c.prechecks.checks.flatMap(x => (x.ok ? [] : [x.key])), ...(c.ok || !c.risk.ok || !c.prechecks.ok ? [] : ['no_stop'])].join(', ');
const terms = (p: Proposal): Shown => ({ qty: p.qty, limitPrice: p.limitPrice, stopPrice: p.stopPrice, maxCostCents: p.maxCostCents });

/** A proposal that has had its time. An own order is started again; a run's is followed by the next run's. */
const over = (p: Proposal): { refused: Refusal } => ({ refused: p.origin === 'owner' ? 'own_lapsed' : 'expired' });

export const approve = (desk: Desk, proposalId: string): Promise<Decided<{ proposal: Proposal; checked: Checked }>> => decide(desk, proposalId, async (p, version) => {
  if (!WAITING.includes(p.status)) return { refused: p.status === 'confirmed' || p.status === 'closed' ? 'already_sent' : 'not_waiting' };
  if (p.old) return over(p);
  const checked = await check(desk, p);
  const now = desk.now(), status = checked.ok ? 'approved' : 'failed_recheck';
  const written = await writeDecision(desk.db, version, [
    ownerAction(p, 'approve', terms(p), now),
    review(desk, p, 'approved', checked, now),
    proposalEvent(p, status, checked.ok ? null : failures(checked), now), // also when it was approved already: the ten minutes start again
  ]);
  return written ? { proposal: { ...p, status }, checked } : null;
});

export const skip = (desk: Desk, proposalId: string): Promise<Decided<{ skipped: true }>> => decide(desk, proposalId, async (p, version) => {
  if (p.status === 'skipped') return { skipped: true };
  if (!WAITING.includes(p.status)) return { refused: p.status === 'confirmed' || p.status === 'closed' ? 'already_sent' : 'not_waiting' };
  const now = desk.now();
  return (await writeDecision(desk.db, version, [ownerAction(p, 'skip', terms(p), now), proposalEvent(p, 'skipped', null, now)])) ? { skipped: true } : null;
});

export interface Confirmed {
  /** `blocked`: a check failed and nothing went to the broker with this tap. Otherwise what is known of the order. */
  outcome: 'blocked' | JournalOrderStatus;
  orderId: string | null;
  checked: Checked | null;
}

const differs = (p: Proposal, shown: Shown): boolean => { const stored = terms(p); return (Object.keys(stored) as (keyof Shown)[]).some(k => stored[k] !== shown[k]); };
const text = (v: bigint | null): string | null => (v === null ? null : formatDecimal(v));
/** What a passkey signs for: this order and no other (ADR-018, section 1). */
const aboutOrder = async (p: Proposal): Promise<{ purpose: 'confirm'; subject: string; termsHash: string }> =>
  ({ purpose: 'confirm', subject: p.id, termsHash: await termsHash([p.side, p.symbol, formatDecimal(p.qty), text(p.limitPrice), text(p.stopPrice), p.maxCostCents === null ? null : String(p.maxCostCents)]) });
const notApproved = (p: Proposal): { refused: Refusal } => (p.origin === 'owner' && p.old && WAITING.includes(p.status) ? over(p) : { refused: p.approvalLapsed ? 'approval_lapsed' : p.status === 'awaiting_approval' || p.status === 'failed_recheck' ? 'not_approved' : 'not_waiting' });

/** Whether the Owner's passkey may be asked about this order now: it is approved, or the broker never got it and it may go again, and the figures are the stored ones. */
export const askable = (desk: Desk, proposalId: string, shown: Shown): Promise<Decided<{ accountId: string; about: Awaited<ReturnType<typeof aboutOrder>> }>> => decide(desk, proposalId, async p => {
  const [earlier] = await loadOrders(desk.db, "o.proposal_id = ? AND o.purpose IN ('entry', 'exit')", p.id);
  if (earlier && (earlier.status !== 'not_sent' || p.status !== 'confirmed' || (await isCancelWanted(desk.db, earlier.id)))) return { refused: 'already_sent' };
  if (!earlier && p.status !== 'approved') return notApproved(p);
  if (p.old) return over(p);
  return differs(p, shown) ? { refused: 'screen_differs' } : { accountId: p.accountId, about: await aboutOrder(p) };
});

/**
 * The only way to an entry or exit order (BRK-011, SEC-005): approved, the same figures as on the screen, the Owner's passkey for
 * exactly this order (ADR-018), and both checks again. A repeat that only finds an order needs no proof; whatever can send does.
 */
export async function confirm(desk: Desk, proposalId: string, shown: Shown, proof: Prover): Promise<Decided<Confirmed>> {
  // The loop only gets the order into the journal. Sending comes after it, so no retry of the loop can send.
  const result = await decide<Confirmed & { toSend?: { order: JournalOrder; checked: Checked } }>(desk, proposalId, async (p, version) => {
    const [earlier] = await loadOrders(desk.db, "o.proposal_id = ? AND o.purpose IN ('entry', 'exit')", p.id);
    if (earlier) {
      const status = await whereIs(desk, earlier);
      // One tap, one order: only an order the broker says it never got may go again, and only while the proposal stands.
      if (status !== 'not_sent' || p.status !== 'confirmed' || (await isCancelWanted(desk.db, earlier.id))) return { outcome: status, orderId: earlier.id, checked: null };
      version = await journalVersion(desk.db); // the look-up may have written its answer
    } else if (p.status !== 'approved') {
      return notApproved(p);
    }
    if (p.old) return over(p);
    if (differs(p, shown)) return { refused: 'screen_differs' };
    const proved = await proof(p.accountId, await aboutOrder(p), desk.now());
    if ('refused' in proved) return proved;

    const checked = await check(desk, p);
    const now = desk.now();
    if (now > proved.until) return { refused: 'proof_needed' };
    // The checks took it past its ten minutes, or an evening run has begun meanwhile.
    if (p.origin === 'owner' && (await loadProposal(desk.db, p.id, now, desk.runTimeLondon))?.old !== false) return over(p);
    const decision: [[string, Row], ...[string, Row][]] = [ownerAction(p, 'confirm', shown, now), review(desk, p, 'confirmed', checked, now), ['passkey_uses', proved.use(now)]]; // used up also when a check blocks
    if (!checked.ok) {
      // An order that was tried before keeps its proposal confirmed: it might still turn up at the broker.
      if (!earlier) decision.push(proposalEvent(p, 'failed_recheck', failures(checked), now));
      return (await writeDecision(desk.db, version, decision)) ? { outcome: 'blocked', orderId: earlier?.id ?? null, checked } : null;
    }

    const orderId = earlier?.id ?? newId(now);
    if (!earlier) decision.push(proposalEvent(p, 'confirmed', null, now), ['orders', orderRow(desk, p, orderId, now)]);
    // Every device hears of it, in the same write, and no setting turns that off (ADR-036, point 12).
    if (!earlier && p.origin === 'owner') decision.push(['notifications', ownOrderNotice(p, orderId, now)]);
    // A sale of shares is kept here until they trade, and its stop stays where it is until then. It waits for one session: `broker_time` is that session's close.
    const waits = p.side === 'sell' && p.assetClass === 'us_equity' && checked.clock?.isOpen !== true;
    decision.push(['order_events', { id: newId(now), order_id: orderId, status: waits ? 'waiting' : 'created', broker_time: waits ? checked.clock!.nextClose : null, created_at: now }]);
    if (!(await writeDecision(desk.db, version, decision))) return null;
    if (waits) return { outcome: 'waiting', orderId, checked };
    return { outcome: 'created', orderId, checked, toSend: { order: (await loadOrders(desk.db, 'o.id = ?', orderId))[0]!, checked } };
  });
  if ('refused' in result || !result.toSend) return result;

  const { order, checked } = result.toSend;
  const outcome = await (order.purpose === 'exit' ? sendSale(desk, order, checked, 'not_sent') : sendOrder(desk, clearOrder(order, checked)));
  return { outcome, orderId: result.orderId, checked: result.checked };
}

const ownOrderNotice = (p: Proposal, orderId: string, now: string): Row => ({
  id: newId(now), account_id: p.accountId, kind: 'device', category: 'trades', title: `Your own ${p.side === 'sell' ? 'sale' : 'buy'} of ${p.symbol}`, body: 'Confirmed with your passkey. Not you? Stop all trading.', symbol: p.symbol,
  link: `/orders/${orderId}`, dedupe_key: `${p.accountId}:own-order:${orderId}`, created_at: now,
});

/** What is known of an order, asking the broker when the journal does not know. */
async function whereIs(desk: Desk, order: JournalOrder): Promise<JournalOrderStatus> {
  if (order.status !== 'created' && order.status !== 'unknown' && order.status !== 'not_sent') return order.status;
  // Another tap may be sending it at this moment, so "no such order" says nothing yet.
  const settled = order.status === 'not_sent' || utcMillis(desk.now()) - utcMillis(order.statusAt) >= SETTLE_MS;
  return settled ? lookUp(desk, order.id, order.clientOrderId, true) : order.status;
}

function orderRow(desk: Desk, p: Proposal, id: string, now: string): Row {
  const { type, timeInForce } = orderTerms(p.side, p.assetClass!); // the universe check passed, so it is known
  const purpose = p.side === 'buy' ? 'entry' : 'exit';
  return {
    id, account_id: p.accountId, proposal_id: p.id, parent_order_id: null, client_order_id: `pentad-${p.id}-${purpose}`, broker: desk.brokerName, mode: desk.tradingMode,
    symbol: p.symbol, side: p.side, purpose, order_type: type, time_in_force: timeInForce, qty: formatDecimal(p.qty), limit_price: text(p.limitPrice),
    stop_price: text(p.stopPrice), max_cost_cents: p.maxCostCents === null ? null : Number(p.maxCostCents), created_at: now,
  };
}
