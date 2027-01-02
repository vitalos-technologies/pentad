// The star of one stock or coin: filled while it is on the watchlist. One tap puts it there, the next takes it off (APP-107).
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { refresh } from '../api.ts';
import { useChange } from '../change.ts';
import { Link } from '../router.tsx';
import { Icon } from './icon.tsx';

const SAID_MS = 4000;

/** It shows the wish at once, and goes back with the reason when Pentad did not take it. */
export function Star({ symbol, on, offline = false, size = 24 }: { symbol: string; /** Null while it isn't known. */ on: boolean | null; offline?: boolean; size?: number }) {
  const [wish, hope] = useState<boolean | null>(null), [said, say] = useState<string | null>(null);
  const { change, busy, problem, clear } = useChange(refresh);
  // The answer says the same now: from here on the star follows it, whoever changes the list.
  if (wish !== null && wish === on && !busy) hope(null);
  useEffect(() => {
    if (said === null) return undefined;
    const t = setTimeout(() => say(null), SAID_MS);
    return () => clearTimeout(t);
  }, [said]);
  const filled = wish ?? on === true;
  const tap = async (): Promise<void> => {
    const next = !filled;
    hope(next); say(null);
    const sent = await change(`/api/watchlist/${encodeURIComponent(symbol)}`, { method: next ? 'PUT' : 'DELETE' });
    if (sent.ok) say(next ? `${symbol} is on your watchlist.` : `${symbol} is off your watchlist.`); else hope(null);
  };
  return (
    <>
      <button type="button" className={`hit ${filled ? 'c-lime' : ''}`} aria-pressed={filled} aria-label={`${symbol} in your watchlist`} disabled={on === null || busy || offline} aria-busy={busy || undefined} onClick={() => void tap()}><Icon name="star" size={size} filled={filled} /></button>
      {(problem ?? said) && createPortal(
        <div className="toast" role="status"><span>{problem ?? said}</span>{problem ? <button type="button" onClick={clear}>Close</button> : window.location.pathname !== '/watchlist' && <Link to="/watchlist">See it</Link>}</div>, document.body)}
    </>
  );
}
