import { createContext, useContext, useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { Link } from '../router.tsx';
import { Icon } from './icon.tsx';

/** One notice over whatever screen is open. It leaves by itself when its line has run out, and sooner by a swipe or its button; a finger on it holds the line. One that `waits` has no line, stands in the page instead of over it, and leaves by a touch alone: a stroke up or down on it scrolls the page. */
export function Pop({ to, tone = '', sign, title, sub, waits = false, gone }: { to: string; tone?: string; sign: ReactNode; title: string; sub: string; waits?: boolean; gone: () => void }) {
  const from = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const [held, hold] = useState(false), [away, setAway] = useState(document.visibilityState !== 'visible');
  // While the app is put away nobody reads it.
  useEffect(() => {
    const look = (): void => setAway(document.visibilityState !== 'visible');
    document.addEventListener('visibilitychange', look);
    return () => document.removeEventListener('visibilitychange', look);
  }, []);
  const down = (e: PointerEvent<HTMLElement>): void => { from.current = { x: e.clientX, y: e.clientY, moved: false }; hold(true); };
  const move = (e: PointerEvent<HTMLElement>): void => {
    const f = from.current;
    if (!f) return;
    const x = e.clientX - f.x, y = waits ? 0 : Math.min(0, e.clientY - f.y);
    if (!f.moved && Math.hypot(x, y) < 8) return;
    if (!f.moved) { f.moved = true; e.currentTarget.setPointerCapture(e.pointerId); }
    e.currentTarget.style.transform = `translate(${x}px, ${y}px)`;
  };
  const up = (e: PointerEvent<HTMLElement>): void => {
    const f = from.current;
    from.current = null;
    hold(false);
    if (!f?.moved) return;
    e.currentTarget.style.transform = '';
    if (e.type === 'pointercancel') return; // the page scrolls with the finger, and the event's place is 0, 0
    if (Math.abs(e.clientX - f.x) > 60 || (!waits && f.y - e.clientY > 24)) gone();
  };
  return (
    <section className={`pop ${waits ? 'waits' : ''} ${tone} ${held || away ? 'held' : ''}`} aria-label="New" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onClick={gone}>
      <Link className="pop-in" to={to} draggable={false}>
        <span className="pop-ic">{sign}</span>
        <span><b>{title}</b><span className="sub">{sub}</span></span>
      </Link>
      <button type="button" className="pop-x" aria-label="Close"><Icon name="x" size={18} /></button>
      {!waits && <span className="pop-line" aria-hidden="true"><i onAnimationEnd={gone} /></span>}
    </section>
  );
}

/** The notice that waits, if there is one. Every screen has its place for it, above its own header. */
export const Waiting = createContext<ReactNode>(null);
export const WaitingNotice = () => <div aria-live="polite">{useContext(Waiting)}</div>;
