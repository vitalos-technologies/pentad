import type { Portfolio as Data } from '@pentad/shared/schemas';
import { signedPct, ukWhen } from '@pentad/core/format';
import { Donut } from '../components/donut.tsx';
import { Icon } from '../components/icon.tsx';
import { ReadAt } from '../components/last-price.tsx';
import { LastDay } from '../components/last-day.tsx';
import { Heading, LinkRow, Logo, tone } from '../components/parts.tsx';
import { Screen, Skeleton } from '../components/screen.tsx';
import { Short } from '../components/short.tsx';
import { safetyOf } from '../components/safety.tsx';
import { useAmount } from '../hidden.ts';
import { useTimer } from '../now.ts';
import { Link } from '../router.tsx';
import { positionPath } from '../routes.ts';

/** One colour per slice, largest first; seven slices at most (six holdings and Other). */
const COLOURS = ['var(--blue)', 'var(--amber)', 'var(--cyan)', 'var(--purple)', 'var(--mint)', 'var(--coral)', 'var(--text-3)'] as const;

const Mix = ({ mix, count }: { mix: Data['mix']; count: number }) => {
  const parts = mix.map((m, k) => ({ symbol: m.symbol, label: m.symbol ?? 'Other', pct: m.pct, colour: COLOURS[k]! }));
  return (
    <section className="card mix wide">
      <h2>Investment mix</h2>
      {parts.length === 0 ? <p className="plain">{count === 0 ? 'All cash' : 'A holding has no price.'}</p> : (
        <div className="mix-body">
          <Donut parts={parts} big={count} small={count === 1 ? 'asset' : 'assets'} />
          <div className="mix-legend">{parts.map(p => { const row = <><i style={{ background: p.colour }} /><b>{p.label}</b><b>{`${p.pct}%`}</b></>; return p.symbol === null ? <div key={p.label} className="mix-row">{row}</div> : <Link key={p.label} className="mix-row" to={positionPath(p.symbol)}>{row}</Link>; })}</div>
        </div>
      )}
    </section>
  );
};

/** The first is drawn in the mockup; what the later screens need stands below it (ADR-026). */
const More = () => (
  <>
    <LinkRow to="/orders" icon="clock" label="Order history" look="wide tallrow" />
    <LinkRow to="/allocation" icon="wallet" label="Allocation" look="wide" />
    <LinkRow to="/profit-loss" icon="trending-up" label="Profit and loss" look="wide" />
    <LinkRow to="/portfolio-history" icon="calendar-days" label="Portfolio history" look="wide" />
  </>
);

const Ready = ({ data }: { data: Data }) => {
  const amount = useAmount(), bare = new Set(safetyOf(useTimer().now)?.no_stop?.map(h => h.symbol)), { valued_at: at, value_cents: value, since_start_bps: since, invested_cents: invested, cash_cents: cash } = data;
  if (at === null) return <><div className="hero mid">—</div><Short line="No value yet" more={<p>Your value shows here once Alpaca is connected and has answered.</p>} /><More /></>;
  return (
    <>
      <div className="hero mid">{value === null ? '—' : amount(value)}</div>
      <LastDay of={data.last_day} asOf={data.as_of} largest />
      <div className="since">{since === null ? <span className="muted">Return not known yet</span> : <span className={tone(since)}>{`${signedPct(BigInt(since), 2)} since start`}</span>}<ReadAt at={at} asOf={data.as_of} /></div>
      {at !== data.as_of && <p className="plain">{`Figures of ${ukWhen(at, data.as_of).replace('Today', 'today')} UK`}</p>}
      <div className="split">
        <div className="split-item"><span className="c-lime"><Icon name="trending-up" size={28} /></span><div><span className="lbl">Invested</span><b>{invested === null ? '—' : amount(invested)}</b></div></div>
        <i className="vr" />
        <div className="split-item"><span className="c-lime"><Icon name="wallet" size={28} /></span><div><span className="lbl">Cash</span><b>{cash === null ? '—' : amount(cash)}</b></div></div>
      </div>
      <Mix mix={data.mix} count={data.holdings.length} />
      <Heading right={<span className="muted">Value / Return</span>}>Holdings</Heading>
      {data.holdings.length === 0 ? <p className="plain">Nothing held yet.</p> : (
        <div className="card list wide">
          {data.holdings.map(h => (
            <Link key={h.symbol} className="row hold" to={positionPath(h.symbol)}>
              <Logo symbol={h.symbol} mark={h.logo} size={33} />
              <div className="row-main"><div className="tk">{h.symbol}</div><div className={`sub ${bare.has(h.symbol) ? 'c-coral' : ''}`}>{bare.has(h.symbol) ? 'No working stop-loss' : h.sub}</div></div>
              <div className="row-num"><div className="num">{h.value_cents === null ? 'No price' : amount(h.value_cents)}</div>{h.return_bps === null ? <div className="chg muted">Not known</div> : <div className={`chg ${tone(h.return_bps)}`}>{signedPct(BigInt(h.return_bps), 2)}</div>}</div>
            </Link>
          ))}
        </div>
      )}
      <More />
    </>
  );
};

export const Portfolio = () => (
  <Screen<Data> id="03-portfolio" path="/api/portfolio" title={{ text: 'Portfolio' }} loading={<Skeleton blocks={[[65, 13], [42, 16], [213, 14, 'wide'], [25, 18], [166, 10, 'wide'], [51, 16, 'wide'], [44, 12, 'wide'], [44, 12, 'wide'], [44, 12, 'wide']]} />}>
    {data => <Ready data={data} />}
  </Screen>
);
