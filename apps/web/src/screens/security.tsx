import { useCallback, useState } from 'react';
import type { Security as Data } from '@pentad/shared/schemas';
import { ukDay, ukWhen } from '@pentad/core/format';
import { Confirm } from '../components/action.tsx';
import { waitFor } from '../components/cleared.tsx';
import { Heading, LinkRow } from '../components/parts.tsx';
import { Screen, Skeleton } from '../components/screen.tsx';
import { Link } from '../router.tsx';
import { signOut } from '../sign-out.ts';

const FOR: Record<NonNullable<Data['passkeys'][number]['last_used']>['for'], string> = { order: 'an order', resume: 'resuming trading', figures: "taking over Alpaca's figures", passkey: 'a new passkey', code: 'a new recovery code', other: 'something else' };
const NONE: Record<Data['standing'], string> = {
  ok: 'No passkey is set up.', restored: 'Pentad came back from a backup, so no passkey from before counts any more.', unknown: 'Pentad cannot check your passkeys now, so none counts.',
};
const SIGN_OUT = { title: 'Sign out?', body: 'What Pentad keeps on this phone is deleted: saved figures, searches, shortcuts and your last visit. It also signs you out of everything else you open through the same Cloudflare sign-in. Pentad itself goes on, and so do your stop-losses.', yes: 'Sign out', no: 'Stay signed in' };

/** It needs nothing from the Worker, so it is there in every state. */
const Leave = ({ ask }: { ask: () => void }) => (
  <>
    <Heading>Signing in</Heading>
    <p className="plain">Your sign-in is kept by Cloudflare. Pentad can't list your sign-ins or end a single one. In Cloudflare's dashboard, under Zero Trust and Users, you can revoke yours.</p>
    <p className="plain">After signing out here, notifications still come to this phone until you remove it at the end of <Link className="c-lime" to="/notifications">Notifications</Link>.</p>
    <button type="button" className="btn outline block" onClick={ask}>Sign out</button>
  </>
);

const Ready = ({ data, ask }: { data: Data; ask: () => void }) => {
  const when = (at: string): string => `${ukWhen(at, data.as_of).replace('Today', 'today')} UK`;
  return (
    <>
      <Heading right={<span className="muted">{data.passkeys.length > 0 && data.passkeys.length}</span>}>Passkeys</Heading>
      {data.passkeys.length === 0 ? <p className="plain">{NONE[data.standing]}</p> : (
        <ul className="card list wide">{data.passkeys.map((k, n) => (
          <li key={n} className="row used"><div className="row-main"><div className="act-text">{k.name}</div><div className="sub">{`Added ${ukDay(k.created_at, data.as_of)}`}</div><div className="sub">{k.last_used ? `Last used ${when(k.last_used.at)}, for ${FOR[k.last_used.for]}` : 'Not used yet'}</div></div></li>
        ))}</ul>
      )}
      <p className="plain">One you don't know? Remove it in Agents, and press Stop all trading there.</p>
      <LinkRow to="/agents#passkeys" icon="lock" label="Passkeys in Agents" />
      <Heading>Recovery code</Heading>
      {data.code_since ? <p className="plain">{`You have one that works, since ${ukDay(data.code_since, data.as_of)}. You typed it back then.`}</p> : <p className="plain">You have none that works. Without one, losing every device locks you out.</p>}
      {data.code_waits && <p className="plain c-amber">{`${data.code_since ? 'A newer one' : 'One'} was shown and never typed back, so it does not work.`}</p>}
      <Leave ask={ask} />
    </>
  );
};

/** Screen 45 (APP-245). The question stands outside the screen: the answer that comes in the meantime draws the screen anew and must not take it away. */
export const Security = () => {
  const [asking, set] = useState(false);
  const ask = useCallback(() => set(true), []), close = useCallback(() => set(false), []);
  return (
    <>
      <Screen<Data> id="45-security" path="/api/security" back={{ label: 'Menu', to: '/menu' }} title={{ text: 'Security' }} loading={<><Skeleton blocks={[[25, 18], [145, 9, 'wide'], [17, 12], [46, 12], [25, 18], [17, 9]]} /><Leave ask={ask} /></>} without={<Leave ask={ask} />}>
        {data => <Ready data={data} ask={ask} />}
      </Screen>
      {asking && <Confirm ask={SIGN_OUT} onNo={close} onYes={() => { close(); waitFor(signOut()); }} />}
    </>
  );
};
