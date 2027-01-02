import { useCallback, useState } from 'react';
import type { IntelAlertChange, IntelAlerts } from '@pentad/shared/schemas';
import { ALERT_NAMES, ALERT_WORDS, LEVEL_WORDS } from '@pentad/shared/intel-words';
import { useApi } from '../api.ts';
import { useChange } from '../change.ts';
import { Reason } from './action.tsx';
import { Pick } from './parts.tsx';
import { Failed } from './screen.tsx';

type Kind = IntelAlerts['kinds'][number];
const HOURS = Object.fromEntries(Array.from({ length: 24 }, (_, h) => { const at = `${String(h).padStart(2, '0')}:00`; return [at, at]; }));
const FROM = Object.fromEntries(Object.entries(LEVEL_WORDS).map(([level, word]) => [level, `From ${word.toLowerCase()}`])) as typeof LEVEL_WORDS;
const QUIET = { begins: '22:00', ends: '07:00' };

/** What Intelligence may tell this Owner about (INT-061): each kind on or off, from which level, for which names, and the hours in which it says nothing. */
export function IntelAlertSettings({ offline }: { offline: boolean }) {
  const [got, retry] = useApi<IntelAlerts>('/api/intelligence/alerts'), [saved, keep] = useState<IntelAlerts | null>(null);
  const { change, busy, problem } = useChange(useCallback((a: IntelAlerts) => { keep(a); }, []));
  const [sent, send] = useState<string | null>(null);
  if (got.state === 'loading') return <div className="plain" aria-busy="true"><span className="ring" />Loading</div>;
  if (got.state === 'no-data') return <p className="plain" role="status">There is no real data here yet.</p>;
  if (got.state !== 'ready') return <Failed retry={retry} what="The alerts" />;
  const now = saved && saved.as_of >= got.data.as_of ? saved : got.data, off = busy || offline || got.saved !== null;
  const put = (what: string, body: IntelAlertChange): void => { send(what); void change('/api/intelligence/alerts', { method: 'PUT', body }); };
  return (
    <>
      {!now.sending && <p className="plain">None is sent yet. Your choices are kept.</p>}
      <ul className="card settings ia">{now.kinds.map(k => {
        const set = (over: Partial<Kind>): void => put(k.kind, { ...k, ...over });
        return (
          <li key={k.kind}>
            <div className="set-row"><b id={`ia-${k.kind}`}>{ALERT_WORDS[k.kind]}</b><button type="button" className="toggle" role="switch" aria-checked={k.on} aria-labelledby={`ia-${k.kind}`} disabled={off} aria-busy={(busy && sent === k.kind) || undefined} onClick={() => set({ on: !k.on })}><i /></button></div>
            {k.on && <div className="ia-how"><Pick label={`${ALERT_WORDS[k.kind]}: from which level`} options={FROM} value={k.level} onChange={level => set({ level })} />{k.kind !== 'source' && <Pick label={`${ALERT_WORDS[k.kind]}: for which stocks`} options={ALERT_NAMES} value={k.names} onChange={names => set({ names })} />}</div>}
          </li>
        );
      })}</ul>
      <div className="card settings"><div className="set-row"><b id="ia-quiet">Quiet hours</b><button type="button" className="toggle" role="switch" aria-checked={now.quiet !== null} aria-labelledby="ia-quiet" disabled={off} aria-busy={(busy && sent === 'quiet') || undefined} onClick={() => put('quiet', { quiet: now.quiet ? null : QUIET })}><i /></button></div>
        {now.quiet && <div className="ia-how"><Pick label="Quiet from" options={{ ...HOURS, [now.quiet.begins]: now.quiet.begins }} value={now.quiet.begins} onChange={begins => put('quiet', { quiet: { ...now.quiet!, begins } })} /><span>to</span><Pick label="Quiet until" options={{ ...HOURS, [now.quiet.ends]: now.quiet.ends }} value={now.quiet.ends} onChange={ends => put('quiet', { quiet: { ...now.quiet!, ends } })} /><span className="muted">UK time</span></div>}
      </div>
      <Reason offline={offline} problem={problem} />
    </>
  );
}
