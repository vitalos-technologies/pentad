import { useContext, useEffect, useState, type ComponentType } from 'react';
import { due } from '../learn/remind.ts';
import { useTimer } from '../now.ts';
import { PasskeysRead } from './passkeys.tsx';
import { allWell } from './safety.tsx';

/** Screens where somebody looks around. Never where a proposal, an order or a safety matter is open. */
const CALM: readonly string[] = ['/', '/portfolio', '/discover', '/watchlist', '/news', '/scorecard'];
const SETTLE = 4000;

/**
 * Now and then Learn offers one lesson (APP-293). Only when nothing else wants the Owner: no proposal waits, no order is open, no run goes on, trading
 * isn't stopped, nothing stands on the line under the top bar (APP-262) and no passkey reset runs.
 */
export function LearnAgain({ path }: { path: string }) {
  const { now, works } = useTimer(), keys = useContext(PasskeysRead), [Ask, show] = useState<ComponentType<{ gone: () => void }> | null>(null);
  const calm = CALM.includes(path) && works && now !== null && allWell(now) && now.waiting === 0 && now.open_orders === 0 && now.run?.status !== 'running' && keys.state === 'ready' && keys.data.reset === null;
  useEffect(() => {
    if (!calm || !due()) return undefined;
    let here = true;
    const later = setTimeout(() => { import('../learn/ask.tsx').then(m => { if (here && !document.querySelector('dialog[open]')) show(() => m.Ask); }, () => { /* the next time, then */ }); }, SETTLE);
    return () => { here = false; clearTimeout(later); };
  }, [calm, path]);
  return Ask && calm ? <Ask gone={() => show(null)} /> : null;
}
