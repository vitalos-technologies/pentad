import { useId, type PointerEvent } from 'react';
import type { Bar, Bars } from '@pentad/shared/schemas';
import { price, ukClock, ukDay } from '@pentad/core/format';
import { curve, straight } from './curve.ts';
import { clockOn } from './day-line.tsx';
import { Finger } from './finger.tsx';
import { evenFigures } from './scale.ts';

const W = 366, PLOT = 323, TOP = 20;
/** Room under the price: a gap, the volume bars and the dates. */
const FLOOR = 55, VOLUME = 24, DATES = 9;
/** Where along the chart the dates stand, as in the mockup. */
const DATED = [0.11, 0.39, 0.63, 0.89];
const MINUTE = 60_000, HOUR = 60 * MINUTE;

export interface Shown { type: 'candles' | 'line'; average: boolean; volume: boolean }
interface Props { bars: readonly Bar[]; average: readonly (string | null)[]; last: string; shown: Shown; height: number; label: string; /** Prices beside the lines across, and not only the two tags (APP-316). */ scale?: boolean; drawn: number | null; /** What finer bars than a day's are of. */ of: Pick<Bars, 'step' | 'session' | 'as_of'>; onDraw?: ((price: number) => void) | undefined }

/** Candles, or a line of closes, with the 200-day average, the last price and volume. */
export function Candles({ bars, average, last, shown, height, label, scale = false, drawn, of, onDraw }: Props) {
  const clip = useId();
  if (bars.length === 0) return <p className="plain">No prices for this range.</p>;
  const averages = average.map(v => (v === null ? null : Number(v)));
  const known = shown.average ? averages.filter(v => v !== null) : [];
  const max = Math.max(...bars.map(b => Number(b.high)), Number(last), ...known), min = Math.min(...bars.map(b => Number(b.low)), Number(last), ...known);
  const span = max - min || 1, bottom = height - FLOOR, base = height - DATES - 16;
  const y = (v: number): number => TOP + (1 - (v - min) / span) * (bottom - TOP);
  // One session has its whole time from the first bar on, so that it fills as the day goes. Any other chart has one place for each bar.
  const from = Date.parse(of.session?.from ?? ''), step = (of.step ?? 0) * MINUTE, places = of.session ? (Date.parse(of.session.to) - from) / step : bars.length;
  const slot = PLOT / places, x = (k: number): number => ((of.session ? (Date.parse(bars[k]!.at) - from) / step : k) + 0.5) * slot;
  const long = places * step, dated = of.session ? (long > 12 * HOUR ? [3, 9, 15, 21] : [1.5, 3.5, 5.5]).filter(h => h * HOUR < long).map(h => [((h * HOUR) / step) * slot, ukClock(new Date(from + h * HOUR).toISOString())] as const)
    : DATED.map(f => { const k = Math.round(f * (bars.length - 1)); return [x(k), ukDay(bars[k]!.at)] as const; });
  const most = Math.max(...bars.map(b => b.volume)) || 1;
  const line = averages.flatMap((v, k) => (v === null ? [] : [[x(k), y(v)] as const]));
  const lastY = y(Number(last));
  const averageY = shown.average && line.length ? line.at(-1)![1] : null;
  // Two tags never cover each other.
  const averageTag = averageY === null ? null : Math.abs(averageY - lastY) < 17 ? lastY + (averageY < lastY ? -17 : 17) : averageY;
  const even = evenFigures(min, max), tags = [lastY, averageTag, drawn === null ? null : y(drawn)];
  // A figure that a tag would cover is left out.
  const across = scale && even.length ? even.map(([v, words]) => [y(v), tags.some(t => t !== null && Math.abs(t - y(v)) < 15) ? '' : words] as const) : [0, 1, 2, 3, 4, 5].map(k => [TOP + (k * (bottom - TOP)) / 5, ''] as const);
  const tag = (at: number, text: string, colour: string) => <g><rect x={PLOT + 1} y={at - 8} width="42" height="16" rx="4" fill={colour} /><text x={PLOT + 22} y={at + 4} textAnchor="middle" fontSize={text.length > 7 ? 8.5 : 10.5} fontWeight="700" fill="var(--on-lime)">{text}</text></g>;
  const draw = (e: PointerEvent<SVGSVGElement>): void => {
    const box = e.currentTarget.getBoundingClientRect();
    const at = ((e.clientY - box.top) / box.height) * height;
    if (at >= TOP - 8 && at <= bottom + 8) onDraw?.(min + (1 - (at - TOP) / (bottom - TOP)) * span);
  };
  const picture = (
    <svg className={`candles ${onDraw ? 'drawing' : ''}`} viewBox={`0 0 ${W} ${height}`} role="img" aria-label={label} onPointerDown={onDraw && draw}>
      <clipPath id={clip}><rect x="0" y="0" width={PLOT} height={height} /></clipPath>
      {across.map(([at, words]) => <g key={at} className="side"><line x1="0" x2={words ? PLOT : W} y1={at} y2={at} stroke="var(--track)" strokeWidth="0.6" />{words && <text aria-hidden="true" x={W} y={at + 4} textAnchor="end" fontSize={words.length > 7 ? 8.5 : 10.5} fill="var(--text-2)">{words}</text>}</g>)}
      {dated.map(([at, text], k) => <g key={k}><line x1={at} x2={at} y1="8" y2={base} stroke="var(--track)" strokeWidth="0.6" /><text x={at} y={height - DATES + 1} textAnchor="middle" fontSize="10.5" fill="var(--text-2)">{text}</text></g>)}
      <g clipPath={`url(#${clip})`}>
        {bars.map((b, k) => {
          const [o, c] = [Number(b.open), Number(b.close)], colour = c >= o ? 'var(--mint)' : 'var(--coral)';
          return (
            <g key={b.at}>
              {shown.type === 'candles' && <><line x1={x(k)} x2={x(k)} y1={y(Number(b.high))} y2={y(Number(b.low))} stroke={colour} /><rect x={x(k) - slot * 0.31} y={y(Math.max(o, c))} width={slot * 0.62} height={Math.max(1.2, Math.abs(y(o) - y(c)))} rx="0.6" fill={colour} /></>}
              {shown.volume && <rect x={x(k) - slot * 0.33} y={base - (b.volume / most) * VOLUME} width={slot * 0.66} height={(b.volume / most) * VOLUME} fill={colour} opacity=".75" />}
            </g>
          );
        })}
        {shown.type === 'line' && <path className="ln-way" pathLength="1" d={curve(bars.map((b, k) => [x(k), y(Number(b.close))]))} fill="none" stroke="var(--mint)" strokeWidth="2" strokeLinejoin="round" />}
        {shown.average && line.length > 1 && <path d={straight(line)} fill="none" stroke="var(--purple)" strokeWidth="1.6" strokeLinejoin="round" />}
      </g>
      <line x1="0" x2={PLOT} y1={lastY} y2={lastY} stroke="var(--mint)" strokeDasharray="4 3" /><circle cx={x(bars.length - 1)} cy={lastY} r="3" fill="var(--mint)" />
      <line x1="0" x2={W} y1={base} y2={base} stroke="var(--nav-border)" />
      {averageTag !== null && tag(averageTag, price(averages.at(-1)!.toFixed(2)).slice(1), 'var(--purple)')}
      {tag(lastY, price(last).slice(1), 'var(--mint)')}
      {drawn !== null && drawn >= min && drawn <= max && <><line x1="0" x2={PLOT} y1={y(drawn)} y2={y(drawn)} stroke="var(--amber)" strokeWidth="1.4" />{tag(y(drawn), price(drawn.toFixed(2)).slice(1), 'var(--amber)')}</>}
    </svg>
  );
  // While a line is being placed, a tap places it. A finer bar's price is the one at its end.
  return onDraw ? picture : <Finger marks={bars.map((b, k) => ({ x: x(k) / W, y: y(Number(b.close)) / height, said: price(b.close), when: step ? clockOn(new Date(Date.parse(b.at) + step).toISOString(), of.as_of) : ukDay(b.at, of.as_of) }))}>{picture}</Finger>;
}

/** Daily bars to weekly ones: Monday's open, the week's extremes, Friday's close. */
export function weekly(bars: readonly Bar[], average: readonly (string | null)[]): { bars: Bar[]; average: (string | null)[] } {
  const out: { bars: Bar[]; average: (string | null)[] } = { bars: [], average: [] };
  let week = '';
  bars.forEach((b, k) => {
    const day = new Date(b.at);
    day.setUTCDate(day.getUTCDate() - ((day.getUTCDay() + 6) % 7));
    const monday = day.toISOString().slice(0, 10);
    const w = out.bars.at(-1);
    if (monday !== week || !w) { out.bars.push({ ...b }); out.average.push(average[k] ?? null); week = monday; return; }
    if (Number(b.high) > Number(w.high)) w.high = b.high;
    if (Number(b.low) < Number(w.low)) w.low = b.low;
    w.close = b.close; w.volume += b.volume; w.at = b.at;
    out.average[out.average.length - 1] = average[k] ?? null;
  });
  return out;
}
