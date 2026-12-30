import { useCallback, useState } from 'react';
import type { NoticeChange, NoticeGroup, NoticeSettings as Data } from '@pentad/shared/schemas';
import { useChange } from '../change.ts';
import { Reason } from '../components/action.tsx';
import { Devices } from '../components/devices.tsx';
import { Icon } from '../components/icon.tsx';
import { Heading, LinkRow, Pick } from '../components/parts.tsx';
import { Screen, Skeleton } from '../components/screen.tsx';
import { usePhone } from '../push.ts';

const GROUPS: readonly (readonly [id: NoticeGroup, name: string, what: string])[] = [
  ['proposals', 'Proposals', 'One is ready, or the limits blocked one'],
  ['evening', 'The evening run', 'It is complete, or a price moved so much that it is left out'],
  ['names', 'List of names', 'A first list, one that was not renewed, a name that ended'],
  ['alerts', 'Price alerts', 'A price you set was crossed'],
  ['reminders', 'Reminders', 'An event you asked to be reminded of'],
];
const SAFETY = ['Trading stops, or is on again', 'A holding without a working stop-loss', 'Your account does not match Pentad\'s records', 'Passkeys, the recovery code and new devices'];
/** Safety too, and never held back; but like the proposals they go out only while "Proposal alerts" is on (storage/push.ts). */
const WITH_ALERTS = ['An order filled or ended, and a stop-loss sold', 'Something of the evening run went wrong'];
const Always = ({ all }: { all: readonly string[] }) => <ul className="always">{all.map(s => <li key={s}><Icon name="shield-check" size={18} />{s}</li>)}</ul>;
/** Each end of the quiet hours, with its name and the other end. */
const ENDS = { from: ['From', 'to'], to: ['Until', 'from'] } as const;
const USUAL = { from: '22:00', to: '07:00' };
const HALVES = Object.fromEntries(Array.from({ length: 48 }, (_, k) => { const t = `${String(k >> 1).padStart(2, '0')}:${k % 2 ? '30' : '00'}`; return [t, t]; })) as Record<string, string>;

const Row = ({ id, name, what, on, off, onTap }: { id: string; name: string; what: string; on: boolean; off: boolean; onTap: () => void }) => (
  <div className="set-row noticeset"><div className="row-main"><b id={id}>{name}</b><div className="sub">{what}</div></div><button type="button" className="toggle" role="switch" aria-checked={on} aria-labelledby={id} disabled={off} onClick={onTap}><i /></button></div>
);

const Ready = ({ data, offline }: { data: Data; offline: boolean }) => {
  // What was answered last: the switch moves when the Worker has kept it, never before.
  const [answered, setAnswered] = useState<{ on: Data; now: Data } | null>(null), now = answered?.on === data ? answered.now : data;
  const { change, busy, problem } = useChange(useCallback((a: Data) => setAnswered({ on: data, now: a }), [data]));
  const save = (over: Partial<NoticeChange>): void => void change('/api/notification-settings', { method: 'PUT', body: { muted: now.muted, quiet: now.quiet, ...over } satisfies NoticeChange });
  const phone = usePhone(data.sample), off = busy || offline;
  /** With "Proposal alerts" off, these three go to no phone, so they never read as on. */
  const held = (g: NoticeGroup): boolean => !now.proposal_alerts && g !== 'alerts' && g !== 'reminders';
  const { quiet } = now;
  return (
    <>
      {now.devices === 0 ? <p className="plain c-amber">No device gets notifications yet. Turn on "Proposal alerts" on Agents, on the phone that should get them.</p>
        : <>{phone.here === false && <p className="plain c-amber">This phone does not get them. Turn it on here on Agents.</p>}
          {!now.proposal_alerts && <p className="plain c-amber">"Proposal alerts" is off on Agents, so the first three below go to no phone.</p>}</>}
      <Heading>What may wait</Heading>
      <p className="plain">Turned off, it stands in the app only.</p>
      <div className="card settings">{GROUPS.map(([id, name, what]) => <Row key={id} id={`n-${id}`} name={name} what={what} on={now.devices > 0 && !held(id) && !now.muted.includes(id)} off={off || now.devices === 0 || held(id)} onTap={() => save({ muted: now.muted.includes(id) ? now.muted.filter(g => g !== id) : [...now.muted, id] })} />)}</div>
      <Heading>Quiet hours</Heading>
      <div className="card settings">
        <Row id="n-quiet" name="Quiet hours" what="What is above waits until they end, and comes then if you have not read it" on={quiet !== null} off={off} onTap={() => save({ quiet: quiet ? null : USUAL })} />
        {quiet && (Object.keys(ENDS) as (keyof typeof ENDS)[]).map(end => (
          <div key={end} className="set-row noticeset"><b>{ENDS[end][0]}</b><Pick label={`Quiet ${ENDS[end][0].toLowerCase()}, UK time`} options={{ ...HALVES, [quiet[end]]: quiet[end] }} value={quiet[end]} onChange={t => { if (!off && t !== quiet[ENDS[end][1]]) save({ quiet: { ...quiet, [end]: t } }); }} /><span className="muted">UK</span></div>
        ))}
      </div>
      <Reason offline={offline} problem={problem} />
      <Heading>Always sent</Heading>
      <p className="plain">These come at any hour, also in the quiet hours. They can't be turned off.</p>
      <Always all={SAFETY} />
      <p className="plain">{now.proposal_alerts ? 'As long as "Proposal alerts" is on, so do these:' : '"Proposal alerts" is off, so these stand in the app only:'}</p>
      <Always all={WITH_ALERTS} />
      <Devices offline={offline} />
      <LinkRow to="/agents" icon="bell" label="Proposal alerts on Agents" />
    </>
  );
};

/** Screen 42 (APP-242). */
export const NoticeSettings = () => (
  <Screen<Data> id="42-notification-preferences" path="/api/notification-settings" back={{ label: 'Notifications', to: '/notifications' }} title={{ text: 'Notification preferences', look: 'compact' }} loading={<Skeleton blocks={[[25, 18], [17, 12], [300, 9], [25, 18], [170, 9], [25, 18], [34, 12], [120, 10], [17, 14], [60, 10], [43, 14]]} />}>
    {(data, offline) => <Ready data={data} offline={offline} />}
  </Screen>
);
