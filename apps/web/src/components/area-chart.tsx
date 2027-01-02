import { useId, type ReactNode } from 'react';
import { formatDecimal, parseDecimal } from '@pentad/core/decimal';
import { price } from '@pentad/core/format';
import { curve, straight, type Point } from './curve.ts';
import { Finger } from './finger.tsx';

const W = 362, INSET = 4;
/** JavaScript writes a very small number as "9.5e-7", which is no decimal price. */
const priced = (v: number): string => price(formatDecimal(parseDecimal(String(v), 'round')));
interface Props {
  values: readonly number[]; compare: readonly (number | null)[]; label: string;
  /** Points that a line below the chart speaks of. */ marks?: readonly number[];
  height?: number; fill?: number;
  /** Where each value stands in the chart's time, from 0 to 1. Without it they stand at equal distances. */ at?: readonly number[];
  /** The last value is the newest price: what lies between it and the one before is not known. */ late?: boolean;
  /** It is of now, and its market open. */ live?: boolean;
  /** The time of each value in words: then a finger reads them. */ times?: readonly string[];
  /** How a value is said then. */ say?: (value: number) => string;
  /** What stands around the picture, such as a link. */ around?: (picture: ReactNode) => ReactNode;
}

/** A value over time as a lime area with a ring on the latest point, and a dashed line to compare it with. `fill` is how much of the height the lines use. */
export function AreaChart({ values, compare, label, marks = [], height = 90, fill = 0.605, at, late = false, live = false, times, say = priced, around }: Props) {
  const id = useId();
  if (values.length < 2) return <svg className="area" viewBox={`0 0 ${W} ${height}`} role="img" aria-label={label} />;
  const known = compare.filter(v => v !== null);
  const all = [...values, ...known];
  const min = Math.min(...all), span = Math.max(...all) - min || 1;
  const top = 6, room = height * fill;
  /** A shorter series is the end of a longer one: a 200-day average starts late. */
  const place = (series: readonly number[], of = series.length): Point[] => series.map((v, k) => [((k + of - series.length) / (of - 1)) * (W - INSET), top + (1 - (v - min) / span) * room]);
  const points = at ? place(values).map(([, y], k): Point => [at[k]! * (W - INSET), y]) : place(values);
  const end = points.at(-1)!, [endX, endY] = end, sure = late ? points.slice(0, -1) : points, last = sure.at(-1)!, way = curve(sure);
  const picture = (
    <svg className="area" viewBox={`0 0 ${W} ${height}`} role="img" aria-label={label}>
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="var(--lime)" stopOpacity=".30" /><stop offset=".75" stopColor="var(--lime)" stopOpacity=".05" /><stop offset="1" stopColor="var(--lime)" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path className="ln-under" d={`${way} L${last[0]} ${height} L${sure[0]![0]} ${height} Z`} fill={`url(#${id})`} />
      {known.length > 1 && <path d={straight(place(known, compare.length))} fill="none" stroke="var(--text-3)" strokeWidth="1.4" strokeDasharray="6 5" />}
      <path className="ln-way" d={way} pathLength="1" fill="none" stroke="var(--lime)" strokeWidth="2.2" strokeLinejoin="round" strokeLinecap="round" />
      {late && <path className="ln-late" d={straight([last, end])} stroke="var(--lime)" strokeWidth="1.6" strokeLinecap="round" opacity=".55" />}
      {[...new Set(marks)].flatMap(k => (points[k] ? [<circle key={k} cx={points[k][0]} cy={points[k][1]} r="3" fill="var(--amber)" />] : []))}
      {live && <circle className="ln-breath" cx={endX} cy={endY} r="4" fill="var(--lime)" />}
      <circle className="ln-dot" cx={endX} cy={endY} r="4" fill="var(--bg)" stroke="var(--lime)" strokeWidth="2.2" />
    </svg>
  );
  const shown = around ? around(picture) : picture;
  return times?.length === values.length ? <Finger link={Boolean(around)} marks={points.map(([x, y], k) => ({ x: x / W, y: y / height, said: say(values[k]!), when: times[k]! }))}>{shown}</Finger> : shown;
}
