import type { Portfolio as Data } from '@pentad/shared/schemas';
import { signedPct } from '@pentad/core/format';
import { Donut } from '../components/donut.tsx';
import { Icon } from '../components/icon.tsx';
import { Heading, LinkRow, Logo, tone } from '../components/parts.tsx';
import { Screen, Skeleton } from '../components/screen.tsx';
import { useAmount } from '../hidden.ts';
import { Link } from '../router.tsx';
import { positionPath } from '../routes.ts';

/** One colour per slice, largest first; seven slices at most (six holdings and Other). */
const COLOURS = ['var(--blue)', 'var(--amber)', 'var(--cyan)', 'var(--purple)', 'var(--mint)', 'var(--coral)', 'var(--text-3)'] as const;

const Mix = ({ mix, count }: { mix: Data['mix']; count: number }) => {
  const parts = mix.map((m, k) => ({ label: m.symbol ?? 'Other', pct: m.pct, colour: COLOURS[k]! }));
  return (
    <section className="card mix wide">
      <h2>Investment mix</h2>
      {parts.length === 0 ? <p className="plain">All cash</p> : (
        <div className="mix-body">
          <Donut parts={parts} big={count} small={count === 1 ? 'asset' : 'assets'} />
          <div className="mix-legend">{parts.map(p => <div key={p.label} className="mix-row"><i style={{ background: p.colour }} /><b>{p.label}</b><b>{`${p.pct}%`}</b></div>)}</div>
        </div>
      )}
    </section>
  );
};

const Ready = ({ data }: { data: Data }) => {
  const amount = useAmount();
  return (
    <>
      <div className="hero mid">{amount(data.value_cents)}</div>
      <div className={`since ${tone(data.since_start_bps)}`}>{`${signedPct(BigInt(data.since_start_bps), 2)} since start`}</div>
      <div className="split">
        <div className="split-item"><span className="c-lime"><Icon name="trending-up" size={28} /></span><div><span className="lbl">Invested</span><b>{amount(data.invested_cents)}</b></div></div>
        <i className="vr" />
        <div className="split-item"><span className="c-lime"><Icon name="wallet" size={28} /></span><div><span className="lbl">Cash</span><b>{amount(data.cash_cents)}</b></div></div>
      </div>
      <Mix mix={data.mix} count={data.holdings.length} />
      <Heading right={<span className="muted">Value / Return</span>}>Holdings</Heading>
      {data.holdings.length === 0 ? <p className="plain">Nothing held yet. Approved proposals appear here once they fill.</p> : (
        <div className="card list wide">
          {data.holdings.map(h => (
            <Link key={h.symbol} className="row hold" to={positionPath(h.symbol)}>
              <Logo symbol={h.symbol} mark={h.logo} size={33} />
              <div className="row-main"><div className="tk">{h.symbol}</div><div className="sub">{h.sub}</div></div>
              <div className="row-num"><div className="num">{amount(h.value_cents)}</div><div className={`chg ${tone(h.return_bps)}`}>{signedPct(BigInt(h.return_bps), 2)}</div></div>
            </Link>
          ))}
        </div>
      )}
      <LinkRow to="/orders" icon="clock" label="Order history" look="wide tallrow" />
    </>
  );
};

export const Portfolio = () => (
  <Screen<Data> id="03-portfolio" path="/api/portfolio" back={{ label: 'Today', to: '/' }} title={{ text: 'Portfolio' }} loading={<Skeleton blocks={[[65, 13], [42, 16], [213, 14, 'wide'], [25, 18], [166, 10, 'wide'], [51, 16, 'wide']]} />}>
    {data => <Ready data={data} />}
  </Screen>
);
