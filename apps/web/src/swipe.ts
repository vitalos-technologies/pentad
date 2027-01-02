// A finger that goes across the screen, told apart from one that scrolls, reads a chart or moves a row.
const FAR = 56;
/** What reads a finger itself: a chart, a notice, a handle, a field and everything in a window over the page. */
const OWN = '.finger, .candles, .chartcard, .pop, .grip, input, textarea, select, dialog';

/** Whether something between the finger and the page scrolls sideways. */
const scrolls = (from: Element | null): boolean => {
  for (let e = from; e && e !== document.body; e = e.parentElement) if (e.scrollWidth > e.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(e).overflowX)) return true;
  return false;
};

/** Calls `then` once for a stroke of one finger to the right, or to the left, that is clearly across. `starts` says where one may begin. Gives the way out again. */
export function onStroke(on: Document | HTMLElement, way: 1 | -1, starts: (x: number, from: Element | null) => boolean, then: () => void): () => void {
  let first: { x: number; y: number; from: Element | null; at: number } | null = null;
  const begin = (e: Event): void => {
    const { touches, target } = e as TouchEvent, t = touches[0], from = target instanceof Element ? target : null;
    first = touches.length === 1 && t && starts(t.clientX, from) ? { x: t.clientX, y: t.clientY, from, at: e.timeStamp } : null;
  };
  const move = (e: Event): void => {
    const t = (e as TouchEvent).touches[0];
    // Chrome can hold a finger's last move back and give it to the next one: it is older than that one's first touch.
    if (!first || !t || e.timeStamp < first.at) return;
    const x = (t.clientX - first.x) * way, y = Math.abs(t.clientY - first.y);
    // It scrolls, or goes the other way: this finger is done for.
    if ((y > 14 && y > x) || x < -14) { first = null; return; }
    if (x < FAR || x < 2 * y) return;
    const { from } = first;
    first = null;
    if (!scrolls(from)) then();
  };
  const end = (): void => { first = null; };
  on.addEventListener('touchstart', begin, { passive: true });
  on.addEventListener('touchmove', move, { passive: true });
  for (const over of ['touchend', 'touchcancel']) on.addEventListener(over, end);
  return () => { on.removeEventListener('touchstart', begin); on.removeEventListener('touchmove', move); for (const over of ['touchend', 'touchcancel']) on.removeEventListener(over, end); };
}

/** Not on what has the finger for itself. */
export const free = (from: Element | null): boolean => from !== null && !from.closest(OWN);
