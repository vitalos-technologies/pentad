import { createContext, useCallback, useContext, useState } from 'react';
import type { Passkeys as Data } from '@pentad/shared/schemas';
import { ukDay, ukWhen } from '@pentad/core/format';
import { refresh, type Loaded } from '../api.ts';
import { useChange } from '../change.ts';
import { useAdd } from '../passkey.ts';
import { Action, Confirm, Reason } from './action.tsx';
import { Icon } from './icon.tsx';

/** Read once for every screen (app.tsx). */
export const PasskeysRead = createContext<Loaded<Data>>({ state: 'loading' });

const CANCEL = { title: 'Cancel the passkey reset?', body: 'Your passkeys stay as they are. Starting a reset again takes another 24 hours.', yes: 'Cancel reset', no: 'Go back', danger: true };
const when = (iso: string): string => `${ukWhen(iso, new Date().toISOString()).replace('Today', 'today')} UK`;
/** Where a reset stands by this device's clock. Only the Worker's clock decides what it accepts. */
const phase = (r: Data['reset']): 'none' | 'waiting' | 'open' => (!r || Date.now() >= Date.parse(r.closes_at) ? 'none' : Date.now() < Date.parse(r.opens_at) ? 'waiting' : 'open');

/** On every screen: a reset that is running, with its Cancel, and what happened to the passkeys in the last 7 days (ADR-018, section 2). */
export function PasskeyNews() {
  const read = useContext(PasskeysRead);
  const [asking, ask] = useState(false);
  const close = useCallback(() => ask(false), []);
  const { change, busy, problem } = useChange(refresh);
  if (read.state !== 'ready') return null;
  const { reset, notices } = read.data;
  const at = phase(reset);
  if (at === 'none' && !notices.length) return null;
  return (
    <section className="keynews" aria-label="Passkeys">
      {reset && at !== 'none' && (
        <>
          <p><b>A passkey reset is running.</b>{at === 'waiting' ? ` From ${when(reset.opens_at)} a new passkey can be made without an old one.` : ` Until ${when(reset.closes_at)} a new passkey can be made in Agents without an old one.`} If you did not start it, cancel it.</p>
          <Action look="danger" busy={busy} offline={read.saved !== null} problem={problem} onClick={() => ask(true)}>Cancel reset</Action>
          {asking && <Confirm ask={CANCEL} onNo={close} onYes={() => { close(); void change('/api/passkeys/reset', { method: 'DELETE' }); }} />}
        </>
      )}
      {notices.map(n => <p key={n.id}>{`${n.text} ${when(n.at)}.`}</p>)}
    </section>
  );
}

type Key = Data['passkeys'][number];
const remove = (k: Key, last: boolean): { title: string; body: string; yes: string; no: string; danger: boolean } => ({
  title: `Remove "${k.name}"?`, yes: 'Remove', no: 'Keep it', danger: true,
  body: `It can no longer confirm an order.${last ? ' It is your last passkey: a new one then takes a reset of 24 hours.' : ''}`,
});

const Manage = ({ data, offline }: { data: Data; offline: boolean }) => {
  const [name, setName] = useState(() => (window.matchMedia('(pointer: coarse)').matches ? 'Phone' : 'Computer'));
  const [going, setGoing] = useState<Key | null>(null);
  const { add, busy, touching, problem } = useAdd(refresh);
  const removing = useChange(refresh);
  const close = useCallback(() => setGoing(null), []);
  const can = data.passkeys.length > 0 || !data.ever || phase(data.reset) === 'open';
  return (
    <div className="keys">
      <p className="sub">An order goes out only after your finger, your face or this device's own code. Set up two devices, so that a lost one needs no reset.</p>
      {data.passkeys.map(k => (
        <div key={k.id} className="key-row"><b>{k.name}</b><span className="sub">{`Added ${ukDay(k.created_at, new Date().toISOString())}`}</span>
          {!data.sample && <button type="button" className="c-coral" aria-label={`Remove ${k.name}`} disabled={offline || removing.busy} onClick={() => setGoing(k)}>Remove</button>}</div>
      ))}
      <Reason offline={false} problem={removing.problem} />
      {data.sample ? <p className="sub">These two are samples. You set up your own when Pentad runs on real data.</p> : can ? (
        <>
          <label className="field slim"><input value={name} maxLength={40} aria-label="Name of this device" onChange={e => setName(e.target.value)} /><Icon name="pencil" size={18} /></label>
          <Action look="outline" busy={busy || !name.trim()} offline={offline} problem={problem} onClick={() => void add(name.trim())}>{data.passkeys.length ? 'Add another passkey' : 'Set up a passkey'}</Action>
          {touching && <p className="foot" role="status">{touching === 'old' ? 'First, a passkey you already have.' : 'Now make the new one.'}</p>}
        </>
      ) : <p className="sub">You have no passkey left. Start the passkey reset on GitHub: it opens after 24 hours.</p>}
      {going && <Confirm ask={remove(going, data.passkeys.length === 1)} onNo={close} onYes={() => { close(); void removing.change(`/api/passkeys/${going.id}`, { method: 'DELETE' }); }} />}
    </div>
  );
};

/** On Agents, under everything the mockup shows, so that nothing in it moves. */
export function PasskeyCard() {
  const read = useContext(PasskeysRead);
  const [shown, show] = useState(false);
  const data = read.state === 'ready' ? read.data : null;
  const count = data?.passkeys.length ?? 0;
  const label = !data ? '' : count ? `${count} set up` : data.ever && phase(data.reset) !== 'open' ? 'None left' : 'Set up';
  return (
    <div className="card settings">
      <div className="set-row"><Icon name="lock" size={22} /><b>Passkeys</b>{data ? <button type="button" className={`set-val ${label === 'None left' ? 'c-coral' : 'c-lime'}`} aria-expanded={shown} onClick={() => show(!shown)}>{label}<Icon name="chevron-down" size={18} /></button> : <span className="set-val sub">{read.state === 'loading' ? '' : 'Could not load'}</span>}</div>
      {data && shown && <Manage data={data} offline={read.state === 'ready' && read.saved !== null} />}
    </div>
  );
}
