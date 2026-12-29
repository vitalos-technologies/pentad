import { useCallback, useEffect, useState } from 'react';
import type { Approved, Check, ConfirmChange, Confirmed, ProposalDetail as Data, Proposal } from '@pentad/shared/schemas';
import { money, price } from '@pentad/core/format';
import { refresh } from '../api.ts';
import { useChange } from '../change.ts';
import { Action } from '../components/action.tsx';
import { Icon } from '../components/icon.tsx';
import { Checks, Chevron, Heading, KeyValues, Logo, passed } from '../components/parts.tsx';
import { Screen, Skeleton } from '../components/screen.tsx';
import { go, Link } from '../router.tsx';
import { account, nameLink, SIDES, TYPES, what } from '../words.ts';

const MARKET = { open: 'Market open', closed: 'Market closed', always: 'Always open' } as const;
const FORCE = { day: 'Day', gtc: 'Until cancelled' } as const;

/** Why there is nothing to confirm, for every state but `approved`. */
const NOT_NOW: Record<Exclude<Proposal['status'], 'approved'>, string> = {
  awaiting_approval: 'An approval lasts 10 minutes.', blocked: 'Blocked by the risk gate. Nothing was sent.', skipped: 'Skipped by you', expired: 'Expired: a newer run replaced it',
  confirmed: 'This order was already sent. It is in Order history.', failed_recheck: 'Nothing was sent.', closed: 'This proposal is closed.',
};

/** What stopped it. `message` is the Worker's own words: only it knows whether anything was sent. */
const Failed = ({ checks, message, reasons }: { checks: readonly Check[]; message: string; reasons: readonly string[] }) => (
  <div role="alert">
    {checks.filter(c => !c.ok).map(c => <p key={c.key} className="plain c-coral"><b>{c.title ?? c.label}</b>{c.text && ` ${c.text}`}</p>)}
    {reasons.map(r => <p key={r} className="plain c-coral">{r}</p>)}
    <p className="strongline">{message}</p>
    <Checks checks={checks} />
    <Link className="btn outline block left" to="/proposals">Open Proposals<Chevron /></Link>
  </div>
);

const Ready = ({ data, offline }: { data: Data; offline: boolean }) => {
  const { proposal: p, mode, market } = data;
  const [refused, setRefused] = useState<Pick<Confirmed, 'message' | 'risk' | 'reasons'> | null>(null);
  const { change, busy, problem, code, clear } = useChange(useCallback((r: Confirmed) => { if (r.order_id) go(`/orders/${r.order_id}`); else setRefused(r); }, []));
  const again = useChange(useCallback((a: Approved) => {
    if (a.approved) { clear(); refresh(); } else setRefused({ message: 'Not approved. Nothing was sent.', risk: a.risk, reasons: a.reasons });
  }, [clear]));
  // The proposal is not what this screen drew: draw it as it is now, under the Worker's reason, and ask again.
  useEffect(() => { if (code === 'screen_differs') refresh(); }, [code]);
  const lapsed = code === 'approval_lapsed' || p.status === 'awaiting_approval';
  const buy = p.side === 'buy';
  const checks = refused?.risk ?? p.checks;
  const failed = refused !== null || checks.some(c => !c.ok);
  const shown: ConfirmChange = { qty: p.qty, limit_price: p.limit_price, stop_price: p.stop_loss, max_cost_cents: p.max_cost_cents };
  const value = buy ? p.max_cost_cents : p.notional_cents;
  return (
    <>
      <div className="card ordercard">
        <Link className="prop-top" to={nameLink(p)}><Logo symbol={p.symbol} mark={p.logo} size={34} /><div className="row-main"><div className="prop-title sm">{what(p)}</div><div className="sub">{p.name}</div></div><span className="muted closed"><Icon name="clock" size={16} />{MARKET[market]}</span></Link>
        <div className="cost"><span className="lbl">{buy ? 'Maximum cost' : 'Estimated value'}</span><b className="big-number">{value === null ? '—' : money(BigInt(value))}</b><span className="sub">{`${p.qty} ${p.unit} ${p.limit_price === null ? 'at the market price' : `× ${price(p.limit_price)}`}`}</span></div>
        <div className="split inset"><div><span className="lbl">Available cash</span><b>{money(BigInt(data.cash_before_cents))}</b></div><i className="vr" /><div><span className="lbl">After order</span><b>{data.cash_after_cents === null ? '—' : money(BigInt(data.cash_after_cents))}</b></div></div>
      </div>
      <Heading>Order details</Heading>
      <KeyValues rows={[
        ['Order type', `${TYPES[p.order_type]} ${SIDES[p.side].toLowerCase()}`], ['Limit price', p.limit_price === null ? 'None' : price(p.limit_price)],
        ['Stop-loss', p.stop_loss === null ? 'None' : price(p.stop_loss)], ['Time in force', FORCE[p.time_in_force]], ['Account', account(mode)],
      ]} />
      {failed ? <Failed checks={checks} message={refused?.message ?? 'Nothing was sent.'} reasons={refused?.reasons ?? []} /> : lapsed ? (
        <>
          <p className="strongline">{NOT_NOW.awaiting_approval}</p>
          <Action look="primary" busy={again.busy} offline={offline} problem={again.problem} onClick={() => void again.change(`/api/proposals/${p.id}/approve`)}>Review it again</Action>
        </>
      ) : p.status !== 'approved' ? <><p className="strongline">{NOT_NOW[p.status]}</p><Link className="btn outline block left" to="/proposals">Open Proposals<Chevron /></Link></> : (
        <>
          <Link className="note passline" to="/agents"><Icon name="shield-check" size={22} /><b>{passed(checks).replace('passed', 'risk checks passed')}</b></Link>
          <p className="note small"><Icon name="clock" size={16} /><span>{market === 'closed' ? 'Queues for the next US session. A fill is not guaranteed.' : 'A fill is not guaranteed.'}</span></p>
          <Action look="primary" busy={busy} offline={offline} problem={problem} onClick={() => void change(`/api/proposals/${p.id}/confirm`, { body: shown })}>{mode === 'paper' ? 'Confirm paper order' : 'Confirm order'}</Action>
          <p className="foot">{mode === 'paper' ? 'No real money moves.' : 'This uses real money.'}</p>
        </>
      )}
    </>
  );
};

export const ReviewOrder = ({ id }: { id: string }) => (
  <Screen<Data> id="17-review-order" path={`/api/proposals/${id}`} back={{ label: 'Proposals', to: '/proposals' }} title={{ text: 'Review order' }} missing="There is no such proposal." loading={<Skeleton blocks={[[187, 9], [23, 12], [141, 7], [48, 15], [44, 12]]} />}>
    {(data, offline) => <Ready data={data} offline={offline} />}
  </Screen>
);
