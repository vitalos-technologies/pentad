import { useEffect, useRef, useState } from 'react';
import { again } from '../api.ts';
import { askNow } from '../now.ts';
import { unsavedPins } from '../pins.ts';
import { codeShown } from '../recovery.ts';
import { Icon } from './icon.tsx';

/** How far the mark comes down, and how far it has to for a refresh. The finger goes twice as far. */
const MOST = 84, ENOUGH = 60, SHORTEST_MS = 450;
const wait = (ms: number): Promise<void> => new Promise(done => { setTimeout(done, ms); });

/** Whether the address now gives a newer version of the app than the one that runs: its page names another script. */
async function newer(): Promise<boolean> {
  const mine = document.querySelector<HTMLScriptElement>('script[type="module"][src]')?.getAttribute('src');
  if (!import.meta.env.PROD || !mine) return false;
  try {
    const res = await fetch('/', { redirect: 'manual', cache: 'no-store', headers: { accept: 'text/html' }, signal: AbortSignal.timeout(8000) });
    const page = res.ok ? await res.text() : '';
    return page.includes('type="module"') && !page.includes(mine);
  } catch { return false; }
}

/** Something that loading the app again would lose: a recovery code that nobody has written down yet, a watchlist that isn't saved, or a field with something in it. A slider that only reads a chart is no such field. */
const holds = (): boolean => codeShown() || unsavedPins() !== null
  || [...document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input:not([type=checkbox], [type=radio], [type=hidden], [data-reads]), textarea')].some(f => f.value !== '');

/**
 * Drawing the page down from its top asks everything on it anew, and what stands there stays until the new figures are here (APP-310). The browser's own
 * way loads the whole app again, which empties the screen first: shell.css turns that off. A newer version of the app comes in with it, unless the page
 * holds something that would be lost.
 */
export function Pull() {
  const [down, draw] = useState(0), [asks, ask] = useState(false), busy = useRef(false);
  useEffect(() => {
    let first: { x: number; y: number; at: number } | null = null, pulls = false, far = 0;
    const show = (n: number): void => { far = n; draw(n); };
    const begin = (e: TouchEvent): void => {
      const t = e.touches[0], from = e.target instanceof Element ? e.target : null;
      pulls = false;
      first = !busy.current && e.touches.length === 1 && t && window.scrollY <= 0 && !document.querySelector('dialog[open]') && from && !from.closest('.pop, .grip, .chartcard.full, input, textarea') ? { x: t.clientX, y: t.clientY, at: e.timeStamp } : null;
    };
    const move = (e: TouchEvent): void => {
      const t = e.touches[0];
      if (!first || !t || e.timeStamp < first.at) return; // swipe.ts says why
      const y = t.clientY - first.y, x = Math.abs(t.clientX - first.x);
      if (!pulls) {
        if (Math.max(Math.abs(y), x) < 12) return;
        if (y < 1.5 * x || window.scrollY > 0 || e.touches.length > 1) { first = null; return; }
        pulls = true;
      }
      show(Math.max(0, Math.min(MOST, (y - 12) / 2)));
    };
    const end = (e: TouchEvent): void => {
      const wanted = pulls && far >= ENOUGH && e.type === 'touchend';
      first = null; pulls = false;
      if (!wanted) { if (far) show(0); return; }
      busy.current = true; show(ENOUGH); ask(true);
      askNow();
      void Promise.all([again('act'), newer(), wait(SHORTEST_MS)]).then(([, is]) => {
        if (is && !holds()) { window.location.reload(); return; }
        busy.current = false; ask(false); show(0);
      });
    };
    document.addEventListener('touchstart', begin, { passive: true });
    document.addEventListener('touchmove', move, { passive: true });
    document.addEventListener('touchend', end); document.addEventListener('touchcancel', end);
    return () => { document.removeEventListener('touchstart', begin); document.removeEventListener('touchmove', move); document.removeEventListener('touchend', end); document.removeEventListener('touchcancel', end); };
  }, []);
  if (!down && !asks) return null;
  return <div className={`pull ${asks ? 'asks' : ''}`} role="status" aria-label={asks ? 'Refreshing' : undefined} style={{ transform: `translate(-50%, ${down}px) rotate(${asks ? 0 : down * 3}deg)`, opacity: asks ? 1 : down / ENOUGH }}><Icon name="logo" size={26} /></div>;
}
