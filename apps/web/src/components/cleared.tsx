import { useEffect, useRef, useState } from 'react';
import { mayCome } from '../push.ts';
import { endSignIn } from '../sign-out.ts';
import { Action } from './action.tsx';
import { Icon } from './icon.tsx';
import { Short } from './short.tsx';

let ending: Promise<boolean> | null = null;
/** Set by the tap on "Sign out", so that the page that follows says what became of it. A tab that only heard of it has none. */
export const waitFor = (answer: Promise<boolean> | null): void => { ending = answer; };

/** The same address again keeps what its entry of the history holds, such as the open menu: that goes first. */
const openAgain = (): void => { window.history.replaceState(null, ''); window.location.replace('/'); };

/** In place of the app after a sign-out: nothing of it is drawn or kept any more. It is left by a full load. */
export function Cleared() {
  const [now, set] = useState<'asked' | 'out' | 'still' | 'elsewhere'>(ending ? 'asked' : 'elsewhere');
  const open = useRef(true);
  const see = (answer: Promise<boolean>): void => void answer.then(out => { if (open.current) set(out ? 'out' : 'still'); });
  useEffect(() => { open.current = true; if (ending) see(ending); return () => { open.current = false; }; }, []);
  return (
    <div className="frame">
      <main className="content cleared">
        <h1><Icon name="logo" size={30} />Pentad</h1>
        <p className="strongline" role="status">{now === 'out' ? 'You are signed out.' : 'This phone is cleared.'}</p>
        {now === 'asked' && <p className="plain">Signing out.</p>}
        {now === 'out' && <><Short line="Pentad keeps nothing of yours on this phone." more={<p>It only remembers whether you hide amounts. The browser&rsquo;s history can still show which screens you opened.</p>} />
          {mayCome() && <Short line="If notifications are on here, they still come." more={<p>To stop them, sign in, open Notifications and remove this phone at the end of that page.</p>} />}</>}
        {now === 'still' && <><p className="plain">You are still signed in until you do this with a connection.</p><Action look="primary" busy={false} offline={false} problem={null} onClick={() => { set('asked'); see(endSignIn()); }}>Sign out again</Action></>}
        {now !== 'asked' && <button type="button" className="btn outline block" onClick={openAgain}>Open Pentad</button>}
      </main>
    </div>
  );
}
