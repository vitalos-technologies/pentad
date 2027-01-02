import { createContext, useCallback, useContext, useRef, useState } from 'react';
import type { NewCode, Passkeys as Data } from '@pentad/shared/schemas';
import { ukDay, ukWhen } from '@pentad/core/format';
import { refresh, type Loaded } from '../api.ts';
import { useChange } from '../change.ts';
import { useAdd, useNewCode } from '../passkey.ts';
import { showCode, useCode } from '../recovery.ts';
import { Action, Confirm, Reason, onEnter } from './action.tsx';
import { Icon } from './icon.tsx';
import { Short } from './short.tsx';
import { apiPath } from '../routes.ts';

/** Read once for every screen (app.tsx). */
export const PasskeysRead = createContext<Loaded<Data>>({ state: 'loading' });

const CANCEL = { title: 'Cancel the passkey reset?', body: 'Your passkeys and your recovery code stay as they are. Starting a reset again takes another 24 hours.', yes: 'Cancel reset', no: 'Go back', danger: true };
const when = (iso: string): string => `${ukWhen(iso, new Date().toISOString()).replace('Today', 'today')} UK`;
const told = (n: Data['notices'][number]): string => `${n.text} ${ukWhen(n.at, new Date().toISOString())} UK.`;
/** Where a reset stands by this device's clock. Only the Worker's clock decides what it accepts. */
const phase = (r: Data['reset']): 'none' | 'waiting' | 'open' => (!r || Date.now() >= Date.parse(r.closes_at) ? 'none' : Date.now() < Date.parse(r.opens_at) ? 'waiting' : 'open');

/** On every screen: a reset that is running, with its Cancel, and that there is no recovery code (ADR-018, section 2). They stay until they are dealt with; what has only happened pops up once (heads-up.tsx). */
export function PasskeyNews() {
  const read = useContext(PasskeysRead);
  const [asking, ask] = useState(false);
  const shown = useCode() !== null;
  const close = useCallback(() => ask(false), []);
  const { change, busy, problem } = useChange(refresh);
  if (read.state === 'loading' || read.state === 'signed-out') return null;
  if (read.state !== 'ready') return <section className="keynews" aria-label="Passkeys"><p>Passkeys could not be checked.</p></section>;
  const { reset, ever, code } = read.data;
  const at = phase(reset), none = read.data.standing === 'ok' && read.data.passkeys.length > 0 && ever && !code && !shown; // the new one stands on the screen, to be typed back
  if (at === 'none' && !none) return null;
  return (
    <section className="keynews" aria-label="Passkeys">
      {reset && at !== 'none' && (
        <>
          <Short look="loud" line={at === 'waiting' ? 'A passkey reset is running. Not you? Cancel it.' : `A new passkey can be made until ${when(reset.closes_at)}. Not you? Cancel the reset.`} more={<p>{at === 'waiting' ? `From ${when(reset.opens_at)} a new passkey can be made with the recovery code.` : 'It is made in Agents, with the recovery code.'} Your passkeys work as before.</p>} />
          <Action look="danger" busy={busy} offline={read.saved !== null} problem={problem} onClick={() => ask(true)}>Cancel reset</Action>
          {asking && <Confirm ask={CANCEL} onNo={close} onYes={() => { close(); void change('/api/passkeys/reset', { method: 'DELETE' }); }} />}
        </>
      )}
      {none && <Short look="loud" line="You have no recovery code." more={<p>Without one, losing every device locks you out. Make one in Agents, under Passkeys.</p>} />}
    </section>
  );
}

/**
 * What happened to the passkeys in the last 7 days, on Agents without a tap. It cannot be put away: somebody else's hand would do that first. Any of
 * them may be the trace of a stranger, so the newest of each kind is in sight and none pushes another away. They come newest first.
 */
const Happened = ({ notices }: { notices: Data['notices'] }) => {
  const seen = notices.filter((n, k) => notices.findIndex(o => o.kind === n.kind) === k), rest = notices.filter(n => !seen.includes(n));
  return seen.length === 0 ? null : (
    <div className="key-news">
      {seen.map((n, k) => { const last = k === seen.length - 1 && rest.length > 0; return <Short key={n.id} line={`${told(n)}${last ? ` And ${rest.length} more.` : ''}`} more={last && rest.map(r => <p key={r.id}>{told(r)}</p>)} />; })}
    </div>
  );
};

const CodeField = ({ value, onChange, label, enter }: { value: string; onChange: (v: string) => void; label: string; enter: (() => void) | false }) => (
  <label className="field slim"><input value={value} maxLength={80} aria-label={label} placeholder={label} autoComplete="off" autoCapitalize="characters" autoCorrect="off" spellCheck={false} enterKeyHint="go" onKeyDown={onEnter(enter)} onChange={e => onChange(e.target.value)} /></label>
);

/** Covers the code while the app is away, for the picture that the app switcher keeps. Straight on the element: a redraw could come too late. */
function useCovered(): (e: HTMLElement | null) => (() => void) | undefined {
  return useCallback((e: HTMLElement | null) => {
    if (!e) return undefined;
    const look = (): void => { e.style.visibility = document.visibilityState === 'visible' ? '' : 'hidden'; };
    const away = (): void => { e.style.visibility = 'hidden'; };
    look();
    window.addEventListener('blur', away); window.addEventListener('pagehide', away);
    // A tap means that he is back, should the browser not say so.
    window.addEventListener('focus', look); window.addEventListener('pointerdown', look); document.addEventListener('visibilitychange', look);
    return () => {
      window.removeEventListener('blur', away); window.removeEventListener('pagehide', away);
      window.removeEventListener('focus', look); window.removeEventListener('pointerdown', look); document.removeEventListener('visibilitychange', look);
    };
  }, []);
}

const copy = async (text: string): Promise<boolean> => { try { await navigator.clipboard.writeText(text); return true; } catch { return false; } };
/** A small text file, made on the device: the code goes to no server for it. It does not say what the code is for. */
function download(code: string): void {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([`Recovery code\n\n${code}\n`], { type: 'text/plain' }));
  a.download = 'recovery-code.txt';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
}

/** The new code, until it is typed back or the Owner leaves the screen. Pentad keeps it nowhere. */
const NewCodePanel = ({ offline, onKept }: { offline: boolean; onKept: () => void }) => {
  const now = useCode();
  const [typed, type] = useState('');
  const [doubt, setDoubt] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);
  const copied = useRef(false);
  const covered = useCovered();
  // The old code is thrown away on the strength of "works", so only an answer that says so counts.
  const { change, busy, problem } = useChange(useCallback((a: Data) => { if (a.code) { if (copied.current) void copy(''); showCode(null); onKept(); refresh(); } else setDoubt(true); }, [onKept]));
  if (!now) return null;
  const confirm = (): void => { setDoubt(false); void change('/api/passkeys/code/confirm', { body: { code: typed.trim() } }); };
  return (
    <section className="newcode" aria-label="Your recovery code">
      <p><b>Your recovery code</b></p>
      <p className="recovery" ref={covered}>{now.code}</p>
      <Short line="Save it. It is shown only now." more={<><p>Keep it in a password manager or on paper, where you can get at it without this device. Don’t keep it in the same account as your email.</p><p>If you ever lose every device, you sign in, type this code, and 24 hours later you can make a new passkey.</p></>} />
      <div className="btn-row">
        <button type="button" className="btn outline" onClick={() => void copy(now.code).then(ok => { copied.current = ok; setSaved(ok ? 'Copied. Paste it into a password manager, not into email or notes. Your clipboard may keep it for a while.' : 'This device did not let Pentad copy it.'); })}><Icon name="copy" size={18} />Copy</button>
        <button type="button" className="btn outline" onClick={() => { download(now.code); setSaved('Saved as recovery-code.txt. Move it out of reach of your email account.'); }}><Icon name="download" size={18} />Download</button>
      </div>
      <p className="sub" role="status">{saved}</p>
      <CodeField label="Type or paste the code back" value={typed} onChange={type} enter={!busy && !offline && typed.trim() !== '' && confirm} />
      <Action look="primary" busy={busy} off={!typed.trim()} offline={offline} problem={problem ?? (doubt ? 'Pentad could not confirm the new code. Keep any old code and tap again.' : null)} onClick={confirm}>I have saved it</Action>
      {now.had && <p className="sub">The code you had before works until then.</p>}
    </section>
  );
};

const RESTORED = 'Pentad came back from a backup, so no recovery code from before counts either. Your stop-losses at Alpaca work. The way back is in the runbook, under "No passkey left, and no recovery code", and takes a day. When you have the new recovery code from it, start the reset here.';

type Key = Data['passkeys'][number];
const remove = (k: Key, last: boolean): { title: string; body: string; yes: string; no: string; danger: boolean } => ({
  title: `Remove "${k.name}"?`, yes: 'Remove', no: 'Keep it', danger: true,
  body: `It can no longer confirm an order.${last ? ' It is your last passkey: without one, no order is confirmed and trading is not resumed.' : ''}`,
});

const Manage = ({ data, offline }: { data: Data; offline: boolean }) => {
  const [name, setName] = useState(() => (window.matchMedia('(pointer: coarse)').matches ? 'Phone' : 'Computer'));
  const [going, setGoing] = useState<Key | null>(null), [gone, setGone] = useState('');
  const [note, setNote] = useState<string | null>(null);
  const [typed, type] = useState('');
  const [lost, showLost] = useState(false);
  const came = useCallback((a: NewCode): void => {
    showCode({ code: a.new_code, had: data.code });
    refresh();
  }, [data.code]);
  const missed = useCallback(() => { setNote('The recovery code did not arrive. If the new passkey is in the list, make a new code.'); refresh(); }, []);
  const { add, busy, touching, problem } = useAdd(came, missed);
  const renew = useNewCode(came);
  const starting = useChange(useCallback(() => { type(''); showLost(false); refresh(); }, []));
  const removing = useChange(refresh);
  const close = useCallback(() => setGoing(null), []);
  const at = phase(data.reset), has = data.passkeys.length > 0;
  const can = has || !data.ever || at === 'open';
  const addOff = busy || !name.trim() || (data.ever && !has && !typed.trim()), addNow = (): void => { void add(name.trim(), (at === 'open' && typed.trim()) || null); };
  const startOff = starting.busy || !typed.trim(), start = (): void => { void starting.change('/api/passkeys/reset', { body: { code: typed.trim() } }); };
  if (data.standing === 'unknown') return <div className="keys"><Short line="Pentad cannot check your passkeys now. Stop works." more={<p>Until it can, none of them works here: you can’t confirm an order or resume trading. Your stop-losses at Alpaca still work. Try again later.</p>} /></div>;
  return (
    <div className="keys">
      <Short line="Set up two devices, in case one is lost." more={<p>A passkey is your finger, your face or this device&rsquo;s own code. You need it to confirm an order and to resume trading.</p>} />
      {data.passkeys.map(k => (
        <div key={k.id} className="key-row"><b>{k.name}</b><span className="sub">{`Added ${ukDay(k.created_at, new Date().toISOString())}`}</span>
          {!data.sample && <button type="button" className="c-coral" aria-label={`Remove ${k.name}`} disabled={offline || removing.busy} aria-busy={(removing.busy && gone === k.id) || undefined} onClick={() => { setGoing(k); setGone(k.id); }}>Remove</button>}</div>
      ))}
      <Reason offline={false} problem={removing.problem} />
      {data.sample ? <Short line="These two are samples." more={<p>You set up your own when Pentad runs on real data.</p>} /> : can ? (
        <>
          <label className="field slim"><input value={name} maxLength={40} aria-label="Name of this device" enterKeyHint="go" onKeyDown={onEnter(!addOff && !offline && addNow)} onChange={e => setName(e.target.value)} /><Icon name="pencil" size={18} /></label>
          {at === 'open' && <CodeField label={has ? 'Recovery code, if you have no other passkey' : 'Recovery code'} value={typed} onChange={type} enter={!addOff && !offline && addNow} />}
          <Action look="outline" busy={busy} off={addOff} offline={offline} problem={problem} onClick={addNow}>{has ? 'Add another passkey' : 'Set up a passkey'}</Action>
          {touching && <p className="foot" role="status">{touching === 'old' ? 'First, a passkey you already have.' : 'Now make the new one.'}</p>}
        </>
      ) : <Short line={data.standing === 'restored' ? 'No passkey from before counts any more. Stop works.' : 'You have no passkey left.'} more={<p>{data.standing === 'restored' ? RESTORED : 'Signing in alone cannot make a new one.'}</p>} />}
      {note && <p className="sub" role="status">{note}</p>}
      {!data.sample && has && (
        <>
          <Short line={data.code ? 'You have a recovery code.' : 'You have no recovery code yet.'} more={data.code && <p>If it is lost, make a new one.</p>} />
          <Action look="outline" busy={renew.busy} offline={offline} problem={renew.problem} onClick={() => void renew.ask()}>New recovery code</Action>
          {renew.touching && <p className="foot" role="status">Use your passkey.</p>}
        </>
      )}
      {!data.sample && data.ever && at === 'none' && (
        <>
          <button type="button" className="hit words muted" aria-expanded={lost} onClick={() => showLost(!lost)}>Lost every device?</button>
          {lost && (
            <>
              <Short line="A reset takes 24 hours." more={<p>Type your recovery code to start it. 24 hours later you can make a new passkey here, and you have 24 hours to do so. Until then you can still stop all trading, and you can sell in Alpaca&rsquo;s own app.</p>} />
              <CodeField label="Recovery code" value={typed} onChange={type} enter={!startOff && !offline && start} />
              <Action look="outline" busy={starting.busy} off={startOff} offline={offline} problem={starting.problem} onClick={start}>Start the reset</Action>
            </>
          )}
        </>
      )}
      {going && <Confirm ask={remove(going, data.passkeys.length === 1)} onNo={close} onYes={() => { close(); void removing.change(apiPath('passkeys', going.id), { method: 'DELETE' }); }} />}
    </div>
  );
};

/** On Agents, under everything the mockup shows, so that nothing in it moves. */
export function PasskeyCard() {
  const read = useContext(PasskeysRead);
  const [shown, show] = useState(false);
  const [kept, setKept] = useState(false);
  const code = useCode();
  const data = read.state === 'ready' ? read.data : null;
  const count = data?.passkeys.length ?? 0;
  const label = !data ? '' : count && data.standing !== 'unknown' ? `${count} set up` : data.standing === 'unknown' ? 'Cannot check' : data.standing === 'restored' ? 'None counts' : data.ever ? 'None left' : 'Set up';
  return (
    <div className="card settings">
      <div className="set-row"><Icon name="lock" size={22} /><b>Passkeys</b>{data ? <button type="button" className={`set-val ${/^(None|Cannot)/.test(label) ? 'c-coral' : 'c-lime'}`} aria-expanded={shown} onClick={() => show(!shown)}>{label}<Icon name="chevron-down" size={18} /></button> : <span className="set-val sub">{read.state === 'loading' ? '' : 'Could not load'}</span>}</div>
      {data && <Happened notices={data.notices} />}
      {code ? <div className="keys"><NewCodePanel offline={read.state === 'ready' && read.saved !== null} onKept={() => setKept(true)} /></div> : (
        <>
          {kept && <p className="sub how" role="status">Your new recovery code works. Any code you had before does not.</p>}
          {data && shown && <Manage data={data} offline={read.state === 'ready' && read.saved !== null} />}
        </>
      )}
    </div>
  );
}
