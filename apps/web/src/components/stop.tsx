import { useCallback, useEffect, useLayoutEffect, useState, useSyncExternalStore } from 'react';
import type { Switched } from '@pentad/shared/schemas';
import { refresh } from '../api.ts';
import { useSwitch } from '../change.ts';
import { Action, Confirm } from './action.tsx';
import { Icon } from './icon.tsx';

export const STOP = { title: 'Stop all trading?', body: 'Open orders are cancelled and no new trade is made. Stop-losses stay in place and can still sell.', yes: 'Stop trading', no: 'Keep trading', danger: true };

const nothing = (): void => { /* it says so itself, and what stands on the screen stays */ };
/** Under the switch's button while its answer is on the way. The button itself always works. */
export const Sending = ({ busy }: { busy: boolean }) => busy && <p className="foot" role="status"><i className="ring" />Sending. You can tap again.</p>;

/**
 * The stop that is asked for on a screen without its own answer. `asked`: from the tap on, until it is answered or taken back. `told`: it
 * was not done, and the screen says why; `signed-out` is that, with a "Sign in" of its own. `since`: it was done, by the answer of that time. It is kept here because the screen's file and its
 * answers come whenever they come, and none of them may wipe off what is said about the stop: only the Owner's next tap does, or figures from after it.
 */
type Hold = 'asked' | 'told' | 'signed-out' | { since: string } | null;
let hold: Hold = null;
let opened = 0;
const listeners = new Set<() => void>();
const setHold = (h: Hold): void => { hold = h; for (const l of listeners) l(); };
export const useHold = (): Hold => useSyncExternalStore(l => { listeners.add(l); return () => listeners.delete(l); }, () => hold);
/** Agents is opened: the ten seconds count from here, over its file and its answer together. */
export const agentsOpened = (): void => { opened = Date.now(); };
export const screenLeft = (): void => setHold(null);
/** The Owner has read why it was not done and tries the screen again. */
export const letGo = (): void => { if (hold === 'told' || hold === 'signed-out') setHold(null); };
/** Whether what stands on the screen has to stay: until the stop is done or the Owner has done something about it, and then until the screen's own figures are from after it. `asOf`: of when they are, or null without any. */
export function useStopping(asOf: string | null): boolean {
  const now = useHold(), over = typeof now === 'object' && now !== null && asOf !== null && asOf >= now.since;
  useEffect(() => { if (over) setHold(null); }, [over]);
  return now !== null && !over;
}

/** The way to stop trading when a screen's own answer did not come, which is when it may be needed most. The state is not known here, so it never offers to resume. */
export const StopAll = () => {
  const [asking, ask] = useState(false);
  const [stopped, setStopped] = useState(false);
  const { change, busy, problem, code } = useSwitch(useCallback((r: Switched) => { setStopped(r.switch.on); setHold(r.switch.on ? { since: r.as_of } : null); refresh(); }, []), nothing);
  const close = useCallback(() => ask(false), []);
  // In the same step as the reason is drawn: a tap on "Try again" right after it has to find it.
  useLayoutEffect(() => { if (problem) setHold(code === 'signed_out' ? 'signed-out' : 'told'); }, [problem, code]);
  if (stopped) return <p className="strongline" role="status">Trading is stopped</p>;
  return (
    <>
      <Action look="danger" busy={false} offline={false} problem={problem} onClick={() => { ask(true); setHold('asked'); }}><Icon name="octagon" size={22} />Stop all trading</Action><Sending busy={busy} />
      {code === 'signed_out' && <button type="button" className="btn primary block" onClick={() => window.location.reload()}>Sign in</button>}
      {asking && <Confirm ask={STOP} onNo={() => { close(); if (!busy) setHold(null); }} onYes={() => { close(); void change('/api/switch', { body: { state: 'on' } }); }} />}
    </>
  );
};

const SLOW_MS = 10_000;
/** On Agents while it loads: on a line that hangs there is neither an answer nor a failure, and trading can be stopped all the same. */
export const StopIfSlow = () => {
  const now = useHold();
  const [left] = useState(() => Math.max(0, opened + SLOW_MS - Date.now()));
  const [slow, setSlow] = useState(left === 0);
  useEffect(() => { const timer = setTimeout(() => setSlow(true), left); return () => clearTimeout(timer); }, [left]);
  if (typeof now === 'object' && now !== null) return <p className="strongline" role="status">Trading is stopped</p>;
  return slow && <><p className="plain" role="status">This takes longer than usual.</p><StopAll /></>;
};
