import type { ChartRange, Position as Data } from '@pentad/shared/schemas';
import { price, signedMoney, signedPct, weightPct } from '@pentad/core/format';
import { useApi } from '../api.ts';
import { AreaChart } from '../components/area-chart.tsx';
import { dayWords } from '../components/finger.tsx';
import { Hero } from '../components/hero.tsx';
import { Icon } from '../components/icon.tsx';
import { LastDay } from '../components/last-day.tsx';
import { FiguresOf, ReadAt } from '../components/last-price.tsx';
import { CallPill, Chevron, Credit, Heading, KeyValues, LinkRow, Logo, RANGES, RangeTabs, Tile, tone, Whole } from '../components/parts.tsx';
import { Failed, Screen, Skeleton } from '../components/screen.tsx';
import { Short } from '../components/short.tsx';
import { safetyOf } from '../components/safety.tsx';
import { useAmount } from '../hidden.ts';
import { useTimer } from '../now.ts';
import { Link, useKept, oneOf } from '../router.tsx';
import { apiPath, assetPath, reportPath, runPath } from '../routes.ts';

const HEIGHT = 96;
const address = (symbol: string, range: ChartRange): string => apiPath('positions', symbol, `?range=${range}`);

const known = (decimal: string | null): string => (decimal === null ? 'not known' : price(decimal));

const Line = ({ data }: { data: Data }) => {
  const { range, days, prices } = data.series, cost = data.avg_cost;
  if (prices.length < 2) return <p className="plain">{data.avg_cost === null ? 'No line: cost not known.' : 'No line before the second close.'}</p>;
  return (
    <AreaChart values={prices.map(Number)} compare={prices.map(() => (cost === null ? null : Number(cost)))} height={HEIGHT} fill={0.74} times={dayWords(days, data.as_of)} around={picture => <Link to={assetPath(data.symbol, '/chart')} aria-label="Advanced chart">{picture}</Link>}
      label={`${data.name}, ${range === 'All' ? 'since it was bought' : range}: last price ${known(data.last_price)}, average cost ${known(cost)}.`} />
  );
};
/** Another range is another answer. If it does not come, only the chart says so. */
const OtherRange = ({ symbol, range }: { symbol: string; range: ChartRange }) => {
  const [loaded, retry] = useApi<Data>(address(symbol, range));
  if (loaded.state === 'ready') return <Line data={loaded.data} />;
  return loaded.state === 'loading' ? <Skeleton blocks={[[HEIGHT, 0]]} /> : <Failed retry={retry} />;
};

const Ready = ({ data }: { data: Data }) => {
  const [range, show] = useKept<ChartRange>('range', 'All', oneOf(RANGES));
  const amount = useAmount(), placing = safetyOf(useTimer().now)?.no_stop?.some(h => h.symbol === data.symbol && h.placing);
  const { symbol, manager, value_cents: value, return_cents: gain, return_bps: gainBps } = data;
  const row = (label: string, decimal: string | null): [string, string, string?] => (decimal === null ? [label, 'Not known', 'muted'] : [label, price(decimal)]);
  return (
    <>
      <div className="ident">
        <Link className="ident-link" to={assetPath(symbol)}><Logo symbol={symbol} mark={data.logo} size={40} /><span className="ident-main"><span className="ident-name">{data.name}</span><span className="sub">{`${symbol} · ${data.qty} ${data.unit}`}</span></span></Link>
        {manager && <CallPill call={manager.call} />}
      </div>
      <Hero look="small">{value === null ? '—' : amount(value)}</Hero>
      <LastDay of={data.last_day} asOf={data.as_of} />
      <div className="since">{gain === null || gainBps === null ? <b className="muted">Return not known</b> : <><b className={tone(gain)}><Whole>{`${amount(gain, signedMoney)}\u00a0 (${signedPct(BigInt(gainBps), 2)})`}</Whole></b><span className="muted">All time</span></>}<ReadAt at={data.valued_at} asOf={data.as_of} /></div>
      <FiguresOf at={data.valued_at} asOf={data.as_of} />
      <div className="chart tight">{range === 'All' ? <Line data={data} /> : <OtherRange key={range} symbol={symbol} range={range} />}</div>
      <RangeTabs ranges={RANGES} value={range} onChange={show} />
      <Heading>Position details</Heading>
      <KeyValues rows={[
        row('Average cost', data.avg_cost), row('Last price', data.last_price), data.weight_bps === null ? ['Portfolio weight', 'Not known', 'muted'] : ['Portfolio weight', weightPct(BigInt(data.weight_bps), 10_000n)],
        data.stop_loss === null ? ['Stop-loss', 'Not working', 'c-coral'] : ['Stop-loss', price(data.stop_loss)],
      ]} />
      {data.stop_loss === null && placing && <p className="plain c-coral" role="status">No stop-loss is working. Pentad is placing a new one.</p>}
      {manager && <Link className="card cta slim" to={manager.run_id ? reportPath(manager.run_id, symbol) : runPath('latest')}><Tile icon="briefcase-business" size={38} /><div className="cta-text"><div className="cta-title sm">Manager view</div><div className="cta-sub">{manager.view}</div></div><Chevron /></Link>}
      {data.bought_by_you && <Short line="You bought this yourself" more={<p>The agents don’t judge it. Its stop-loss works like every other.</p>} />}
      <div className="btn-row"><Link className="btn primary" to={assetPath(symbol, '/alert')}><Icon name="bell" />Set alert</Link><Link className="btn outline" to={`/orders?q=${encodeURIComponent(symbol)}`}><Icon name="clock" />History</Link></div>
      <Link className="btn outline block" to={assetPath(symbol, '/order')}>Sell this holding</Link>
      <LinkRow to={`/trades?name=${encodeURIComponent(symbol)}`} icon="arrow-left-right" label="Trade ledger" />
      <Credit of={data.credit} />
    </>
  );
};

export const Position = ({ symbol }: { symbol: string }) => (
  <Screen<Data> id="04-position" path={address(symbol, 'All')} back={{ label: 'Portfolio', to: '/portfolio' }} title={{ text: 'Position' }} missing="You do not hold this name." loading={<Skeleton blocks={[[40, 6], [58, 6], [96, 12], [23, 4], [23, 15], [118, 7], [58, 12], [42, 14], [44, 14], [44, 12]]} />}>
    {data => <Ready data={data} />}
  </Screen>
);
