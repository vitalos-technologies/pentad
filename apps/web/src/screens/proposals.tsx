import { useCallback, useState, type ReactNode } from 'react';
import type { ApproveResult, Proposal, Proposals as Data } from '@pentad/shared/schemas';
import { money, plainPct, price, ukClock, ukDay, ukWhen } from '@pentad/core/format';
import { refresh, type Mode } from '../api.ts';
import { useChange } from '../change.ts';
import { Reason } from '../components/action.tsx';
import { AgentIcon, CallPill, Checks, ChecksHeading, Chevron, Credit, Heading, Logo, Whole } from '../components/parts.tsx';
import { useSafety } from '../components/safety.tsx';
import { Screen, Skeleton } from '../components/screen.tsx';
import { Short } from '../components/short.tsx';
import { go, Link } from '../router.tsx';
import { apiPath, assetPath, intelPath, proposalPath, reportPath } from '../routes.ts';
import { skip, useSkipping } from '../skip.ts';
import { AGAINST, account, againstLook, againstWords, atStop, ends, nameLink, nextEvening, what } from '../words.ts';

/**
 * From when a check can pass again, by what it says failed: only where the limit itself was reached. One whose figure is not known can pass a minute
 * later. The trades are counted anew from midnight in London, and a proposal waits until the next evening run at the longest: before that hour it ends
 * the same day, and midnight comes too late for it.
 */
const again = (title: string | undefined, asOf: string): string | null => {
  if (title === 'Daily loss limit reached') return "No buys until the next day's run ends.";
  if (title !== 'Daily trade limit reached') return null;
  return ukClock(asOf) < '21:15' ? 'It ends at 21:15 UK, before the limit resets.' : 'Can pass again from 00:00 UK.';
};
/** The Owner's walkthrough has where the first and the last lead (design/navigation.md). */
const WHY = ['fundamentals', 'sentiment', 'technicals'] as const;

type Check = (typeof WHY)[number];
/** A reason, and what it rests on. While the evening's report isn't there yet, it leads nowhere. */
const Row = ({ agent, to, children }: { agent: Check; to: string | null; children: ReactNode }) => {
  const line = <><AgentIcon agent={agent} size={22} />{children}</>;
  return to === null ? <div className="why-row">{line}</div> : <Link className="why-row" to={to}>{line}</Link>;
};

const Waiting = ({ p, mode, offline, asOf }: { p: Proposal; mode: Mode; offline: boolean; asOf: string }) => {
  const [reasons, setReasons] = useState<readonly string[]>([]);
  const { change, busy, problem } = useChange(useCallback((a: ApproveResult) => {
    if (a.approved) { go(proposalPath(a.proposal_id, 'review')); return; }
    setReasons([...a.risk.checks.filter(c => !c.ok).map(c => c.text ?? c.label), ...a.reasons]);
    refresh();
  }, []));
  const skipping = useSkipping(p.id), failed = p.checks.filter(c => !c.ok), refused = failed.length > 0 || p.status === 'failed_recheck' || reasons.length > 0;
  const report = (part: Check): string | null => (p.run_id === null ? null : reportPath(p.run_id, p.symbol, part));
  const skipIt = (): void => { skip(p.id, p.symbol); go('/'); };
  return (
    <article aria-label={what(p)}>
      <Link className="card propcard" to={nameLink(p)}>
        <div className="prop-top"><Logo symbol={p.symbol} mark={p.logo} size={38} /><div className="row-main"><div className="prop-title">{what(p)}</div><div className="sub">{p.name}</div></div><CallPill call={p.side} /></div>
        <div className="prop-grid">
          <div><span className="lbl">Position</span><b>{[p.weight_bps === null ? null : plainPct(BigInt(p.weight_bps)), p.notional_cents === null ? null : money(BigInt(p.notional_cents), true)].filter(Boolean).join(' \u00a0·\u00a0 ') || `${p.qty} ${p.unit}`}</b></div>
          <div><span className="lbl">Limit price</span><b>{p.limit_price === null ? 'Market' : price(p.limit_price)}</b></div>
          {p.stop_loss !== null && <div><span className="stopline"><span className="lbl">Stop-loss</span>{atStop(p) && <span className="atstop c-coral">{atStop(p)}</span>}</span><b>{`${price(p.stop_loss)}${p.stop_below_bps === null ? '' : ` \u00a0·\u00a0 \u2212${plainPct(BigInt(p.stop_below_bps))}`}`}</b></div>}
          <div><span className="lbl">Broker</span><b>{account(mode)}</b></div>
        </div>
      </Link>
      <Heading right={p.ends_at && <span className="muted until">{`Good until ${ends(p.ends_at, asOf)}`}</span>}>Why this trade</Heading>
      {p.sold_by_you_at && <p className="plain c-amber">{`You sold ${p.symbol} on ${ukDay(p.sold_by_you_at)}.`}</p>}
      <div className="why">
        {WHY.map(agent => {
          // A check that isn't for the trade says so in its own row, and leads to what it rests on.
          const other = p.against?.fact === null && p.against.check === agent ? p.against : null;
          return <Row key={agent} agent={agent} to={other ? report(agent) : agent === 'fundamentals' ? '/news' : agent === 'sentiment' ? intelPath(p.symbol) : assetPath(p.symbol, '/chart')}><span className={other ? againstLook(other) : ''}>{other && AGAINST(other)}<Whole>{p.why[agent] ?? 'No verdict'}</Whole></span></Row>;
        })}
        {p.against?.fact && <Row agent={p.against.check} to={report(p.against.check)}><span className="c-amber"><Whole>{againstWords(p.against)}</Whole></span></Row>}
      </div>
      <ChecksHeading checks={p.checks} icon note="Agents cannot override these checks." />
      <Checks checks={p.checks} />
      {failed.map(c => <Short key={c.key} look="c-coral" line={c.title ?? c.label} more={c.text && <p>{c.text}</p>} />)}
      {p.reasons.map(r => <p key={r} className="plain c-coral">{r}</p>)}
      {p.status === 'failed_recheck' && <p className="strongline">Not approved. Nothing was sent.</p>}
      {failed.map(c => [c.key, again(c.title, asOf)] as const).map(([key, when]) => when && <p key={key} className="plain">{when}</p>)}
      {skipping ? <p className="strongline">{`Skipping ${p.symbol}`}</p> : <div className="btn-row approve">
        {/* Lit only while nothing speaks against it. The checks may pass later, so it can be tried again: they run anew each time. */}
        <button type="button" className={`btn ${refused ? 'outline' : 'primary'}`} disabled={busy || offline} aria-busy={busy || undefined} onClick={() => void change(apiPath('proposals', p.id, '/approve'))}>{refused ? 'Try to approve again' : mode === 'paper' ? 'Approve paper trade' : 'Approve trade'}</button>
        <button type="button" className="btn outline" disabled={busy || offline} onClick={skipIt}>Skip</button>
      </div>}
      <Reason offline={offline} problem={problem ?? (reasons.length && p.status !== 'failed_recheck' ? `Not approved. ${reasons.join(' ')} Nothing was sent.` : null)} />
    </article>
  );
};

const Blocked = ({ p, asOf }: { p: Proposal; asOf: string }) => (
  <Link className="row" to={proposalPath(p.id, 'risk')}>
    <Logo symbol={p.symbol} mark={p.logo} size={33} />
    <div className="row-main"><div className="tk">{what(p)}</div><div className="sub">{`${ukDay(p.created_at, asOf)} · ${p.checks.find(c => !c.ok)?.title ?? 'Blocked'}`}</div></div>
    <span className="call blocked">Blocked</span><Chevron />
  </Link>
);

const Ready = ({ data, offline }: { data: Data; offline: boolean }) => {
  const said = useSafety();
  return (
    <>
      {data.switch_on && !said?.stop && <p className="plain">Trading is stopped. <Link className="c-lime" to="/agents">Open Agents</Link></p>}
      {!data.switch_on && data.waiting.length === 0 && <p className="plain">{`Nothing to review.${said ? '' : ` Next run ${nextEvening(data.as_of)}.`}`}</p>}
      {!data.switch_on && data.waiting.map(p => <Waiting key={p.id} p={p} mode={data.mode} offline={offline} asOf={data.as_of} />)}
      {data.waiting.length > 0 && <p className="foot">{data.mode === 'paper' ? 'Paper mode · No real money moves' : 'Live · Real money'}</p>}
      {data.blocked.length > 0 && <><Heading>Blocked</Heading><div className="card list wide">{data.blocked.map(p => <Blocked key={p.id} p={p} asOf={data.as_of} />)}</div></>}
      <Credit of={data.credit} />
    </>
  );
};

const sub = ({ waiting: [first, ...rest], as_of }: Data): string => (first ? `${rest.length + 1} waiting · ${ukWhen(first.created_at, as_of)}` : 'None waiting');

export const Proposals = () => (
  <Screen<Data> id="15-proposals" until={d => d.waiting.flatMap(p => [p.lapses_at, p.ends_at]).filter(Boolean).sort()[0] ?? null} about={d => (d.switch_on || d.waiting.length === 0 ? null : d.waiting)} path="/api/proposals" title={{ text: 'Proposals', look: 'tab', sub }} loading={<Skeleton blocks={[[170, 13], [25, 12], [104, 3], [25, 16], [163, 9], [42, 48]]} />}>
    {(data, offline) => <Ready data={data} offline={offline} />}
  </Screen>
);
