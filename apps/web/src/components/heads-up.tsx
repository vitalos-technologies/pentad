import { useContext, useEffect, useRef, useState, type PointerEvent } from 'react';
import type { Passkeys } from '@pentad/shared/schemas';
import { ukWhen } from '@pentad/core/format';
import { Link } from '../router.tsx';
import { put } from '../storage.ts';
import { Icon } from './icon.tsx';
import { PasskeysRead } from './passkeys.tsx';

type Notice = Passkeys['notices'][number];

const TOLD = 'pentad:told';
/** What this phone has shown already. A phone that refuses storage is told again when the app is next opened. */
let shown: readonly string[] = [];
const before = (): readonly string[] => { try { const kept: unknown = JSON.parse(localStorage.getItem(TOLD) ?? '[]'); return Array.isArray(kept) ? kept.map(String) : []; } catch { return shown; } };

/** One notice over whatever screen is open. It leaves by itself when its line has run out, and sooner by a swipe or its button; a finger on it holds the line. */
function Card({ notice, more, gone }: { notice: Notice; more: number; gone: () => void }) {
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
    const x = e.clientX - f.x, y = Math.min(0, e.clientY - f.y);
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
    if (Math.abs(e.clientX - f.x) > 60 || f.y - e.clientY > 24) gone();
  };
  return (
    <section className={`pop ${held || away ? 'held' : ''}`} aria-label="New" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onClick={gone}>
      <Link className="pop-in" to="/agents" draggable={false}>
        <span className="pop-ic"><Icon name="lock" size={20} /></span>
        <span><b>{notice.text}</b><span className="sub">{`${ukWhen(notice.at, new Date().toISOString())} UK.${more ? ` And ${more} more.` : ''} Not you? Tap here.`}</span></span>
      </Link>
      <button type="button" className="pop-x" aria-label="Close"><Icon name="x" size={18} /></button>
      <span className="pop-line" aria-hidden="true"><i onAnimationEnd={gone} /></span>
    </section>
  );
}

/**
 * What happened to the passkeys, once on each phone (ADR-018, section 2, as changed on 31 Dec 2026). The newest of each kind has a turn of its
 * own, the oldest first, so none pushes another away. All of them stand in Agents for 7 days, where nobody can put them away.
 */
export function HeadsUp() {
  const read = useContext(PasskeysRead), [known, know] = useState(before);
  const all = read.state === 'ready' ? read.data.notices : [];
  const next = all.filter((n, k) => !known.includes(n.id) && all.findIndex(o => o.kind === n.kind) === k).at(-1), same = all.filter(n => n.kind === next?.kind && !known.includes(n.id));
  const gone = (): void => {
    // Only what is still told is remembered, so that this stays short.
    shown = [...all.filter(n => known.includes(n.id)), ...same].map(n => n.id);
    try { put(TOLD, JSON.stringify(shown)); } catch { /* then it is kept until the app is closed */ }
    know(shown);
  };
  return <div aria-live="polite">{next && <Card key={next.id} notice={next} more={same.length - 1} gone={gone} />}</div>;
}
