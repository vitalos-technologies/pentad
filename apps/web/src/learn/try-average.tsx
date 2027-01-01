import { useState } from 'react';
import { averages, FROM, PRICES } from './pictures-one.tsx';
import { dollars } from './sketch.tsx';

const SHOWN = PRICES.slice(FROM), LOW = 90, HIGH = 160, whole = (v: number): string => dollars(Math.round(v)), last = whole(SHOWN.at(-1)!);
const path = (values: readonly number[]): string => values.map((v, k) => `${k ? 'L' : 'M'}${(14 + (k / (values.length - 1)) * 312).toFixed(1)} ${(16 + (1 - (v - LOW) / (HIGH - LOW)) * 186).toFixed(1)}`).join(' ');

/** More days make a calmer line, and one that is further behind. No number of days is the right one. */
export function TryAverage() {
  const [n, move] = useState(20), line = averages(n), now = whole(line.at(-1)!);
  const text = n < 50 ? `is the average, near the price of ${last}. But it follows every swing.` : n < 130 ? `is the average. The price is already at ${last}. Fewer swings, but later.` : `is the average. The price is already at ${last}. Calm, but late.`;
  return (
    <div className="try">
      <svg className="sketch" viewBox="0 0 340 214" role="img" aria-label={`A price rises in swings, then falls to ${last}. At the end ${now} ${text}`}>
        <path className="ln" d={path(SHOWN)} opacity=".55" /><path d={path(line)} fill="none" stroke="var(--purple)" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round" />
        <text x="14" y="24" style={{ fill: 'currentColor' }}>Price</text><text x="14" y="42" style={{ fill: 'var(--purple)' }}>{`Average of ${n} days`}</text>
      </svg>
      <label className="try-by"><span>Days in the average</span><b>{n}</b><input type="range" min={10} max={200} step={10} value={n} aria-valuetext={`${n} days`} onChange={e => move(Number(e.target.value))} /></label>
      <p className="try-says" role="status"><b>{now}</b><span>{text}</span></p>
    </div>
  );
}
