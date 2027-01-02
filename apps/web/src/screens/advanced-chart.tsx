import { useEffect, useState } from 'react';
import type { Bars as Data, ChartRange } from '@pentad/shared/schemas';
import { plainPct, price } from '@pentad/core/format';
import { useApi } from '../api.ts';
import { Candles, weekly, type Shown } from '../components/candles.tsx';
import { Icon } from '../components/icon.tsx';
import { AgentIcon, Logo, Pick, RANGES, RangeTabs } from '../components/parts.tsx';
import { stepWords, Until } from '../components/day-line.tsx';
import { LastPrice, OnePrice } from '../components/last-price.tsx';
import { ModePill } from '../components/shell.tsx';
import { Failed, Screen, Skeleton } from '../components/screen.tsx';
import { Link, entry, stepBack } from '../router.tsx';
import { apiPath, assetPath } from '../routes.ts';

const HEIGHT = 213;
const FIRST: ChartRange = '3M';
const address = (symbol: string, range: ChartRange): string => apiPath('assets', symbol, `/bars?range=${range}`);
const EACH = { '1D': '1D', '1W': '1W' } as const;

interface View { shown: Shown; each: keyof typeof EACH; height: number; drawn: number | null; onDraw?: ((price: number) => void) | undefined }
const Chart = ({ data, view }: { data: Data; view: View }) => {
  // No price means no candle either.
  if (data.price === null) return <p className="plain">No prices yet.</p>;
  const { bars, average } = view.each === '1W' && !data.step ? weekly(data.bars, data.average) : data;
  return <Candles bars={bars} average={average} last={data.price} of={data} shown={view.shown} height={view.height} drawn={view.drawn} onDraw={view.onDraw} label={`${data.name}, ${data.range}: last price ${price(data.price)}${data.average.at(-1) ? `, 200-day average ${price(data.average.at(-1)!)}` : ''}.`} />;
};
/** Another range is another answer. If it does not come, only the chart says so. */
const OtherRange = ({ of: { symbol, price: last, change_bps, priced_on, priced_at }, range, view, onLoad }: { of: Data; range: ChartRange; view: View; onLoad: (data: Data | null) => void }) => {
  const [loaded, retry] = useApi<Data>(address(symbol, range), { prices: () => [symbol], live: () => [symbol] }), other = loaded.state === 'ready' ? loaded.data : null;
  useEffect(() => { onLoad(other); return () => onLoad(null); }, [other, onLoad]);
  if (loaded.state === 'ready') return <Chart data={{ ...loaded.data, price: last, change_bps, priced_on, priced_at }} view={view} />; // the price over it is the one it ends at
  return loaded.state === 'loading' ? <Skeleton blocks={[[view.height, 0]]} /> : <Failed retry={retry} what="The chart" />;
};

const RESULTS = { pass: ['Pass', 'c-mint'], mixed: ['Mixed', 'muted'], fail: ['Fail', 'c-coral'] } as const;
const Trend = ({ trend }: { trend: Data['trend'] }) => (
  <div className="card trend wide">
    <div className="trend-top"><AgentIcon agent="technicals" size={26} /><b>Trend check</b><b className={trend ? RESULTS[trend.result][1] : 'muted'}>{trend ? RESULTS[trend.result][0] : 'Not enough history'}</b></div>
    {trend && <dl><div className="kv-row"><dt>{trend.above_bps < 0 ? 'Below 200-day average' : 'Above 200-day average'}</dt><dd>{plainPct(BigInt(Math.abs(trend.above_bps)))}</dd></div><div className="kv-row"><dt>Average rising for</dt><dd>{trend.rising_weeks === 0 ? 'Not rising' : `${trend.rising_weeks} week${trend.rising_weeks === 1 ? '' : 's'}`}</dd></div></dl>}
  </div>
);

/** The full view is a step of its own in the history, so the phone's back closes it and stays on the chart. */
function useFull(): [full: boolean, open: () => void, close: () => void] {
  const [full, setFull] = useState(() => entry().full === true);
  useEffect(() => {
    const look = (): void => setFull(entry().full === true);
    window.addEventListener('popstate', look);
    return () => window.removeEventListener('popstate', look);
  }, []);
  return [full, () => { window.history.pushState({ ...entry(), full: true }, ''); setFull(true); }, () => { setFull(false); stepBack(); }];
}
/** The room that a notch and a home bar take (base.css). */
const safe = (): number => ['--safe-top', '--safe-bottom'].reduce((sum, side) => sum + (parseFloat(getComputedStyle(document.documentElement).getPropertyValue(side)) || 0), 0);

const Ready = ({ data }: { data: Data }) => {
  const [range, show] = useState<ChartRange>(FIRST);
  const [shown, setShown] = useState<Shown>({ type: 'candles', average: true, volume: true });
  const [each, setEach] = useState<keyof typeof EACH>('1D');
  const [menu, open] = useState(false);
  const [full, fill, close] = useFull();
  const [other, onLoad] = useState<Data | null>(null), step = other?.step ?? null, hasAverage = (step === null ? data : other!).average.some(v => v !== null);
  const [drawing, setDrawing] = useState(false);
  const [drawn, draw] = useState<number | null>(null);
  const { symbol } = data;
  const view: View = { shown, each, drawn, height: full ? Math.max(HEIGHT, Math.min(620, window.innerHeight - 190 - safe())) : HEIGHT, onDraw: drawing ? p => { draw(p); setDrawing(false); } : undefined };
  return (
    <>
      <div className="ident chart-ident">
        <Link className="ident-link" to={assetPath(symbol)}><Logo symbol={symbol} mark={data.logo} size={24} /><span className="ident-name">{data.name}</span></Link>
        <Link className="hit" to={assetPath(symbol, '/alert')} aria-label="Set price alert"><Icon name="bell" size={22} /></Link>
        <button type="button" className="hit" aria-label="Full screen" onClick={fill}><Icon name="maximize" /></button>
      </div>
      <LastPrice quote={data} look="xs" tight />
      <div className={`card chartcard wide ${full ? 'full' : ''}`}>
        {full && <div className="full-top"><div><b>{data.price === null ? symbol : `${symbol} ${price(data.price)}`}</b>{data.price !== null && <OnePrice row={data} asOf={data.as_of} />}</div><ModePill mode={data.mode} /><button type="button" className="btn outline" onClick={close}>Close</button></div>}
        <div className="toolbar">
          {step === null ? <Pick label="Each candle" options={EACH} value={each} onChange={setEach} /> : <span>{stepWords(step)}</span>}<i />
          <button type="button" className="hit" aria-label={shown.type === 'candles' ? 'Show a line' : 'Show candles'} onClick={() => setShown({ ...shown, type: shown.type === 'candles' ? 'line' : 'candles' })}><Icon name={shown.type === 'candles' ? 'chart-candlestick' : 'trending-up'} /></button><i />
          <button type="button" className="hit words" aria-expanded={menu} onClick={() => open(!menu)}><em aria-hidden="true">fx</em>Indicators</button><i />
          <button type="button" className={`hit ${drawing ? 'c-amber' : ''}`} aria-label="Draw a line" aria-pressed={drawing} onClick={() => { if (drawn === null) setDrawing(!drawing); else draw(null); }}><Icon name="pencil" size={18} /></button>
        </div>
        {menu && <div className="indicators">{([['average', '200-day average'], ['volume', 'Volume']] as const).map(([k, name]) => <label key={k}><input type="checkbox" checked={shown[k]} onChange={() => setShown({ ...shown, [k]: !shown[k] })} />{name}</label>)}</div>}
        {drawing && <p className="indicators">Tap the chart to place a line.</p>}
        {range === FIRST ? <Chart data={data} view={view} /> : <OtherRange key={range} of={data} range={range} view={view} onLoad={onLoad} />}
        <div className="legend chartlegend">{shown.average && hasAverage && <span className="lg"><i className="ln purple" />200-day average</span>}{shown.volume && <span className="lg"><span className="c-mint"><Icon name="chart-no-axes-column" size={16} /></span>Volume</span>}{other && <Until of={{ ...other, priced_at: data.priced_at }} candles={shown.type === 'candles'} />}</div>
        <RangeTabs ranges={RANGES} value={range} onChange={show} />
      </div>
      <Trend trend={data.trend} />
      <Link className="btn primary block" to={assetPath(symbol, '/alert')}><Icon name="bell" />Set price alert</Link>
    </>
  );
};

export const AdvancedChart = ({ symbol }: { symbol: string }) => (
  <Screen<Data> id="10-advanced-chart" prices={() => [symbol]} live={() => [symbol]} path={address(symbol, FIRST)} back={{ label: symbol, to: assetPath(symbol) }} title={{ text: 'Advanced chart', look: 'compact' }} missing="Pentad does not cover this stock or coin." loading={<Skeleton blocks={[[24, 10], [34, 2], [306, 11, 'wide'], [95, 15, 'wide'], [42, 15]]} />}>
    {data => <Ready data={data} />}
  </Screen>
);
