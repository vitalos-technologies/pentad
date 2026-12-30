import { useCallback, useState } from 'react';
import type { Notification, Notifications as Data } from '@pentad/shared/schemas';
import { ukClock, ukDay } from '@pentad/core/format';
import { refresh } from '../api.ts';
import { askNow } from '../now.ts';
import { useChange } from '../change.ts';
import { Reason } from '../components/action.tsx';
import { Devices } from '../components/devices.tsx';
import { Icon, type IconName } from '../components/icon.tsx';
import { Chips, Heading, LinkRow, Logo, Tile } from '../components/parts.tsx';
import { Screen, Skeleton } from '../components/screen.tsx';
import { Link, useKept, oneOf } from '../router.tsx';

const FILTERS = { All: null, Trades: 'trades', Research: 'research', Alerts: 'alerts' } as const;
const TILES: Record<Notification['kind'], readonly [IconName, 'olive' | 'green' | 'purple' | 'red']> = {
  proposal: ['file-text', 'olive'], blocked: ['shield-x', 'red'], filled: ['circle-check', 'green'], ended: ['circle-x', 'olive'], research: ['circle-check', 'green'],
  problem: ['info', 'red'], alert: ['bell', 'purple'], reminder: ['calendar', 'purple'], safety: ['octagon', 'red'],
};

const Row = ({ n, when, unread }: { n: Notification; when: string; unread: boolean }) => (
  <Link className={`nt-row ${unread ? 'new' : ''}`} to={n.link}>
    {/* A fill is about the name, so it wears the name's mark. */}
    {n.kind === 'filled' && n.name ? <span className="tile-mark"><Logo symbol={n.name.symbol} mark={n.name.logo} size={44} /></span> : <Tile icon={TILES[n.kind][0]} look={TILES[n.kind][1]} />}
    <div className="row-main"><div className="nt-title">{unread && <i className="unread" role="img" aria-label="Unread" />}{n.title}</div><div className="sub">{n.body}</div></div>
    <div className="nt-right"><span className="muted">{when}</span>{n.review && <span className="mini-btn">Review <Icon name="arrow-right" size={15} weight={2.4} /></span>}</div>
  </Link>
);

const Ready = ({ data, offline }: { data: Data; offline: boolean }) => {
  const [filter, show] = useKept<keyof typeof FILTERS>('filter', 'All', oneOf(Object.keys(FILTERS)));
  const [readAt, setRead] = useState<string | null>(null);
  const { change, busy, problem } = useChange(useCallback(() => { setRead(data.as_of); refresh(); askNow(); }, [data.as_of]));
  const allRead = readAt === data.as_of;
  const items = data.items.filter(n => !FILTERS[filter] || n.category === FILTERS[filter]);
  const day = ukDay(data.as_of, data.as_of);
  const today = items.filter(n => ukDay(n.at, data.as_of) === day), earlier = items.filter(n => ukDay(n.at, data.as_of) !== day);
  const list = (rows: Notification[], when: (at: string) => string) => <div className="card notes">{rows.map(n => <Row key={n.id} n={n} when={when(n.at)} unread={n.unread && !allRead} />)}</div>;
  const mark = data.unread > 0 && !allRead && <button type="button" className="hit words strong" disabled={busy || offline} onClick={() => void change('/api/notifications/read')}>Mark all read</button>;
  return (
    <>
      <Chips label="Kind" chips={Object.keys(FILTERS) as (keyof typeof FILTERS)[]} value={filter} onChange={show} />
      {items.length === 0 && <p className="plain">Nothing yet. Proposals, fills and alerts appear here.</p>}
      {today.length > 0 && <><Heading right={mark}>Today</Heading>{list(today, ukClock)}</>}
      {earlier.length > 0 && <><Heading right={today.length === 0 && mark}>Earlier</Heading>{list(earlier, at => ukDay(at, data.as_of))}</>}
      <Reason offline={offline && data.unread > 0} problem={problem} />
      <Devices offline={offline} />
      <LinkRow to="/agents" icon="settings-2" label="Alert settings" look="tallrow" />
      <LinkRow to="/notification-settings" icon="bell" label="Notification preferences" />
    </>
  );
};

export const Notifications = () => (
  <Screen<Data> id="12-notifications" path="/api/notifications" back={{ label: 'Today', to: '/' }} title={{ text: 'Notifications', look: 'big' }} loading={<Skeleton blocks={[[32, 14], [24, 20], [188, 9], [24, 20], [126, 4], [51, 16]]} />}>
    {(data, offline) => <Ready data={data} offline={offline} />}
  </Screen>
);
