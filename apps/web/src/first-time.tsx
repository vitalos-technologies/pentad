import { useCallback, useContext, useEffect, useState, type ComponentType } from 'react';
import { PasskeysRead } from './components/passkeys.tsx';
import { useTimer } from './now.ts';
import { put } from './storage.ts';

const SEEN = 'pentad:welcomed';
const seen = (): boolean => { try { return localStorage.getItem(SEEN) === '1'; } catch { return true; } };

/**
 * The welcome comes by itself once on a phone, and only over Today on real data (APP-256). Whoever comes for something else, from a message or a
 * link, gets that, and a stop or a passkey reset is never covered. Its file is fetched only then.
 */
export function FirstTime({ path }: { path: string }) {
  const { now } = useTimer(), passkeys = useContext(PasskeysRead), [Card, show] = useState<ComponentType<{ close: () => void }> | null>(null);
  const wanted = path === '/' && now !== null && !now.sample && !now.stopped && passkeys.state === 'ready' && passkeys.data.reset === null && !seen();
  useEffect(() => {
    if (!wanted) return undefined;
    let here = true;
    import('./screens/welcome.tsx').then(m => { if (here) show(() => m.Welcome); }, () => { /* the next time, then */ });
    return () => { here = false; };
  }, [wanted]);
  const close = useCallback(() => { try { put(SEEN, '1'); } catch { /* a phone that refuses storage is never shown it */ } show(null); }, []);
  // A stop or a reset that begins under it takes it away. It was not seen then, and comes back afterwards.
  const urgent = now?.stopped === true || (passkeys.state === 'ready' && passkeys.data.reset !== null);
  return Card && path === '/' && !urgent ? <Card close={close} /> : null;
}
