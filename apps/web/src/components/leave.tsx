import { useState } from 'react';
import { mayCome } from '../push.ts';
import { signOut } from '../sign-out.ts';
import { Confirm } from './action.tsx';
import { waitFor } from './cleared.tsx';
import { Icon } from './icon.tsx';

const signOutAsk = () => ({ title: 'Sign out?', body: `This also signs you out of everything else behind the same Cloudflare sign-in. Pentad goes on, and so do your stop-losses.${mayCome() ? ' If notifications are on here, they still come.' : ''}`, yes: 'Sign out', no: 'Stay signed in' });

/** The one question before a sign-out, wherever it was asked for (APP-023). It changes nothing at the Worker. */
export const AskSignOut = ({ onNo }: { onNo: () => void }) => <Confirm ask={signOutAsk()} onNo={onNo} onYes={() => { onNo(); waitFor(signOut()); }} />;

/** What the search of the menu finds it by. */
export const LEAVING = { label: 'Sign out', words: 'log out logout leave exit account' };
/** The last row of the menu, apart from the screens. The question stands outside the list, so that nothing in the list takes it for its own. */
export function SignOutRow() {
  const [asking, set] = useState(false);
  return (
    <>
      <button type="button" className="mrow leave" onClick={() => set(true)}><Icon name="log-out" size={22} /><b>{LEAVING.label}</b></button>
      {asking && <AskSignOut onNo={() => set(false)} />}
    </>
  );
}
