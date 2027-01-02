import type { System as Data } from '@pentad/shared/schemas';
import { ukClock, ukWhen } from '@pentad/core/format';
import { Icon, type IconName } from '../components/icon.tsx';
import { Chevron, Heading } from '../components/parts.tsx';
import { Screen, Skeleton } from '../components/screen.tsx';
import { More } from '../components/short.tsx';
import { Link } from '../router.tsx';

type Part = Data['parts'][number];
/** `off`: why it is not in use yet. `to`: where more about it stands. */
const PARTS: Record<Part['part'], { name: string; icon: IconName; off: string; to: string }> = {
  prices: { name: 'Prices', icon: 'trending-up', off: 'The first evening run has not been yet.', to: '/runs/latest' },
  research: { name: 'Research', icon: 'agents', off: 'The first evening run has not been yet.', to: '/runs/latest' },
  broker: { name: 'Broker', icon: 'briefcase', off: 'No broker is connected yet.', to: '/account' },
  comparison: { name: 'Match with Alpaca', icon: 'arrow-left-right', off: 'No broker is connected yet.', to: '/reconciliation' },
  notifications: { name: 'Notifications', icon: 'bell', off: 'No phone gets them yet.', to: '/notifications' },
};
/** What is not known never looks like what is well. */
const STATES: Record<Part['state'], readonly [label: string, look: string]> = {
  ok: ['Working', 'c-mint'], bad: ['Not working', 'c-coral'], late: ['Overdue', 'c-amber'], off: ['Not in use', 'muted'], unknown: ['Not known', 'c-amber'],
};

const Row = ({ p, asOf }: { p: Part; asOf: string }) => {
  const { name, icon, off, to } = PARTS[p.part], [label, look] = STATES[p.state];
  const last = p.state === 'off' ? off : p.last_good_at === null ? 'No success yet' : `Last success ${ukWhen(p.last_good_at, asOf).replace('Today', 'today')} UK`;
  return (
    <li className="sys-row"><Link className="row" to={to}><Icon name={icon} size={24} /><div className="row-main"><div className="sys-top"><b>{name}</b><span className={look}>{label}</span></div><div className="sub">{last}</div></div><Chevron /></Link></li>
  );
};

export const System = () => (
  <Screen<Data> id="47-system" path="/api/system" back={{ label: 'Menu', to: '/menu' }} title={{ text: 'System health' }} loading={<Skeleton blocks={[[24, 20], [307, 9]]} />}>
    {data => (
      <>
        <Heading right={<span className="muted">{`${ukClock(data.as_of)} UK`}</span>} beside={<More about="what Working means"><p>&ldquo;Working&rdquo; means that it worked the last time Pentad used it. The next time can still go wrong. Prices and research are looked at once a day, in the evening.</p></More>}>Each part by itself</Heading>
        <ul className="card list">{data.parts.map(p => <Row key={p.part} p={p} asOf={data.as_of} />)}</ul>
      </>
    )}
  </Screen>
);
