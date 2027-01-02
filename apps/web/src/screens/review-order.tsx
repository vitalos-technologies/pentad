import { useCallback, useEffect, useState } from 'react';
import type { ApproveResult, Check, ConfirmBody, ConfirmResult, ProposalDetail as Data, Proposal } from '@pentad/shared/schemas';
import { money, price, signedMoney, signedPct, ukClock } from '@pentad/core/format';
import { refresh } from '../api.ts';
import { settled, useChange } from '../change.ts';
import { letGo, useConfirm } from '../passkey.ts';
import { Action } from '../components/action.tsx';
import { Icon } from '../components/icon.tsx';
import { Checks, Chevron, Credit, Heading, KeyValues, Logo, passed } from '../components/parts.tsx';
import { Screen, Skeleton } from '../components/screen.tsx';
import { More, Short } from '../components/short.tsx';
import { useAmount } from '../hidden.ts';
import { go, Link } from '../router.tsx';
import { useSkipping } from '../skip.ts';
import { account, expired, atStop, nameLink, SIDES, tenthPct, TYPES, what } from '../words.ts';
import { apiPath, assetPath, orderPath } from '../routes.ts';

const MARKET = { open: 'Market open', closed: 'Market closed', always: 'Always open' } as const;
/** A day order lives for one session: this one, or the next when New York is closed. */
const FORCE = { day: ['Good for', 'One US session'], gtc: ['Good until', 'Cancelled'] } as const;

/** Why there is nothing to confirm, for every state but `approved`. */
const NOT_NOW: Record<Exclude<Proposal['status'], 'approved' | 'expired'>, string> = {
  awaiting_approval: 'An approval lasts 10 minutes.', blocked: 'Blocked by the risk gate. Nothing was sent.', skipped: 'Skipped by you',
  confirmed: 'This order was already sent. It is in Order history.', failed_recheck: 'Nothing was sent.', closed: 'This proposal is closed.',
};

/** What ended an order by hand before the passkey. Without a reason that is known here, it was the ten minutes. */
const OWN_ENDED: Partial<Record<NonNullable<Proposal['expired_because']>, string>> = { newer_run: 'The evening run began.', stopped: 'Trading was stopped.', daily_loss: 'The daily loss limit was reached.' };

/** Where it goes on from here: an order by hand never stands among the agents' proposals (ADR-036), and one that was sent is not begun again. */
const Leave = ({ own, sent = false }: { own: string | null; sent?: boolean }) => (own === null ? <Link className="btn outline block left" to="/proposals">Open Proposals<Chevron /></Link> : sent ? <Link className="btn outline block left" to="/orders">Open Order history<Chevron /></Link> : <Link className="btn outline block left" to={assetPath(own, '/order')}>Start again<Chevron /></Link>);

/** What stopped it. `message` is the Worker's own words: only it knows whether anything was sent. */
const Failed = ({ checks, message, reasons, orderId, own }: { checks: readonly Check[]; message: string; reasons: readonly string[]; orderId: string | null; own: string | null }) => (
  <div role="alert">
    {checks.filter(c => !c.ok).map(c => <Short key={c.key} look="c-coral" line={c.title ?? c.label} more={c.text && <p>{c.text}</p>} />)}
    {reasons.map(r => <p key={r} className="plain c-coral">{r}</p>)}
    <p className="strongline">{message}</p>
    {checks.length > 0 && <Checks checks={checks} />}
    {orderId && <Link className="btn outline block left" to={orderPath(orderId)}>Open Order status<Chevron /></Link>}
    <Leave own={own} />
  </div>
);

const Ready = ({ data, offline }: { data: Data; offline: boolean }) => {
  const { proposal: p, mode, market } = data;
  const [refused, setRefused] = useState<Pick<ConfirmResult, 'message' | 'risk' | 'reasons' | 'order_id'> | null>(null);
  /** An answer that names no order and says of none that it was blocked. "Nothing was sent" would be a guess. */
  const [unclear, setUnclear] = useState<{ message?: string } | null>(null);
  /** The broker never got its order. Then the same order may be sent again, with a new touch, though the proposal stays `confirmed`. */
  const [unsent, setUnsent] = useState<string | null>(null);
  const { confirm, busy, touching, problem, code, clear } = useConfirm(p.id, data.sample, useCallback((r: ConfirmResult) => {
    if (r.outcome === 'not_sent') { setUnsent(r.message); refresh(); } else if (r.outcome === 'blocked') setRefused(r); else if (r.order_id) go(orderPath(r.order_id)); else setUnclear(r);
  }, []));
  const again = useChange(useCallback((a: ApproveResult) => {
    if (a.approved) { clear(); refresh(); } else setRefused({ message: 'Not approved. Nothing was sent.', risk: a.risk, reasons: a.reasons, order_id: null });
  }, [clear]));
  // The proposal is not what this screen drew: draw it as it is now, under the Worker's reason, and ask again.
  useEffect(() => { if (code === 'screen_differs') refresh(); }, [code]);
  const ready = p.status === 'approved' || (p.status === 'confirmed' && (data.unsent || unsent !== null));
  // A read that shows the proposal has moved on settles what an unanswered tap did. While it can still be confirmed, a Confirm may be on its way.
  useEffect(() => { if (!ready) { settled(apiPath('proposals', p.id)); letGo(apiPath('proposals', p.id)); } }, [data, p.id, ready]);
  const own = p.origin === 'owner' ? p.symbol : null;
  // One by hand has its ten minutes once: after them its prices are old, and it begins again at the form.
  const late = code === 'approval_lapsed' || p.status === 'awaiting_approval', lapsed = late && own === null, over = own !== null && (late || p.status === 'expired');
  // `closed` is what became of an order that was sent, filled or not.
  const sent = p.status === 'confirmed' || p.status === 'closed';
  const leave = useChange(useCallback(() => { if (own !== null) go(assetPath(own)); }, [own]));
  const amount = useAmount(); // the Owner's cash; what the order costs always shows
  const skipping = useSkipping(p.id);
  const buy = p.side === 'buy';
  const checks = refused ? (refused.risk?.checks ?? []) : p.checks;
  const failed = refused !== null || (p.status !== 'confirmed' && (p.status === 'failed_recheck' || checks.some(c => !c.ok)));
  const shown: ConfirmBody = { qty: p.qty, limit_price: p.limit_price, stop_price: p.stop_loss, max_cost_cents: p.max_cost_cents };
  const value = buy ? p.max_cost_cents : data.sale?.value_cents ?? p.notional_cents, gain = data.sale?.gain_cents ?? null, gainPct = data.sale?.gain_bps ?? null;
  return (
    <>
      {own !== null && <p className="ownline">Your own order</p>}
      <div className="card ordercard">
        <Link className="prop-top" to={nameLink(p)}><Logo symbol={p.symbol} mark={p.logo} size={34} /><div className="row-main"><div className="prop-title sm">{what(p)}</div><div className="sub">{p.name}</div></div>{(ready || market !== null) && <span className="muted closed"><Icon name="clock" size={16} />{market === null ? 'Market hours not known' : MARKET[market]}</span>}</Link>
        <div className="cost">{(ready || value !== null) && <><span className="lbl">{buy ? 'Maximum cost' : 'Estimated value'}</span><b className="big-number">{value === null ? '—' : money(BigInt(value))}</b></>}<span className="sub">{`${p.qty} ${p.unit} ${p.limit_price === null ? 'at the market price' : `× ${price(p.limit_price)}`}`}</span></div>
        {buy && <div className="split inset"><div><span className="lbl">Available cash</span><b>{data.cash_before_cents === null ? '—' : amount(data.cash_before_cents)}</b></div><i className="vr" /><div><span className="lbl">After order</span><b>{data.cash_after_cents === null ? '—' : amount(data.cash_after_cents)}</b></div></div>}
      </div>
      <Heading beside={atStop(p) && <More about="the stop-loss"><p>{`If the stop-loss sells, you lose about ${money(BigInt(p.loss_at_stop_cents!), true)}${p.loss_at_stop_bps === null ? '' : `, ${tenthPct(p.loss_at_stop_bps)} of the portfolio`}. It can be more when the price jumps over it, as it can overnight.`}</p></More>}>Order details</Heading>
      <KeyValues rows={[
        ['Order type', `${TYPES[p.order_type]} ${SIDES[p.side].toLowerCase()}`], ...(p.limit_price === null ? [] : [['Limit price', price(p.limit_price)] as const]),
        ...(p.stop_loss === null ? [] : [['Stop-loss', price(p.stop_loss), undefined, atStop(p)] as const]), FORCE[p.time_in_force], ['Account', account(mode)],
      ]} />
      {gain !== null && <p className={`plain ${gain < 0 ? 'c-coral' : 'c-mint'}`}>{`${gain < 0 ? 'Loss' : 'Gain'}: about ${amount(gain, signedMoney)}${gainPct === null ? '' : ` (${signedPct(BigInt(gainPct), 2)})`}`}</p>}
      {data.sale?.stop_cancelled && ready && <p className="plain">Its stop-loss ends with the sale.</p>}
      {unclear ? <>{unclear.message && <p className="plain">{unclear.message}</p>}<p className="strongline" role="alert">Check Order history: it may have been sent.</p><Link className="btn outline block left" to="/orders">Open Order history<Chevron /></Link></> : skipping ? <p className="strongline">{`Skipping ${p.symbol}`}</p> : failed ? <Failed checks={checks} message={refused?.message ?? 'Nothing was sent.'} reasons={refused?.reasons ?? p.reasons} orderId={refused?.order_id ?? null} own={own} /> : lapsed ? (
        <>
          <p className="strongline">{NOT_NOW.awaiting_approval}</p>
          <Action look="primary" busy={again.busy} offline={offline} problem={again.problem} onClick={() => void again.change(apiPath('proposals', p.id, '/approve'))}>Approve again</Action>
        </>
      ) : over ? <><p className="strongline">{`${(p.expired_because && OWN_ENDED[p.expired_because]) ?? 'Not confirmed in time.'} Nothing was sent.`}</p><Leave own={own} /></> : !ready && p.status !== 'approved' ? <><p className="strongline">{p.status === 'expired' ? expired(p) : own !== null && sent ? 'This order was already sent.' : NOT_NOW[p.status]}</p><Leave own={own} sent={sent} /></> : (
        <>
          <Link className="note passline" to="/agents"><Icon name="shield-check" size={22} /><b>{passed(checks).replace('passed', 'risk checks passed')}</b></Link>
          <p className="note small"><Icon name="clock" size={16} /><span>{market === 'closed' ? 'Queues for the next US session. A fill is not guaranteed.' : 'A fill is not guaranteed.'}</span></p>
          <Action look="primary" busy={busy} offline={offline} problem={problem ?? unsent ?? (data.unsent ? 'Alpaca did not get this order.' : null)} onClick={() => void confirm(shown)}>{mode === 'paper' ? 'Confirm paper order' : 'Confirm order'}</Action>
          {touching && <p className="foot" role="status">Use your passkey. Nothing is sent yet.</p>}
          {code === 'no_passkey' && <Link className="btn outline block left" to="/agents">Set up a passkey<Chevron /></Link>}
          <p className="foot">{`${p.lapses_at ? `Confirm by ${ukClock(p.lapses_at)} UK \u00b7 ` : ''}${mode === 'paper' ? 'No real money moves.' : 'This uses real money.'}`}</p>
          {own !== null && p.status === 'approved' && <Action look="outline" busy={leave.busy} off={busy} offline={offline} problem={leave.problem} onClick={() => void leave.change(apiPath('proposals', p.id, '/skip'))}>Don’t send</Action>}
        </>
      )}
      <Credit of={data.credit} />
    </>
  );
};

export const ReviewOrder = ({ id }: { id: string }) => (
  <Screen<Data> id="17-review-order" until={d => d.proposal.lapses_at ?? null} about={d => ({ ...d, as_of: null })} path={apiPath('proposals', id)} back={{ label: 'Proposals', to: '/proposals' }} backOf={d => (d.proposal.origin === 'owner' ? { label: d.proposal.symbol, to: assetPath(d.proposal.symbol) } : null)} title={{ text: 'Review order' }} missing="There is no such proposal." loading={<Skeleton blocks={[[187, 9], [23, 12], [141, 7], [48, 15], [44, 12]]} />}>
    {(data, offline) => <Ready data={data} offline={offline} />}
  </Screen>
);
