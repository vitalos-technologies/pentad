import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { ukDay } from '@pentad/core/format';

/** One point of a chart: where it stands in the picture, each from 0 to 1, and its price or value and its time in words. */
export interface Mark { x: number; y: number; said: string; when: string }

/** Days in words. An answer that the version before this one saved has none: then no finger reads the line. */
export const dayWords = (days: readonly string[] | undefined, asOf: string): string[] => (days ?? []).map(d => ukDay(`${d}T12:00:00Z`, asOf));
/** How long a price stays when the finger is gone: long enough to read what it covered. */
const STAYS_MS = 1_500;
/** From so many pixels on a touch is a move and no tap. */
const MOVED = 5;
/**
 * A finger on a chart, or the arrow keys, read its prices one by one: a line, a dot and a tag go along (APP-303). It is always a price the chart has, never one between
 * two of them. Nothing shows before the finger has moved across or tapped, so that scrolling the page past a chart leaves it alone, and soon after it is lifted the
 * chart is as it was. Where the picture is a link, a tap still opens it and a move across doesn't; the arrow keys read the chart that it leads to.
 */
export function Finger({ marks, link = false, children }: { marks: readonly Mark[]; link?: boolean; children: ReactNode }) {
  const [at, set] = useState<number | null>(null), [lifted, lift] = useState(false), from = useRef({ x: 0, moved: false, here: false }), last = marks.length - 1, k = at === null ? null : Math.min(at, last), on = k === null ? undefined : marks[k];
  useEffect(() => {
    if (!lifted) return;
    const gone = setTimeout(() => { from.current.here = from.current.moved = false; set(null); lift(false); }, STAYS_MS);
    return () => clearTimeout(gone);
  }, [lifted]);
  if (last < 1) return children;
  const read = (e: PointerEvent<HTMLDivElement>): void => {
    const { left, width } = e.currentTarget.getBoundingClientRect(), x = (e.clientX - left) / (width || 1);
    set(marks.reduce((best, m, n) => (Math.abs(m.x - x) < Math.abs(marks[best]!.x - x) ? n : best), 0));
  };
  const here = marks[k ?? last]!, left = `${here.x * 100}%`;
  return (
    <div className="finger" onPointerDown={e => { from.current = { x: e.clientX, moved: false, here: true }; lift(false); }}
      onPointerMove={e => {
        if (e.buttons === 0 || (!from.current.moved && Math.abs(e.clientX - from.current.x) < MOVED)) return;
        from.current.moved = true; e.currentTarget.setPointerCapture(e.pointerId); read(e);
      }}
      onPointerUp={e => { if (!from.current.moved && !link) read(e); lift(true); }} onPointerCancel={() => { from.current.here = false; set(null); }} onDragStart={e => e.preventDefault()} onKeyDownCapture={() => { from.current.moved = false; }} onClickCapture={e => { if (from.current.moved) { e.preventDefault(); e.stopPropagation(); } }}>
      {children}
      {on && <><i className="fg-line" style={{ left }} /><i className="fg-dot" style={{ left, top: `${on.y * 100}%` }} /><span className="fg-tag" style={{ left, transform: `translateX(${-on.x * 100}%)` }}><b>{on.said}</b>{on.when}</span></>}
      {/* For the arrow keys and a screen reader. Of a finger it knows only how far along it is, and not which price stands there. */}
      {!link && <input type="range" data-reads min={0} max={last} value={k ?? last} aria-label="Prices of the chart" aria-valuetext={`${here.when}: ${here.said}`} onChange={e => { if (!from.current.here) set(Number(e.target.value)); }} onBlur={() => set(null)} />}
    </div>
  );
}
