import { useEffect } from 'react';
import type { Passkeys } from '@pentad/shared/schemas';
import { useApi } from './api.ts';
import { FirstTime } from './first-time.tsx';
import { start } from './now.ts';
import { Cleared } from './components/cleared.tsx';
import { Exit } from './components/exit.tsx';
import { HeadsUp } from './components/heads-up.tsx';
import { PasskeysRead } from './components/passkeys.tsx';
import { usePath } from './router.tsx';
import { partOf, routeFor } from './routes.ts';
import { dismiss, undo, useSkip } from './skip.ts';
import { showCode } from './recovery.ts';
import { AnyScreen } from './screens.tsx';
import { NotFound } from './screens/not-found.tsx';
import { Pull } from './components/pull.tsx';
import { useCleared, watchOtherTabs } from './storage.ts';
import { watchVisits } from './visit.ts';

const UNREAD = { state: 'error', message: null } as const;

/** A skip that can still be undone, over whichever screen is open. */
function SkipNotice() {
  const now = useSkip();
  if (!now) return null;
  return (
    <div className="toast" role="status">
      {now.state === 'waiting' ? <><span>{`Skipping ${now.symbol}.`}</span><button type="button" onClick={undo}>Undo</button></>
        : <><span>{now.state === 'refused' ? `${now.symbol} was not skipped. Try again from Proposals.` : `We couldn't confirm that ${now.symbol} was skipped. Look at Proposals.`}</span><button type="button" onClick={dismiss}>Close</button></>}
    </div>
  );
}

/** After a sign-out nothing of the app stays drawn or goes on asking. */
export function App() {
  useEffect(watchOtherTabs, []);
  return useCleared() ? <Cleared /> : <Opened />;
}

function Opened() {
  const path = usePath();
  const route = routeFor(path), part = partOf(path), more = partOf(path, 3);
  // A new recovery code goes when its screen is left.
  useEffect(() => { if (path !== '/agents') showCode(null); }, [path]);
  useEffect(start, []);
  useEffect(watchVisits, []);
  // Asked again at every screen: a passkey that somebody else added must not wait for the app to be opened anew.
  const [passkeys] = useApi<Passkeys>('/api/passkeys', { entered: true, along: path });
  // An answer kept by an older version may not fit, and nothing here may take the whole app down.
  const fits = passkeys.state !== 'ready' || (Array.isArray(passkeys.data.notices) && Array.isArray(passkeys.data.passkeys));
  return <PasskeysRead value={fits ? passkeys : UNREAD}><HeadsUp path={path}>{route && part !== null && more !== null ? <AnyScreen key={route.id} route={route} part={part} more={more} /> : <NotFound />}<SkipNotice /><Exit /><Pull /><FirstTime path={path} /></HeadsUp></PasskeysRead>;
}
