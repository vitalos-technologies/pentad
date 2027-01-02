import { useCallback, useState } from 'react';
import type { NoticeChange, NoticeGroup, NoticeSettings as Data } from '@pentad/shared/schemas';
import { useChange } from '../change.ts';
import { Reason } from '../components/action.tsx';
import { Devices } from '../components/devices.tsx';
import { Icon } from '../components/icon.tsx';
import { Heading, Pick } from '../components/parts.tsx';
import { PhoneCard } from '../components/phone.tsx';
import { Screen, Skeleton } from '../components/screen.tsx';
import { More, Short } from '../components/short.tsx';

const GROUPS: readonly (readonly [id: NoticeGroup, name: string, what: string])[] = [
  ['proposals', 'Proposals', 'One is ready or ends soon, or the limits blocked one'],
  ['evening', 'The evening run', 'It is complete'],
  ['names', 'List of stocks', 'A first list, or the monthly change of stocks and coins'],
  ['alerts', 'Price alerts', 'A price you set was crossed'],
  ['reminders', 'Reminders', 'An event you asked to be reminded of'],
];
const SAFETY = ['Trading stops, or is on again', 'Your limits were changed', 'A stop-loss sold, or is back in place', 'A holding without a working stop-loss', 'Your account does not match Pentad\'s records', 'An order that ended, or a sale that has to wait', 'The evening run was not whole, or did not happen', 'A price moved so much that it is left out, or a name ended', 'Passkeys, the recovery code and new devices'];
/** Never held back, but like the proposals only while "Proposal alerts" is on. */
const WITH_ALERTS = ['An order filled'];
const Always = ({ all }: { all: readonly string[] }) => <ul className="always">{all.map(s => <li key={s}><Icon name="shield-check" size={18} />{s}</li>)}</ul>;
const ENDS = { from: 'From', to: 'Until' } as const;
const USUAL = { from: '22:00', to: '07:00' };
const HALVES = Object.fromEntries(Array.from({ length: 48 }, (_, k) => { const t = `${String(k >> 1).padStart(2, '0')}:${k % 2 ? '30' : '00'}`; return [t, t]; })) as Record<string, string>;

const Row = ({ id, name, on, off, onTap }: { id: string; name: string; on: boolean; off: boolean; onTap: () => void }) => (
  <div className="set-row noticeset"><b id={id}>{name}</b><button type="button" className="toggle" role="switch" aria-checked={on} aria-labelledby={id} disabled={off} onClick={onTap}><i /></button></div>
);

const Ready = ({ data, offline }: { data: Data; offline: boolean }) => {
  // What was answered last: the switch moves when the Worker has kept it, never before.
  const [answered, setAnswered] = useState<{ on: Data; now: Data } | null>(null), now = answered?.on === data ? answered.now : data;
  const { change, busy, problem } = useChange(useCallback((a: Data) => setAnswered({ on: data, now: a }), [data]));
  // Only what changes is sent: a group that is turned off must not choose quiet hours along with it. The sample keeps nothing, so it is told all.
  const save = (over: Partial<NoticeChange>): void => void change('/api/notification-settings', { method: 'PUT', body: { ...(data.sample && { muted: now.muted, quiet: now.quiet }), ...over } satisfies NoticeChange });
  const off = busy || offline;
  /** With "Proposal alerts" off, these three go to no phone, so they never read as on. */
  const held = (g: NoticeGroup): boolean => !now.proposal_alerts && g !== 'alerts' && g !== 'reminders';
  const { quiet } = now;
  return (
    <>
      <PhoneCard device={{ installed: null, proposal_alerts: now.proposal_alerts }} since={data.as_of} sample={data.sample} offline={offline} home={false} />
      {now.devices === 0 ? <Short look="c-amber" line="No device gets them yet" more={<p>Turn on &ldquo;Proposal alerts&rdquo; on the phone that should.</p>} />
        : !now.proposal_alerts && <Short look="c-amber" line="The first three stay off with it" more={<p>Proposals, the evening run and the list of stocks go to no phone while &ldquo;Proposal alerts&rdquo; is off.</p>} />}
      <Heading beside={<More about="what may wait"><p>Turned off, it stands in the app only. Turned on again, what is new since yesterday and not read comes too.</p><ul>{GROUPS.map(([id, name, what]) => <li key={id}><b>{name}:</b> {what}</li>)}</ul></More>}>What may wait</Heading>
      <div className="card settings">{GROUPS.map(([id, name]) => <Row key={id} id={`n-${id}`} name={name} on={now.devices > 0 && !held(id) && !now.muted.includes(id)} off={off || now.devices === 0 || held(id)} onTap={() => save({ muted: now.muted.includes(id) ? now.muted.filter(g => g !== id) : [...now.muted, id] })} />)}</div>
      <Heading beside={<More about="quiet hours"><p>What is above waits until they end, and comes then if you have not read it. A proposal that is over by then is left out, and so is a reminder of yesterday. Hours that cover the evening also hold back the word that a proposal is about to end.</p><p>Intelligence is quiet in the same hours. What it tells then stands in the app only, unless it is critical for something you hold.</p></More>}>At night</Heading>
      <div className="card settings">
        <Row id="n-quiet" name="Quiet hours" on={quiet !== null} off={off} onTap={() => save({ quiet: quiet ? null : USUAL })} />
        {quiet && (Object.keys(ENDS) as (keyof typeof ENDS)[]).map(end => (
          <div key={end} className="set-row noticeset"><b>{ENDS[end]}</b><Pick label={`Quiet ${ENDS[end].toLowerCase()}, UK time`} options={{ ...HALVES, [quiet[end]]: quiet[end] }} value={quiet[end]} onChange={t => { const next = { ...quiet, [end]: t }; if (!off && next.from !== next.to) save({ quiet: next }); }} /><span className="muted">UK</span></div>
        ))}
      </div>
      {!now.quiet_chosen && <p className="plain">Until you choose, only Intelligence is quiet: 22:30 to 07:00 UK.</p>}
      <Reason offline={offline} problem={problem} />
      <Heading beside={<More about="what is always sent"><p>These come at any hour, also in the quiet hours. They can&rsquo;t be turned off.</p><Always all={SAFETY} /><p>{now.proposal_alerts ? 'As long as \u201cProposal alerts\u201d is on, so does this:' : '\u201cProposal alerts\u201d is off, so this stands in the app only:'}</p><Always all={WITH_ALERTS} /></More>}>Always sent</Heading>
      <p className="plain">Safety, faults and passkeys.</p>
      <Devices offline={offline} />
    </>
  );
};

/** Screen 42 (APP-242). */
export const NoticeSettings = () => (
  <Screen<Data> id="42-notification-preferences" path="/api/notification-settings" back={{ label: 'Notifications', to: '/notifications' }} title={{ text: 'Notification preferences', look: 'compact' }} loading={<Skeleton blocks={[[45, 31], [25, 20], [292, 11], [25, 20], [176, 12], [25, 20], [18, 12]]} />}>
    {(data, offline) => <Ready data={data} offline={offline} />}
  </Screen>
);
