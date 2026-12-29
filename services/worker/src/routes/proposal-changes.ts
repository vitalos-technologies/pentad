// Approve, confirm and skip (docs/47-api.md section 3). The sign-in, the settings and the idempotency key were checked
// before these run.
import { Hono, type Context, type Next } from 'hono';
import { formatDecimal, parseDecimal } from '@pentad/core/decimal';
import { orderTerms } from '@pentad/core/sizing';
import { ConfirmBody, type ApproveResult, type ConfirmResult, type SkipResult } from '@pentad/shared/schemas/changes';
import { approve, confirm, skip, type Confirmed, type Refusal } from '../broker/decide.ts';
import type { Checked } from '../broker/check.ts';
import type { Desk } from '../broker/state.ts';
import type { App, Env } from '../env.ts';
import { fail } from '../respond.ts';

type Ctx = Context<App>;

const REFUSALS: Record<Refusal, [status: 404 | 409, message: string]> = {
  not_found: [404, 'There is no such proposal.'],
  not_waiting: [409, 'This proposal is no longer open. Nothing was sent.'],
  expired: [409, 'This proposal has expired. The next evening run takes its place.'],
  approval_lapsed: [409, 'Your approval is more than 10 minutes old. Review the order again. Nothing was sent.'],
  not_approved: [409, 'Approve this proposal first. Nothing was sent.'],
  already_sent: [409, 'This proposal already has its order. See Order history.'],
  screen_differs: [409, 'The figures on your screen are not the proposal\'s. Nothing was sent. Open the proposal again.'],
  busy: [409, 'Something else changed at the same moment, so this was not done. Try again.'],
};
const refuse = (c: Ctx, why: Refusal): Response => fail(c, REFUSALS[why][0], why, REFUSALS[why][1]);

const envelope = (c: Ctx, desk: Desk): { as_of: string; mode: 'paper' | 'live'; sample: boolean } => ({ as_of: desk.now(), mode: desk.tradingMode, sample: c.env.DATA_SOURCE === 'demo' });
const text = (v: bigint | null): string | null => (v === null ? null : formatDecimal(v));
const cents = (v: bigint | null): number | null => (v === null ? null : Number(v));
const checks = ({ risk, reasons }: Checked): Pick<ApproveResult, 'risk' | 'reasons'> => ({ risk: { passed: risk.passed, of: risk.of, checks: risk.checks }, reasons });

/**
 * The one place for a further proof that it is the Owner who confirms (a passkey, if he decides on one). Today the
 * signed-in session is the proof, and it was checked before this route ran.
 */
const ownerProof = (c: Ctx): Promise<boolean> => Promise.resolve(c.req.method === 'POST');

/** What the Owner is told. "Nothing was sent" is said only when that is known. */
function told({ outcome, orderId }: Confirmed): Pick<ConfirmResult, 'outcome' | 'message'> {
  switch (outcome) {
    case 'blocked': return { outcome, message: orderId === null ? 'A check failed. Nothing was sent.' : 'A check failed, so the order was not sent again.' };
    case 'rejected': return { outcome, message: 'The broker turned this order down.' };
    case 'not_sent': return { outcome, message: 'The broker did not get this order. If you send it again, it can still only become one order.' };
    case 'waiting': return { outcome, message: 'This sale goes to the broker when the name next trades, or not at all if that day ends first. Its stop-loss stays in place until then.' };
    case 'created': case 'unknown': return { outcome: 'checking', message: 'The broker has not answered yet, so this order may have been sent. Pentad is checking.' };
    default: return { outcome: 'sent', message: 'The broker has this order.' };
  }
}

/** SEC-010: how old the sign-in may be for a change that can lead to an order. */
const SIGN_IN_MS = 24 * 3_600_000;

/** `deskFor` gives the broker, prices and rules to work with. While it gives none, the request goes on to the next route. */
export function proposalChanges(deskFor: (env: Env) => Desk | null): Hono<App> {
  const routes = new Hono<App>();
  const withDesk = (handle: (c: Ctx, desk: Desk, id: string) => Promise<Response>) => async (c: Ctx, next: Next): Promise<Response | undefined> => {
    const desk = deskFor(c.env), issued = c.get('tokenIssuedAt') as Date | undefined;
    if (desk && !(issued && Date.now() - issued.getTime() <= SIGN_IN_MS)) return fail(c, 401, 'sign_in_again', 'Your sign-in is more than a day old. Sign in again. Nothing was sent.');
    if (desk) return handle(c, desk, c.req.param('id')!);
    await next();
  };

  routes.post('/:id/approve', withDesk(async (c, desk, id) => {
    const result = await approve(desk, id);
    if ('refused' in result) return refuse(c, result.refused);
    const { proposal: p, checked } = result;
    const { type, timeInForce } = orderTerms(p.side, p.assetClass ?? 'us_equity');
    const before = p.side === 'buy' ? checked.availableCashCents : null;
    return c.json({
      ...envelope(c, desk), ...checks(checked), proposal_id: p.id, approved: checked.ok,
      order: checked.ok ? {
        symbol: p.symbol, side: p.side, order_type: type, time_in_force: timeInForce, qty: formatDecimal(p.qty), limit_price: text(p.limitPrice), stop_price: text(p.stopPrice), max_cost_cents: cents(p.maxCostCents),
        cash_before_cents: cents(before), cash_after_cents: before === null || p.maxCostCents === null ? null : Number(before - p.maxCostCents),
        market: p.assetClass === 'us_equity' && checked.clock ? { open: checked.clock.isOpen, next_open: checked.clock.nextOpen } : null,
      } : null,
    } satisfies ApproveResult);
  }));

  routes.post('/:id/confirm', withDesk(async (c, desk, id) => {
    const body = ConfirmBody.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return fail(c, 400, 'bad_request', 'This confirmation came without the order\'s figures. Nothing was sent.');
    if (!(await ownerProof(c))) return fail(c, 401, 'proof_needed', 'Confirm that it is you. Nothing was sent.');
    const { qty, limit_price, stop_price, max_cost_cents } = body.data;
    const units = (v: string | null): bigint | null => (v === null ? null : parseDecimal(v));
    const result = await confirm(desk, id, { qty: parseDecimal(qty), limitPrice: units(limit_price), stopPrice: units(stop_price), maxCostCents: max_cost_cents === null ? null : BigInt(max_cost_cents) });
    if ('refused' in result) return refuse(c, result.refused);
    const { risk, reasons } = result.checked ? checks(result.checked) : { risk: null, reasons: [] };
    return c.json({ ...envelope(c, desk), ...told(result), proposal_id: id, order_id: result.orderId, risk, reasons } satisfies ConfirmResult);
  }));

  routes.post('/:id/skip', withDesk(async (c, desk, id) => {
    const result = await skip(desk, id);
    return 'refused' in result ? refuse(c, result.refused) : c.json({ ...envelope(c, desk), proposal_id: id, ...result } satisfies SkipResult);
  }));
  return routes;
}
