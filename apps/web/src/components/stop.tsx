import { useCallback, useEffect, useState } from 'react';
import type { Switched } from '@pentad/shared/schemas';
import { useSwitch } from '../change.ts';
import { Action, Confirm } from './action.tsx';
import { Icon } from './icon.tsx';

export const STOP = { title: 'Stop all trading?', body: 'Open orders are cancelled and no new trade is made. Stop-losses stay in place and can still sell.', yes: 'Stop trading', no: 'Keep trading', danger: true };

const nothing = (): void => { /* this screen's own read has failed: there is nothing to look at again */ };
/** Under the switch's button while its answer is on the way. The button itself always works. */
export const Sending = ({ busy }: { busy: boolean }) => busy && <p className="foot" role="status">Sending. You can tap again.</p>;

/** The way to stop trading when a screen's own answer did not come, which is when it may be needed most. The state is not known here, so it never offers to resume. */
export const StopAll = () => {
  const [asking, ask] = useState(false);
  const [stopped, setStopped] = useState(false);
  const { change, busy, problem } = useSwitch(useCallback((r: Switched) => setStopped(r.switch.on), []), nothing);
  const close = useCallback(() => ask(false), []);
  if (stopped) return <p className="strongline" role="status">Trading is stopped</p>;
  return (
    <>
      <Action look="danger" busy={false} offline={false} problem={problem} onClick={() => ask(true)}><Icon name="octagon" size={22} />Stop all trading</Action><Sending busy={busy} />
      {asking && <Confirm ask={STOP} onNo={close} onYes={() => { close(); void change('/api/switch', { body: { state: 'on' } }); }} />}
    </>
  );
};

const SLOW_MS = 10_000;
/** On Agents while it loads: on a line that hangs there is neither an answer nor a failure, and trading can be stopped all the same. */
export const StopIfSlow = () => {
  const [slow, setSlow] = useState(false);
  useEffect(() => { const timer = setTimeout(() => setSlow(true), SLOW_MS); return () => clearTimeout(timer); }, []);
  return slow && <><p className="plain" role="status">This takes longer than usual.</p><StopAll /></>;
};
