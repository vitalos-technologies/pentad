import type { ProposalDetail as Data } from '@pentad/shared/schemas';
import { plainPct, ukDay } from '@pentad/core/format';
import { Icon } from '../components/icon.tsx';
import { Checks, ChecksHeading, Chevron, Credit, Heading, Logo } from '../components/parts.tsx';
import { Screen, Skeleton } from '../components/screen.tsx';
import { More } from '../components/short.tsx';
import { Link } from '../router.tsx';
import { what } from '../words.ts';
import { apiPath } from '../routes.ts';

/** The proposed weight against the limit, with the bar split where the limit falls. */
const Weight = ({ weight, limit }: { weight: number; limit: number }) => {
  const at = `${Math.min(100, (limit / weight) * 100)}%`;
  return (
    <>
      <div className="versus"><div><b className="c-coral">{plainPct(BigInt(weight))}</b><span>Proposed weight</span></div><div><b>{plainPct(BigInt(limit))}</b><span>Position limit</span></div></div>
      <div className="limitbar" aria-hidden="true"><i className="over" style={{ left: at }} /><i className="mark" style={{ left: at }} /></div>
    </>
  );
};

const Ready = ({ data: { as_of, credit, position_limit_bps: limit, proposal: p } }: { data: Data }) => {
  const failed = p.checks.filter(c => !c.ok);
  if (p.status !== 'blocked') return <p className="plain">The risk gate did not block this proposal. <Link className="c-lime" to="/proposals">Open Proposals</Link></p>;
  return (
    <>
      <div className="card cta slim blockedcard"><Logo symbol={p.symbol} mark={p.logo} size={36} /><div className="cta-text"><div className="cta-title">{what(p)}</div><div className="cta-sub">{`${ukDay(p.created_at, as_of)} · ${p.sub}`}</div></div><span className="call blocked"><Icon name="shield-x" size={15} weight={2.2} />Blocked</span></div>
      {failed.map(c => (
        <section key={c.key}>
          <Heading beside={c.text && <More about={c.title ?? c.label}><p>{c.text}</p></More>}>{c.title ?? c.label}</Heading>
          {c.key === 'position_limit' && p.weight_bps !== null && p.weight_bps > limit && <Weight weight={p.weight_bps} limit={limit} />}
        </section>
      ))}
      <ChecksHeading checks={p.checks} note="Code checks every order against your limits. One that fails a check is not placed, and agents cannot override the limit." />
      <Checks checks={p.checks} />
      <p className="strongline">No order was sent.</p>
      <Link className="btn outline block left" to="/agents">View risk limits<Chevron /></Link>
      <Credit of={credit} />
    </>
  );
};

export const RiskReview = ({ id }: { id: string }) => (
  <Screen<Data> id="16-risk-review" path={apiPath('proposals', id)} back={{ label: 'Proposals', to: '/proposals' }} title={{ text: 'Risk review' }} missing="There is no such proposal." loading={<Skeleton blocks={[[58, 4], [105, 11], [24, 14], [142, 14], [48, 10], [40, 18]]} />}>
    {data => <Ready data={data} />}
  </Screen>
);
