import { useId } from 'react';

const W = 362, INSET = 4;
type Point = readonly [x: number, y: number];
const line = (points: readonly Point[]): string => points.map(([x, y], k) => `${k ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');

/** A value over time as a lime area with a ring on the latest point, and a dashed line to compare it with. `fill` is how much of the height the lines use. */
export function AreaChart({ values, compare, label, marks = [], height = 90, fill = 0.605 }: { values: readonly number[]; compare: readonly (number | null)[]; label: string; /** Points that a line below the chart speaks of. */ marks?: readonly number[]; height?: number; fill?: number }) {
  const id = useId();
  if (values.length < 2) return <svg className="area" viewBox={`0 0 ${W} ${height}`} role="img" aria-label={label} />;
  const known = compare.filter(v => v !== null);
  const all = [...values, ...known];
  const min = Math.min(...all), span = Math.max(...all) - min || 1;
  const top = 6, room = height * fill;
  /** A shorter series is the end of a longer one: a 200-day average starts late. */
  const place = (series: readonly number[], of = series.length): Point[] => series.map((v, k) => [((k + of - series.length) / (of - 1)) * (W - INSET), top + (1 - (v - min) / span) * room]);
  const points = place(values);
  const [endX, endY] = points.at(-1)!;
  return (
    <svg className="area" viewBox={`0 0 ${W} ${height}`} role="img" aria-label={label}>
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="var(--lime)" stopOpacity=".30" /><stop offset=".75" stopColor="var(--lime)" stopOpacity=".05" /><stop offset="1" stopColor="var(--lime)" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={`${line(points)} L${endX} ${height} L0 ${height} Z`} fill={`url(#${id})`} />
      {known.length > 1 && <path d={line(place(known, compare.length))} fill="none" stroke="var(--text-3)" strokeWidth="1.4" strokeDasharray="6 5" />}
      <path d={line(points)} fill="none" stroke="var(--lime)" strokeWidth="2.2" strokeLinejoin="round" strokeLinecap="round" />
      {[...new Set(marks)].flatMap(k => (points[k] ? [<circle key={k} cx={points[k][0]} cy={points[k][1]} r="3" fill="var(--amber)" />] : []))}
      <circle cx={endX} cy={endY} r="4" fill="var(--bg)" stroke="var(--lime)" strokeWidth="2.2" />
    </svg>
  );
}
