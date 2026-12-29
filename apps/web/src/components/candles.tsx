import { useId, type PointerEvent } from 'react';
import type { Bar } from '@pentad/shared/schemas';
import { price, ukDay } from '@pentad/core/format';

const W = 366, PLOT = 323, TOP = 20;
/** Room under the price: a gap, the volume bars and the dates. */
const FLOOR = 55, VOLUME = 24, DATES = 9;
/** Where along the chart the dates stand, as in the mockup. */
const DATED = [0.11, 0.39, 0.63, 0.89];

export interface Shown { type: 'candles' | 'line'; average: boolean; volume: boolean }
interface Props { bars: readonly Bar[]; average: readonly (string | null)[]; last: string; shown: Shown; height: number; label: string; drawn: number | null; onDraw?: ((price: number) => void) | undefined }

const path = (points: readonly (readonly [number, number])[]): string => points.map(([x, y], k) => `${k ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');

/** Candles, or a line of closes, with the 200-day average, the last price and volume. */
export function Candles({ bars, average, last, shown, height, label, drawn, onDraw }: Props) {
  const clip = useId();
  if (bars.length === 0) return <p className="plain">No prices for this range.</p>;
  const averages = average.map(v => (v === null ? null : Number(v)));
  const known = shown.average ? averages.filter(v => v !== null) : [];
  const max = Math.max(...bars.map(b => Number(b.high)), Number(last), ...known), min = Math.min(...bars.map(b => Number(b.low)), Number(last), ...known);
  const span = max - min || 1, bottom = height - FLOOR, base = height - DATES - 16;
  const y = (v: number): number => TOP + (1 - (v - min) / span) * (bottom - TOP);
  const slot = PLOT / bars.length, x = (k: number): number => (k + 0.5) * slot;
  const most = Math.max(...bars.map(b => b.volume)) || 1;
  const line = averages.flatMap((v, k) => (v === null ? [] : [[x(k), y(v)] as const]));
  const lastY = y(Number(last));
  const averageY = shown.average && line.length ? line.at(-1)![1] : null;
  // Two tags never cover each other.
  const averageTag = averageY === null ? null : Math.abs(averageY - lastY) < 17 ? lastY + (averageY < lastY ? -17 : 17) : averageY;
  const tag = (at: number, text: string, colour: string) => <g><rect x={PLOT + 1} y={at - 8} width="42" height="16" rx="4" fill={colour} /><text x={PLOT + 22} y={at + 4} textAnchor="middle" fontSize={text.length > 7 ? 8.5 : 10.5} fontWeight="700" fill="var(--on-lime)">{text}</text></g>;
  const draw = (e: PointerEvent<SVGSVGElement>): void => {
    const box = e.currentTarget.getBoundingClientRect();
    const at = ((e.clientY - box.top) / box.height) * height;
    if (at >= TOP - 8 && at <= bottom + 8) onDraw?.(min + (1 - (at - TOP) / (bottom - TOP)) * span);
  };
  return (
    <svg className={`candles ${onDraw ? 'drawing' : ''}`} viewBox={`0 0 ${W} ${height}`} role="img" aria-label={label} onPointerDown={onDraw && draw}>
      <clipPath id={clip}><rect x="0" y="0" width={PLOT} height={height} /></clipPath>
      {[0, 1, 2, 3, 4, 5].map(k => <line key={k} x1="0" x2={W} y1={TOP + (k * (bottom - TOP)) / 5} y2={TOP + (k * (bottom - TOP)) / 5} stroke="var(--track)" strokeWidth="0.6" />)}
      {DATED.map(f => { const k = Math.round(f * (bars.length - 1)); return <g key={f}><line x1={x(k)} x2={x(k)} y1="8" y2={base} stroke="var(--track)" strokeWidth="0.6" /><text x={x(k)} y={height - DATES + 1} textAnchor="middle" fontSize="10.5" fill="var(--text-2)">{ukDay(bars[k]!.at)}</text></g>; })}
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
        {shown.type === 'line' && <path d={path(bars.map((b, k) => [x(k), y(Number(b.close))]))} fill="none" stroke="var(--mint)" strokeWidth="2" strokeLinejoin="round" />}
        {shown.average && line.length > 1 && <path d={path(line)} fill="none" stroke="var(--purple)" strokeWidth="1.6" strokeLinejoin="round" />}
      </g>
      <line x1="0" x2={PLOT} y1={lastY} y2={lastY} stroke="var(--mint)" strokeDasharray="4 3" /><circle cx={x(bars.length - 1)} cy={lastY} r="3" fill="var(--mint)" />
      <line x1="0" x2={W} y1={base} y2={base} stroke="var(--nav-border)" />
      {averageTag !== null && tag(averageTag, price(averages.at(-1)!.toFixed(2)).slice(1), 'var(--purple)')}
      {tag(lastY, price(last).slice(1), 'var(--mint)')}
      {drawn !== null && drawn >= min && drawn <= max && <><line x1="0" x2={PLOT} y1={y(drawn)} y2={y(drawn)} stroke="var(--amber)" strokeWidth="1.4" />{tag(y(drawn), price(drawn.toFixed(2)).slice(1), 'var(--amber)')}</>}
    </svg>
  );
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
