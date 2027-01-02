// The charts of the Intelligence Engine's screens. One axis each, a day without a value is a gap and never a zero, and a finger or the arrow
// keys on the picture say any day of it.
import { useState, type ReactNode } from 'react';
import { ukDay } from '@pentad/core/format';

const W = 362, H = 128, TOP = 8, FOOT = 8;
type Point = readonly [x: number, y: number];
const noon = (day: string): string => `${day}T12:00:00Z`;
const path = (points: readonly Point[]): string => points.map(([x, y], k) => `${k ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');

/** Around every chart: its day in words above it, the picture, and under it the first and the last day. The picture is a slider over the days. */
function Days({ days, says, legend, asOf, draw }: { days: readonly string[]; /** A day in words, for a screen reader. */ says: (k: number) => string; legend: (k: number) => ReactNode; asOf: string; draw: (k: number, picked: boolean) => ReactNode }) {
  const last = days.length - 1, [at, set] = useState<number | null>(null), k = Math.min(at ?? last, last);
  return (
    <figure className="card days wide">
      <div className="days-top"><b>{ukDay(noon(days[k]!), asOf)}</b>{legend(k)}{' '}</div>
      <div className="days-pic">
        <svg viewBox={`0 0 ${W} ${H}`} aria-hidden="true">{draw(k, at !== null)}</svg>
        <input type="range" data-reads min={0} max={last} value={k} aria-label="Day" aria-valuetext={`${ukDay(noon(days[k]!), asOf)}: ${says(k)}`} onChange={e => set(Number(e.target.value))} />
      </div>
      <figcaption><span>{ukDay(noon(days[0]!), asOf)}</span><span>{ukDay(noon(days[last]!), asOf)}</span></figcaption>
    </figure>
  );
}

export interface Series { name: string; look: 'lime' | 'purple' | 'dash'; values: readonly (number | null)[] }
/** The unbroken stretches of a line: a day without a value ends one. */
const stretches = (values: readonly (number | null)[], place: (v: number, k: number) => Point): Point[][] => {
  const all: Point[][] = [[]];
  values.forEach((v, k) => { if (v === null) all.push([]); else all.at(-1)!.push(place(v, k)); });
  return all.filter(s => s.length > 0);
};
/** Up to three lines over days. `zero` is a level that means something, such as 0 for a reading: it is always in the picture. */
export function Lines({ days, series, zero, text, asOf }: { days: readonly string[]; series: readonly Series[]; zero?: number; /** A value as it is read, drawn or said. */ text: (value: number | null) => { said: string; drawn: ReactNode }; asOf: string }) {
  const known = [...series.flatMap(s => s.values).filter(v => v !== null), ...(zero === undefined ? [] : [zero])], low = Math.min(...known), span = Math.max(...known) - low || 1;
  const x = (k: number): number => 5 + (k / Math.max(1, days.length - 1)) * (W - 10), y = (v: number): number => TOP + (1 - (v - low) / span) * (H - TOP - FOOT);
  return (
    <Days days={days} asOf={asOf} says={k => series.map(s => `${s.name} ${text(s.values[k] ?? null).said}`).join(', ')}
      legend={k => series.map(s => <span key={s.name} className="lg"><i className={`ln ${s.look}`} /><span>{s.name}</span>{text(s.values[k] ?? null).drawn}</span>)}
      draw={(k, picked) => (
        <>
          {zero !== undefined && <path className="ax" d={`M0 ${y(zero)} H${W}`} />}
          {picked && <path className="at-day" d={`M${x(k)} 0 V${H}`} />}
          {[...series].reverse().map(s => (
            <g key={s.name} className={`se ${s.look}`}>
              {stretches(s.values, (v, n) => [x(n), y(v)]).map(points => (points.length > 1 ? <path key={points[0]![0]} d={path(points)} /> : <circle key={points[0]![0]} cx={points[0]![0]} cy={points[0]![1]} r="1.6" />))}
              {s.look !== 'dash' && s.values[k] !== null && <circle className="now" cx={x(k)} cy={y(s.values[k]!)} r="4" />}
            </g>
          ))}
        </>
      )} />
  );
}

/** Stories a day as bars, against what is usual for the name as a dashed line. Days of at least `unusual` times the usual stand out, and the legend says so. */
export function StoryBars({ days, stories, usual, unusual = 3, asOf }: { days: readonly string[]; stories: readonly (number | null)[]; usual: readonly (number | null)[]; unusual?: number; asOf: string }) {
  const top = Math.max(1, ...stories.map(v => v ?? 0), ...usual.map(v => v ?? 0)), step = W / days.length, wide = Math.min(24, step - 2);
  const y = (v: number): number => TOP + (1 - v / top) * (H - TOP), out = (k: number): boolean => stories[k] !== null && usual[k] !== null && usual[k]! > 0 && stories[k]! >= unusual * usual[k]!;
  const count = (v: number | null | undefined): string => (v === null || v === undefined ? 'Not known' : String(Math.round(v)));
  return (
    <Days days={days} asOf={asOf} says={k => `${count(stories[k])} stories, usually ${count(usual[k]).toLowerCase()}`}
      legend={k => <><span className="lg"><i className={`sq ${out(k) ? 'out' : ''}`} /><span>{out(k) ? 'Unusual' : 'Stories'}</span><b>{count(stories[k])}</b></span><span className="lg"><i className="ln dash" /><span>Usual</span><b>{count(usual[k])}</b></span></>}
      draw={(k, picked) => (
        <>
          <path className="ax" d={`M0 ${H - 0.5} H${W}`} />
          {/* A day without a story is a line on the floor; one that isn't known has nothing. */}
          {stories.map((v, n) => v !== null && <path key={days[n]} className={`br ${out(n) ? 'out' : ''} ${picked && n === k ? 'on' : ''}`} d={bar(n * step + 1, y(v), wide)} />)}
          <g className="se dash">{stretches(usual, (v, n) => [n * step + step / 2, y(v)]).map(points => <path key={points[0]![0]} d={path(points)} />)}</g>
        </>
      )} />
  );
}
/** A bar with round shoulders that stands on the floor, at least 2 high. */
const bar = (x: number, y: number, wide: number): string => { const top = Math.min(y, H - 2), r = Math.min(3, wide / 2, H - top); return `M${x} ${H} V${top + r} Q${x} ${top} ${x + r} ${top} H${x + wide - r} Q${x + wide} ${top} ${x + wide} ${top + r} V${H} Z`; };
