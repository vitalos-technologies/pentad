import type { Asset, Bars, ChartRange } from '@pentad/shared/schemas';
import { price } from '@pentad/core/format';
import { useApi } from '../api.ts';
import { Link, isSet, oneOf, useKept } from '../router.tsx';
import { apiPath, assetPath } from '../routes.ts';
import { AreaChart } from './area-chart.tsx';
import { Candles } from './candles.tsx';
import { Icon } from './icon.tsx';
import { RANGES, RangeTabs } from './parts.tsx';
import { Failed, Skeleton } from './screen.tsx';
import { More } from './short.tsx';

const HEIGHT = 196;
const Later = () => <p className="plain">No chart yet.</p>;
const Line = ({ name, range, last, prices, average }: { name: string; range: ChartRange; last: string | null; prices: readonly string[]; average: readonly (string | null)[] }) => (
  <div className="chart"><AreaChart values={prices.map(Number)} compare={average.map(v => (v === null ? null : Number(v)))} height={HEIGHT - 40} fill={0.8} label={`${name}, ${range}: last price ${last === null ? 'not known' : price(last)}.`} /></div>
);
const Picture = ({ data: { bars, average, name, range, price: last }, candles }: { data: Bars; candles: boolean }) => {
  if (last === null || bars.length === 0) return <Later />;
  // One day alone is one candle; a line needs two points.
  return candles || bars.length < 2 ? <Candles bars={bars} average={average} last={last} shown={{ type: 'candles', average: true, volume: true }} height={HEIGHT} drawn={null} label={`${name}, ${range}: last price ${price(last)}.`} />
    : <Line name={name} range={range} last={last} prices={bars.map(b => b.close)} average={average} />;
};
const Range = ({ symbol, range, candles }: { symbol: string; range: ChartRange; candles: boolean }) => {
  const [loaded, retry] = useApi<Bars>(apiPath('assets', symbol, `/bars?range=${range}`), { prices: () => [symbol] });
  return loaded.state === 'ready' ? <Picture data={loaded.data} candles={candles} /> : loaded.state === 'loading' ? <Skeleton blocks={[[HEIGHT - 40, 14]]} /> : <Failed retry={retry} />;
};

/** The price as a line or candles, for the time chosen. The first is in the page's own answer. Another is asked for: if it does not come, only the chart says so. */
export function PriceChart({ of: { symbol, name, price: last, series: { prices, average } } }: { of: Asset }) {
  const [range, show] = useKept<ChartRange>('range', '3M', oneOf(RANGES)), [candles, turn] = useKept('candles', false, isSet);
  return (
    <section className="price-chart">
      <div className="price-pic">
        {prices.length === 0 ? <Later /> : range === '3M' && !candles && prices.length > 1 ? <Line name={name} range={range} last={last} prices={prices} average={average} /> : <Range key={range} symbol={symbol} range={range} candles={candles} />}
      </div>
      <div className="price-tools">
        <RangeTabs ranges={RANGES} value={range} onChange={show} />
        <button type="button" className="hit" aria-label={candles ? 'Show a line' : 'Show candles'} onClick={() => turn(!candles)}><Icon name={candles ? 'trending-up' : 'chart-candlestick'} size={20} /></button>
        <Link className="hit" to={assetPath(symbol, '/chart')} aria-label="Advanced chart"><Icon name="maximize" size={19} /></Link>
        {average.some(v => v !== null) && <More about="the chart"><p>{candles ? 'A candle is one day\u2019s prices, the purple line the average of 200 days.' : 'The lit line is the price, the dashed one the average of 200 days.'}</p></More>}
      </div>
    </section>
  );
}
