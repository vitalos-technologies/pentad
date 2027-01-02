import type { Portfolio as Data } from '@pentad/shared/schemas';
import { signedPct } from '@pentad/core/format';
import { Donut } from '../components/donut.tsx';
import { Hero } from '../components/hero.tsx';
import { Holdings } from '../components/holdings.tsx';
import { Icon } from '../components/icon.tsx';
import { LastDay } from '../components/last-day.tsx';
import { FiguresOf, ReadAt } from '../components/last-price.tsx';
import { Heading, LinkRow, tone } from '../components/parts.tsx';
import { Screen, Skeleton } from '../components/screen.tsx';
import { Short } from '../components/short.tsx';
import { useAmount } from '../hidden.ts';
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
    <LinkRow to="/cash" icon="wallet" label="Cash ledger" look="wide" />
    <LinkRow to="/allocation" icon="wallet" label="Allocation" look="wide" />
    <LinkRow to="/profit-loss" icon="trending-up" label="Profit and loss" look="wide" />
    <LinkRow to="/portfolio-history" icon="calendar-days" label="Portfolio history" look="wide" />
  </>
);

const Ready = ({ data }: { data: Data }) => {
  const amount = useAmount(), { valued_at: at, value_cents: value, since_start_bps: since, invested_cents: invested, cash_cents: cash } = data;
  if (at === null) return <><Hero look="mid">—</Hero><Short line="No value yet" more={<p>What you have in all shows here once Alpaca is connected and has answered.</p>} /><More /></>;
  return (
    <>
      <Hero look="mid">{value === null ? '—' : amount(value)}</Hero>
      <LastDay of={data.last_day} asOf={data.as_of} largest />
      <div className="since">{since === null ? <span className="muted">Return not known yet</span> : <span className={tone(since)}>{`${signedPct(BigInt(since), 2)} since start`}</span>}<ReadAt at={at} asOf={data.as_of} /></div>
      <FiguresOf at={at} asOf={data.as_of} />
      <div className="split">
        <div className="split-item"><span className="c-lime"><Icon name="trending-up" size={28} /></span><div><span className="lbl">Invested</span><b>{invested === null ? '—' : amount(invested)}</b></div></div>
        <i className="vr" />
        <div className="split-item"><span className="c-lime"><Icon name="wallet" size={28} /></span><div><span className="lbl">Cash</span><b>{cash === null ? '—' : amount(cash)}</b></div></div>
      </div>
      <Mix mix={data.mix} count={data.holdings.length} />
      <Heading right={<span className="muted">Value / Return</span>}>Holdings</Heading>
      <Holdings of={data} />
      <More />
    </>
  );
};

export const Portfolio = () => (
  <Screen<Data> id="03-portfolio" path="/api/portfolio" back={{ label: 'Today', to: '/' }} title={{ text: 'Portfolio' }} loading={<Skeleton blocks={[[65, 13], [42, 16], [213, 14, 'wide'], [25, 18], [166, 10, 'wide'], [51, 16, 'wide'], [44, 12, 'wide'], [44, 12, 'wide'], [44, 12, 'wide'], [44, 12, 'wide']]} />}>
    {data => <Ready data={data} />}
  </Screen>
);
