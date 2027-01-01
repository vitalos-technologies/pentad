import { useCallback, useEffect, useState } from 'react';
import type { PushDevices } from '@pentad/shared/schemas';
import { ukDay } from '@pentad/core/format';
import { refresh, useApi } from '../api.ts';
import { useChange } from '../change.ts';
import { ownMark } from '../push.ts';
import { apiPath } from '../routes.ts';
import { Confirm, Reason } from './action.tsx';
import { Icon } from './icon.tsx';
import { Heading, LinkRow } from './parts.tsx';
import { Changed } from './screen.tsx';

const ids = (d: PushDevices): unknown => (d.devices.length ? d.devices.map(x => x.id) : null);
/** Who gets the notifications, each with its Remove. On the sample nothing is shown, as in the mockup. A phone that gets none says so, and leads to the switch. */
export function Devices({ offline }: { offline: boolean }) {
  const [read, , changed] = useApi<PushDevices>('/api/push/devices', { about: ids });
  /** Undefined until it is known. */
  const [mine, setMine] = useState<string | null | undefined>(undefined);
  const [asking, ask] = useState<PushDevices['devices'][number] | null>(null);
  const [going, setGoing] = useState('');
  const close = useCallback(() => ask(null), []);
  const { change, busy, problem } = useChange(refresh);
  useEffect(() => { let here = true; void ownMark().then(m => { if (here) setMine(m); }).catch(() => { if (here) setMine(null); }); return () => { here = false; }; }, []);
  if (read.state !== 'ready' || read.data.sample) return null;
  const { devices, as_of } = read.data, off = mine !== undefined && !devices.some(d => d.mark === mine) && <LinkRow to="/agents#alerts" icon="bell" label="Phone messages are off here" look="tallrow" />;
  if (!devices.length) return off;
  return (
    <>
      {off}
      <Heading>Devices</Heading>
      {changed && <Changed load={changed} />}
      <div className="card settings">
        {devices.map(d => (
          <div className="set-row" key={d.id}>
            <Icon name="bell" size={22} /><b>{d.mark === mine ? 'This device' : d.name}</b>
            <span className="muted">{`Added ${ukDay(d.added_at, as_of)}`}</span>
            <button type="button" className="set-val c-coral" aria-label={`Remove ${d.mark === mine ? 'this device' : d.name}, added ${ukDay(d.added_at, as_of)}`} disabled={busy || offline} aria-busy={(busy && going === d.id) || undefined} onClick={() => ask(d)}>Remove</button>
          </div>
        ))}
      </div>
      <Reason offline={offline} problem={problem} />
      {asking && <Confirm ask={{ title: 'Remove this device?', body: `${asking.mark === mine ? 'This device' : asking.name} gets no more notifications, not even about safety. ${devices.length > 1 ? 'It is told, and so are your other devices.' : 'It is told. No device will get safety notices then.'}`, yes: 'Remove', no: 'Go back', danger: true }} onNo={close} onYes={() => { close(); setGoing(asking.id); void change(apiPath('push/devices', asking.id), { method: 'DELETE' }); }} />}
    </>
  );
}
