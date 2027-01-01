import type { Menu as Data } from '@pentad/shared/schemas';
import { Icon } from '../components/icon.tsx';
import { ArrowButton, Chevron, Heading } from '../components/parts.tsx';
import { SignOutRow } from '../components/leave.tsx';
import { Screen, Skeleton } from '../components/screen.tsx';
import { useAmount } from '../hidden.ts';
import { ACTIVITY, MARKETS, MORE, PlaceState, placePath, RISK } from '../components/places.tsx';
import { Link } from '../router.tsx';

/** The links work with or without an answer; only the figures wait for one. */
const Body = ({ data }: { data: Data | null }) => {
  const amount = useAmount();
  return (
    <>
      {data && (
        <Link className="card cta wallet" to="/portfolio">
          <span className="wallet-ic c-lime"><Icon name="wallet" size={38} weight={1.8} /></span><i className="vr" />
          <div className="cta-text"><div className="cta-sub">{data.mode === 'paper' ? 'Paper portfolio' : 'Portfolio'}</div><div className="wallet-num">{data.value_cents === null ? 'Not known yet' : amount(data.value_cents)}</div></div>
          <ArrowButton />
        </Link>
      )}
      <Heading>Markets</Heading>
      <div className="grid2">{MARKETS.map(p => <Link key={p.id} className="card mtile" to={p.to}><span className={p.colour}><Icon name={p.icon} size={28} /></span><b>{p.label}</b></Link>)}</div>
      <Heading>Activity</Heading>
      <div className="card mlist">{ACTIVITY.map(p => <Link key={p.id} className="mrow" to={placePath(p, data)}><Icon name={p.icon} size={24} /><b>{p.label}</b><PlaceState of={p} data={data} /><Chevron /></Link>)}</div>
      <Link className="card mlist single mrow" to={RISK.to}><span className={RISK.colour}><Icon name={RISK.icon} size={24} /></span><b>{RISK.label}</b><PlaceState of={RISK} data={data} /><Chevron /></Link>
      {MORE.length > 0 && <Heading>More</Heading>}
      {MORE.map(([name, places]) => (
        <section key={name} className="more"><h3>{name}</h3><div className="card mlist">{places.map(p => <Link key={p.id} className="mrow" to={p.to}><Icon name={p.icon} size={24} /><b>{p.label}</b><Chevron /></Link>)}</div></section>
      ))}
      <div className="card mlist leaving"><SignOutRow /></div>
    </>
  );
};

export const Menu = () => (
  <Screen<Data> id="02-menu" path="/api/menu" back={{ label: 'Today', to: '/' }} title={{ text: 'Menu' }} loading={<><Skeleton blocks={[[72, 5]]} /><Body data={null} /></>} without={<Body data={null} />}>
    {data => <Body data={data} />}
  </Screen>
);
