import { useCallback, useState } from 'react';
import type { Agents, PushState } from '@pentad/shared/schemas';
import { refresh } from '../api.ts';
import { useChange } from '../change.ts';
import { usePhone } from '../push.ts';
import { Reason } from './action.tsx';
import { Icon } from './icon.tsx';

/** This phone: whether Pentad is on its home screen, and whether it gets the proposals. On Agents, where Settings leads to it, and on Notification preferences without its first row. */
export function PhoneCard({ device, since, sample, offline, home = true }: { device: Agents['device']; since: string; sample: boolean; offline: boolean; home?: boolean }) {
  const [stored, setStored] = useState<{ since: string; on: boolean } | null>(null);
  const alerts = stored?.since === since ? stored.on : device.proposal_alerts;
  const [how, showHow] = useState(false);
  const push = useChange(useCallback((r: PushState) => { setStored({ since, on: r.proposal_alerts }); refresh(); }, [since]));
  const phone = usePhone(sample);
  const [asked, setAsked] = useState<{ busy: boolean; problem: string | null }>({ busy: false, problem: null });
  const alertsOn = async (): Promise<void> => {
    setAsked({ busy: true, problem: null });
    const got = await phone.join();
    setAsked({ busy: false, problem: typeof got === 'string' ? got : null });
    if (typeof got === 'string') return;
    const sent = await push.change('/api/push/subscribe', got ? { body: got } : {});
    if (got) phone.settle(got, sent.ok);
  };
  const alertsOff = (): void => { setAsked({ busy: false, problem: null }); void push.change('/api/push/subscribe', { method: 'DELETE' }); };
  const alertsBusy = push.busy || asked.busy || offline;
  const installed = device.installed ?? window.matchMedia('(display-mode: standalone)').matches;
  return (
    <>
      <div className="card settings">
        {home && <div className="set-row"><Icon name="smartphone" size={22} /><b>Home screen</b>{installed ? <span className="set-val c-mint"><Icon name="check" size={18} weight={2.6} />Installed</span> : <button type="button" className="set-val c-lime" aria-expanded={how} onClick={() => showHow(!how)}>How to install</button>}</div>}
        {how && <p className="sub how">On an iPhone: Share, then Add to Home Screen. On Android: the browser menu, Install and create shortcut, then Install.</p>}
        <div className="set-row"><Icon name="bell" size={22} /><b id="alerts">Proposal alerts</b><button type="button" className="toggle" role="switch" aria-checked={alerts} aria-labelledby="alerts" disabled={alertsBusy || (!alerts && !phone.ready)} aria-busy={push.busy || asked.busy || undefined} onClick={() => { if (alerts) alertsOff(); else void alertsOn(); }}><i /></button></div>
        {alerts && phone.here === false && <div className="set-row"><span className="sub">{phone.unsure ? 'Not checked on this phone' : 'Not on this phone'}</span><button type="button" className="set-val c-lime" disabled={alertsBusy} aria-busy={push.busy || asked.busy || undefined} onClick={() => void alertsOn()}>Turn on here</button></div>}
      </div>
      <Reason offline={false} problem={asked.problem ?? push.problem} />
    </>
  );
}
