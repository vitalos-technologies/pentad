import { useEffect, useState } from 'react';
import type { Asset, Bars, ChartRange } from '@pentad/shared/schemas';
import { price, ukDay } from '@pentad/core/format';
import { useApi } from '../api.ts';
import { innerLine, isLive } from '../lines.ts';
import { useTimer } from '../now.ts';
import { Link, isSet, oneOf, useKept } from '../router.tsx';
import { apiPath, assetPath } from '../routes.ts';
import { AreaChart, sidePart } from './area-chart.tsx';
import { Candles } from './candles.tsx';
import { ChartTime, clockOn, stepWords, Until } from './day-line.tsx';
import { dayWords } from './finger.tsx';
import { Icon } from './icon.tsx';
import { RANGES, RangeTabs } from './parts.tsx';
import { Failed, Skeleton } from './screen.tsx';
import { More } from './short.tsx';

const HEIGHT = 196;
const Later = () => <p className="plain">No chart yet.</p>;
const Line = ({ name, range, last, prices, average, times }: { name: string; range: ChartRange; last: string | null; prices: readonly string[]; average: readonly (string | null)[]; times: readonly string[] }) => (
  <div className="chart"><AreaChart values={prices.map(Number)} compare={average.map(v => (v === null ? null : Number(v)))} height={HEIGHT - 40} fill={0.8} scale times={times} label={`${name}, ${range}: last price ${last === null ? 'not known' : price(last)}.`} /></div>
);
/** A day or a week in finer bars, up to the newest price (APP-303). */
const Inner = ({ data }: { data: Bars }) => {
  const { works } = useTimer(), { points, before, now } = innerLine(data), all = now ? [...points, now] : points;
  // The first price, the one at the end of each bar, and the newest.
  const { bars, session, step, as_of, priced_at, priced_on } = data, ends = [session?.from ?? bars[0]!.at, ...bars.map(b => new Date(Date.parse(b.at) + step! * 60_000).toISOString())].map(at => clockOn(at, as_of));
  const times = now ? [...ends, priced_at ? clockOn(priced_at, as_of) : `${ukDay(`${priced_on}T12:00:00Z`, as_of)} close`] : ends;
  return (
    <div className="chart">
      <AreaChart values={all.map(p => p[1])} at={all.map(p => p[0])} late={Boolean(now)} live={works && isLive(data)} times={times} compare={before ? [before, before] : []} height={HEIGHT - 56} fill={0.84} scale label={`${data.name}, ${data.range}: last price ${price(data.price!)}.`} />
      <div style={{ paddingRight: `${sidePart([...all.map(p => p[1]), ...(before ? [before] : [])])}%` }}><ChartTime of={data}><Until of={data} /></ChartTime></div>
    </div>
  );
};
const Picture = ({ data, candles }: { data: Bars; candles: boolean }) => {
  const { bars, average, name, range, price: last } = data;
  if (last === null || bars.length === 0) return <Later />;
  if (data.step && !candles) return <Inner data={data} />;
  // One day alone is one candle; a line needs two points.
  return candles || bars.length < 2 ? <><Candles bars={bars} average={average} last={last} of={data} shown={{ type: 'candles', average: true, volume: true }} height={HEIGHT} scale drawn={null} label={`${name}, ${range}: last price ${price(last)}.`} />{data.step && <div className="at chart-ends"><Until of={data} candles /></div>}</>
    : <Line name={name} range={range} last={last} prices={bars.map(b => b.close)} average={average} times={bars.map(b => ukDay(b.at, data.as_of))} />;
};
const Range = ({ of: { symbol, price: last, change_bps, priced_on, priced_at }, range, candles, onStep }: { of: Asset; range: ChartRange; candles: boolean; onStep: (step: number | null) => void }) => {
  const [loaded, retry] = useApi<Bars>(apiPath('assets', symbol, `/bars?range=${range}`), { prices: () => [symbol] }), ready = loaded.state === 'ready' ? loaded.data : null, step = ready?.step ?? null;
  useEffect(() => { onStep(step); return () => onStep(null); }, [step, onStep]);
  return loaded.state === 'ready' ? <Picture data={{ ...loaded.data, price: last, change_bps, priced_on, priced_at }} candles={candles} /> : loaded.state === 'loading' ? <Skeleton blocks={[[HEIGHT - 40, 14]]} /> : <Failed retry={retry} what="The chart" />;
};

/** The price as a line or candles, for the time chosen. The first is in the page's own answer. Another is asked for: if it does not come, only the chart says so. */
export function PriceChart({ of }: { of: Asset }) {
  const { symbol, name, price: last, series: { days, prices, average } } = of;
  const [range, show] = useKept<ChartRange>('range', '3M', oneOf(RANGES)), [candles, turn] = useKept('candles', false, isSet), [step, onStep] = useState<number | null>(null);
  const about = step === null ? [] : [...(candles ? [`Each candle is ${stepWords(step)}. The thick part runs from the first price to the last, the thin line from the lowest to the highest. Green means the price rose, red that it fell.`] : range === '1D' ? ['The bright line is the price. The dashed line is where it ended the day before, so you see at once whether it is up or down.'] : []), ...(symbol.includes('/') ? [] : ['The prices along the line come from Alpaca and are 15 minutes late. Only the last point is the newest price.'])];
  return (
    <section className="price-chart">
      <div className="price-pic">
        {prices.length === 0 ? <Later /> : range === '3M' && !candles && prices.length > 1 ? <Line name={name} range={range} last={last} prices={prices} average={average} times={dayWords(days, of.as_of)} /> : <Range key={range} of={of} range={range} candles={candles} onStep={onStep} />}
      </div>
      <div className="price-tools">
        <RangeTabs ranges={RANGES} value={range} onChange={show} />
        <button type="button" className="hit" aria-label={candles ? 'Show a line' : 'Show candles'} onClick={() => turn(!candles)}><Icon name={candles ? 'trending-up' : 'chart-candlestick'} size={20} /></button>
        <Link className="hit" to={assetPath(symbol, '/chart')} aria-label="Advanced chart"><Icon name="maximize" size={19} /></Link>
        {step !== null ? about.length > 0 && <More about="the chart">{about.map(line => <p key={line}>{line}</p>)}</More>
          : average.some(v => v !== null) && <More about="the chart">{candles ? <><p>Each candle is one day. The thick part runs from the first price to the last, the thin line from the lowest to the highest. Green means the price rose, red that it fell.</p><p>The purple line is the average price of the last 200 days. It smooths out single days, so that you see the longer trend.</p></> : <p>The bright line is the price. The dashed line is the average price of the last 200 days. It smooths out single days, so that you see the longer trend.</p>}</More>}
      </div>
    </section>
  );
}
