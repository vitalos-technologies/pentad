import type { Allocation as Data } from '@pentad/shared/schemas';
import { plainPct, ukWhen } from '@pentad/core/format';
import { Heading, KeyValues, Logo } from '../components/parts.tsx';
import { Screen, Skeleton } from '../components/screen.tsx';
import { useAmount } from '../hidden.ts';
import { Link } from '../router.tsx';
import { positionPath } from '../routes.ts';

const share = (bps: number): string => plainPct(BigInt(bps));

const Ready = ({ data }: { data: Data }) => {
  const amount = useAmount(), { valued_at: at, total_cents: total, cash, not_valued: missing } = data, limit = plainPct(BigInt(data.max_position_bps));
  if (at === null || total === null || cash === null) return <p className="plain">Where your money is shows here once Alpaca is connected and has answered.</p>;
  const slices = (all: Data['classes']) => <KeyValues rows={all.map(s => [s.label, `${amount(s.value_cents)} · ${share(s.weight_bps)}`] as const)} />;
  return (
    <>
      <div className="hero mid">{amount(total)}</div>
      <p className="plain">{`${missing.length ? 'Cash and the holdings that have a price' : 'Cash and holdings'}, as of ${ukWhen(at, data.as_of).replace('Today', 'today')} UK.`}</p>
      {missing.length > 0 && <p className="plain c-amber" role="status">{`${missing.join(', ')} ${missing.length === 1 ? 'has' : 'have'} no price now, so the shares below are not complete: each would be smaller.`}</p>}
      <Heading>By name</Heading>
      <div className="card list wide">
        {data.names.map(n => (
          <Link key={n.symbol} className="row hold" to={positionPath(n.symbol)}>
            <Logo symbol={n.symbol} mark={n.logo} size={33} />
            <div className="row-main"><div className="tk">{n.symbol}</div><div className="sub">{n.sub}</div></div>
            <div className="row-num"><div className="num">{n.weight_bps === null ? 'No price' : share(n.weight_bps)}</div><div className={`chg ${n.over_limit ? 'c-amber' : 'muted'}`}>{n.over_limit ? `Over ${limit}` : n.value_cents === null ? 'Not known' : amount(n.value_cents)}</div></div>
          </Link>
        ))}
        <div className="row hold"><div className="row-main"><div className="tk">Cash</div></div><div className="row-num"><div className="num">{share(cash.weight_bps)}</div><div className="chg muted">{amount(cash.value_cents)}</div></div></div>
      </div>
      <p className="plain">{`A buy may bring one name to ${limit} at most. It can grow past that by itself, and nothing is sold for it.`}</p>
      {data.classes.length > 0 && <><Heading>By kind</Heading>{slices(data.classes)}<Heading>By sector</Heading>{slices(data.sectors)}</>}
    </>
  );
};

export const Allocation = () => (
  <Screen<Data> id="25-allocation" path="/api/allocation" back={{ label: 'Portfolio', to: '/portfolio' }} title={{ text: 'Allocation' }} loading={<Skeleton blocks={[[44, 13], [18, 12], [25, 20], [220, 9, 'wide'], [35, 12], [25, 20], [62, 9], [25, 20], [90, 9]]} />}>
    {data => <Ready data={data} />}
  </Screen>
);
