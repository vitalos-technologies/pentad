import { useEffect, useState, useSyncExternalStore } from 'react';
import { entry, subscribe } from '../router.tsx';

/** What TypeScript's own list of a browser's parts lacks. */
declare class CloseWatcher { onclose: (() => void) | null; destroy(): void }

/** How long the next step back leaves the app. */
const STAYS_MS = 3_000;
/** Nothing of the app lies behind this: the phone's next step back closes it. */
const begins = (): boolean => { const { from, menu, full } = entry(); return from === undefined && !menu && !full; };

/**
 * The phone's step back at the app's beginning is told first, and only a second one closes it (APP-314). The browser tells a page of that step only
 * once, and only while the page watches for it: so nobody is ever held in the app. Where a browser has no such sign, back leaves at once, as before.
 */
export function Exit() {
  const first = useSyncExternalStore(subscribe, begins), [told, tell] = useState(false);
  useEffect(() => {
    // With a keyboard the same sign is Escape, which leads nowhere else.
    if (!first || told || !('CloseWatcher' in window) || !window.matchMedia('(pointer: coarse)').matches) return undefined;
    const watch = new CloseWatcher();
    watch.onclose = () => { if (begins()) tell(true); else window.history.back(); };
    return () => { watch.onclose = null; watch.destroy(); };
  }, [first, told]);
  useEffect(() => {
    if (!told) return undefined;
    const over = setTimeout(() => tell(false), STAYS_MS);
    return () => clearTimeout(over);
  }, [told]);
  return told && first ? <div className="toast" role="status"><span>Press back again to leave Pentad.</span></div> : null;
}
