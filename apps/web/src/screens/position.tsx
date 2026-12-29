import { useState } from 'react';
import type { ChartRange, Position as Data } from '@pentad/shared/schemas';
import { price, signedMoney, signedPct, weightPct } from '@pentad/core/format';
import { useApi } from '../api.ts';
import { AreaChart } from '../components/area-chart.tsx';
import { Icon } from '../components/icon.tsx';
import { CallPill, Chevron, Heading, KeyValues, Logo, RANGES, RangeTabs, Tile, tone } from '../components/parts.tsx';
import { Failed, Screen, Skeleton } from '../components/screen.tsx';
import { useAmount } from '../hidden.ts';
import { Link } from '../router.tsx';
import { assetPath } from '../routes.ts';

const HEIGHT = 96;
const address = (symbol: string, range: ChartRange): string => `/api/positions/${encodeURIComponent(symbol)}?range=${range}`;

const Line = ({ data }: { data: Data }) => {
  const { range, prices } = data.series;
  return (
    <AreaChart values={prices.map(Number)} compare={prices.map(() => Number(data.avg_cost))} height={HEIGHT} fill={0.74}
      label={`${data.name}, ${range === 'All' ? 'since it was bought' : range}: last price ${price(data.last_price)}, average cost ${price(data.avg_cost)}.`} />
  );
};
/** Another range is another answer. If it does not come, only the chart says so. */
const OtherRange = ({ symbol, range }: { symbol: string; range: ChartRange }) => {
  const [loaded, retry] = useApi<Data>(address(symbol, range));
  if (loaded.state === 'ready') return <Line data={loaded.data} />;
  return loaded.state === 'loading' ? <Skeleton blocks={[[HEIGHT, 0]]} /> : <Failed retry={retry} />;
};

const Ready = ({ data }: { data: Data }) => {
  const [range, show] = useState<ChartRange>('All');
  const amount = useAmount();
  const { symbol, manager } = data;
  return (
    <>
      <div className="ident">
        <Logo symbol={symbol} mark={data.logo} size={40} />
        <div className="ident-main"><div className="ident-name">{data.name}</div><div className="sub">{`${symbol} · ${data.qty} ${data.unit}`}</div></div>
        {manager && <CallPill call={manager.call} />}
      </div>
      <div className="hero small">{amount(data.value_cents)}</div>
      <div className="since"><b className={tone(data.return_cents)}>{`${amount(data.return_cents, signedMoney)}\u00a0 (${signedPct(BigInt(data.return_bps), 2)})`}</b><span className="muted">All time</span></div>
      <div className="chart tight">{range === 'All' ? <Line data={data} /> : <OtherRange key={range} symbol={symbol} range={range} />}</div>
      <RangeTabs ranges={RANGES} value={range} onChange={show} />
      <Heading>Position details</Heading>
      <KeyValues rows={[
        ['Average cost', price(data.avg_cost)], ['Last price', price(data.last_price)], ['Portfolio weight', weightPct(BigInt(data.weight_bps), 10_000n)],
        data.stop_loss === null ? ['Stop-loss', 'Not working', 'c-coral'] : ['Stop-loss', price(data.stop_loss)],
      ]} />
      {manager && <Link className="card cta slim" to="/runs/latest"><Tile icon="briefcase-business" size={38} /><div className="cta-text"><div className="cta-title sm">Manager view</div><div className="cta-sub">{manager.view}</div></div><Chevron /></Link>}
      <div className="btn-row"><Link className="btn primary" to={assetPath(symbol, '/alert')}><Icon name="bell" />Set alert</Link><Link className="btn outline" to={`/orders?q=${encodeURIComponent(symbol)}`}><Icon name="clock" />History</Link></div>
    </>
  );
};

export const Position = ({ symbol }: { symbol: string }) => (
  <Screen<Data> id="04-position" path={address(symbol, 'All')} back={{ label: 'Portfolio', to: '/portfolio' }} title={{ text: 'Position' }} missing="You do not hold this name." loading={<Skeleton blocks={[[40, 6], [58, 6], [96, 12], [23, 4], [23, 15], [118, 7], [58, 12], [42, 14]]} />}>
    {data => <Ready data={data} />}
  </Screen>
);
