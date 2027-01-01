import { useId } from 'react';
import { money } from '@pentad/core/format';

const W = 340, H = 214, LEFT = 14, RIGHT = 14, TOP = 26, FOOT = 20;
export interface SketchOf {
  /** A price over time. A second line is the next day: there is a gap between the two. */
  lines: readonly (readonly number[])[];
  levels: readonly { at: number; label: string; tone?: 'stop' }[];
  /** What the last point is called, or with `at` the first of the next day. */
  dot?: string; at?: 'next';
  says: string;
}
/** An invented price as "$92", or "$92.50" when there are cents; the sign is the caller's. */
export const dollars = (v: number): string => money(BigInt(Math.round(Math.abs(v) * 100))).replace('.00', '');
type Point = readonly [x: number, y: number];
const drawn = (points: readonly Point[]): string => points.map(([x, y], k) => `${k ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');

/** Where a price stands in the picture. It leaves room for the levels and the words on them. */
export function placeOf(all: readonly number[], count: number): { x: (k: number) => number; y: (v: number) => number } {
  const low = Math.min(...all), span = Math.max(...all) - low || 1;
  return { x: k => LEFT + (k / (count - 1)) * (W - LEFT - RIGHT), y: v => TOP + (1 - (v - low) / span) * (H - TOP - FOOT) };
}

/** A line across with its words. */
export const Level = ({ y, label, stop = false }: { y: number; label: string; stop?: boolean }) => (
  <g className={stop ? 'lv stop' : 'lv'}><path d={`M${LEFT} ${y.toFixed(1)} H${W - RIGHT}`} /><text x={LEFT} y={stop ? y + 17 : y - 6}>{label}</text></g>
);
export const Dot = ({ at: [x, y], label }: { at: Point; label: string }) => (
  <g className="dt"><circle cx={x} cy={y} r="6" /><text x={Math.min(x, W - RIGHT)} y={y + 22} textAnchor={x > W / 2 ? 'end' : 'start'}>{label}</text></g>
);

/** A price in a lesson: invented, and drawn in the colour of its path. */
export function Sketch({ of: { lines, levels, dot, at, says } }: { of: SketchOf }) {
  const id = useId(), gap = 1.6, count = lines.reduce((n, l) => n + l.length, 0) + gap * (lines.length - 1);
  const { x, y } = placeOf([...lines.flat(), ...levels.map(l => l.at)], count);
  const points = lines.map((l, k) => { const from = lines.slice(0, k).reduce((n, b) => n + b.length + gap, 0); return l.map((v, n): Point => [x(from + n), y(v)]); });
  const first = points[0]!, end = at === 'next' ? points[1]![0]! : points.at(-1)!.at(-1)!;
  return (
    <svg className="sketch" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={says}>
      <defs><linearGradient id={id} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="currentColor" stopOpacity=".28" /><stop offset="1" stopColor="currentColor" stopOpacity="0" /></linearGradient></defs>
      {points.map((p, n) => <path key={n} d={`${drawn(p)} L${p.at(-1)![0]} ${H} L${p[0]![0]} ${H} Z`} fill={`url(#${id})`} />)}
      {points.length > 1 && <path className="gap" d={drawn([first.at(-1)!, points[1]![0]!])} />}
      {points.map((p, n) => <path key={n} className="ln" d={drawn(p)} />)}
      {levels.map(l => <Level key={l.label} y={y(l.at)} label={l.label} stop={l.tone === 'stop'} />)}
      {dot && <Dot at={end} label={dot} />}
    </svg>
  );
}
