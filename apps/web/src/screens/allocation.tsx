import type { Allocation as Data } from '@pentad/shared/schemas';
import { plainPct, ukWhen } from '@pentad/core/format';
import { Heading, KeyValues, Logo, share } from '../components/parts.tsx';
import { Hero } from '../components/hero.tsx';
import { Screen, Skeleton } from '../components/screen.tsx';
import { More, Short } from '../components/short.tsx';
import { useAmount } from '../hidden.ts';
import { Link } from '../router.tsx';
import { positionPath } from '../routes.ts';

const Ready = ({ data }: { data: Data }) => {
  const amount = useAmount(), { valued_at: at, total_cents: total, cash, not_valued: missing } = data, limit = plainPct(BigInt(data.max_position_bps));
  if (at === null || total === null || cash === null) return <Short line="No value yet" more={<p>Where your money is shows here once Alpaca is connected and has answered.</p>} />;
  const slices = (all: Data['classes']) => <KeyValues rows={all.map(s => [s.label, `${amount(s.value_cents)} · ${share(s.weight_bps)}`] as const)} />;
  return (
    <>
      <Hero look="mid">{amount(total)}</Hero>
      <Short line={`${ukWhen(at, data.as_of)} UK`} />
      {missing.length > 0 && <Short look="c-amber" role="status" line={`Without a price, so not in the total: ${missing.join(', ')}`} more={<p>Pentad doesn’t know what it is worth now. If it did, each percentage below would be smaller.</p>} />}
      <Heading beside={<More about="the limit for one stock"><p>{`A buy may bring one stock or coin to ${limit} of your portfolio at most. When its price rises, it can grow past that by itself. Nothing is sold because of that.`}</p></More>}>By stock</Heading>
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
      {data.classes.length > 0 && <><Heading>By kind</Heading>{slices(data.classes)}<Heading>By sector</Heading>{slices(data.sectors)}</>}
    </>
  );
};

export const Allocation = () => (
  <Screen<Data> id="25-allocation" path="/api/allocation" back={{ label: 'Portfolio', to: '/portfolio' }} title={{ text: 'Allocation' }} loading={<Skeleton blocks={[[44, 13], [18, 12], [25, 20], [220, 9, 'wide'], [25, 20], [62, 9], [25, 20], [90, 9]]} />}>
    {data => <Ready data={data} />}
  </Screen>
);
