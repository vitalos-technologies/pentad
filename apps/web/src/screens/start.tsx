import { useContext, useState, type ReactNode } from 'react';
import type { Agents, WaitingList, Watchlist } from '@pentad/shared/schemas';
import { useApi, type Loaded, type Mode } from '../api.ts';
import { Icon } from '../components/icon.tsx';
import { Chevron, Heading, LinkRow } from '../components/parts.tsx';
import { PasskeysRead } from '../components/passkeys.tsx';
import { Screen, Skeleton } from '../components/screen.tsx';
import { usePhone } from '../push.ts';
import { Link } from '../router.tsx';
import { Welcome } from './welcome.tsx';

/** `done` is null while nobody knows, or when it could not be read: then there is no tick. */
interface Step { name: string; done: boolean | null; far?: string; to: string }
const known = <T extends { mode: Mode }, R>(l: Loaded<T>, f: (data: T) => R): R | null => { try { return l.state === 'ready' ? f(l.data) : null; } catch { return null; } };

const Steps = ({ data }: { data: Agents }) => {
  const passkeys = useContext(PasskeysRead), [list] = useApi<WaitingList>('/api/universe/waiting'), [watch] = useApi<Watchlist>('/api/watchlist');
  const phone = usePhone(data.sample), [again, show] = useState(false);
  // Passkeys that count: after a restore of the records none does (ADR-018).
  const keys = known(passkeys, d => (d.standing === 'unknown' ? null : d.standing === 'ok' ? d.passkeys.length : 0));
  const steps: readonly Step[] = [
    { name: 'Open Pentad from your Home Screen', done: data.device.installed ?? window.matchMedia('(display-mode: standalone)').matches, to: '/help/start/install' },
    { name: 'Make a passkey on two devices', done: keys === null ? null : keys > 1, ...(keys === 1 && { far: '1 of 2' }), to: '/agents#passkeys' },
    { name: 'Write down your recovery code', done: known(passkeys, d => d.code), to: '/agents#passkeys' },
    { name: 'Turn on messages', done: data.sample ? data.device.proposal_alerts : phone.here === null ? null : phone.here && data.device.proposal_alerts, to: '/agents#alerts' },
    { name: 'Say yes to the list of names', done: known(list, d => d.in_force !== null), to: '/agents' },
    { name: 'Fill your watchlist', done: known(watch, d => d.items.length > 0), to: '/watchlist' },
  ];
  const next = steps.find(s => s.done === false), done = steps.filter(s => s.done).length;
  const right = (s: Step): ReactNode => (s.done ? <span className="c-mint" role="img" aria-label="Done"><Icon name="circle-check" size={22} /></span>
    : <><span className="muted help-count">{s.done === null ? 'Not known' : s.far}</span><Chevron /></>);
  return (
    <>
      <Heading right={<span className="muted">{`${done} of ${steps.length} done`}</span>}>Set up</Heading>
      <ol className="card help-list">{steps.map((s, k) => <li key={s.name}><Link className="mrow" to={s.to}><i className={`help-no ${s === next ? 'on' : ''}`} aria-hidden="true">{k + 1}</i><b>{s.name}</b>{right(s)}</Link></li>)}</ol>
      <LinkRow to="/help" icon="info" label="Learn how it works" />
      <button type="button" className="btn outline block" onClick={() => show(true)}>Show the welcome</button>
      {again && <Welcome close={() => show(false)} />}
    </>
  );
};

/** Screen 53 (APP-256): the set-up as a list of what is really done. Each step leads to where it is done, and nothing is changed here. */
export const Start = () => (
  <Screen<Agents> id="53-start" path="/api/agents" back={{ label: 'Menu', to: '/menu' }} title={{ text: 'Get started' }} loading={<Skeleton blocks={[[24, 20], [308, 12], [52, 14], [44, 14]]} />} without={<LinkRow to="/help" icon="info" label="Learn how it works" />}>
    {data => <Steps data={data} />}
  </Screen>
);
