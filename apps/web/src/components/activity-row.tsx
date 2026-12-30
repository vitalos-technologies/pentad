import type { Activity } from '@pentad/shared/schemas';
import { ukClock } from '@pentad/core/format';
import { useAmount } from '../hidden.ts';
import { ListRow } from './day-list.tsx';
import type { IconName } from './icon.tsx';
import { Logo, Tile } from './parts.tsx';

type Item = Activity['items'][number];
const LOOKS: Record<Item['kind'], readonly [IconName, 'olive' | 'green' | 'purple' | 'red']> = { orders: ['clock', 'olive'], research: ['agents', 'green'], alerts: ['bell', 'purple'], system: ['shield-check', 'olive'] };

/** One thing that happened, and the way to what it is about. */
export const ActivityRow = ({ i }: { i: Item }) => {
  const amount = useAmount();
  return <ListRow mark={i.name ? <Logo symbol={i.name.symbol} mark={i.name.logo} size={33} /> : <Tile icon={LOOKS[i.kind][0]} look={LOOKS[i.kind][1]} size={33} />} text={i.text} sub={`${ukClock(i.at)} UK`} right={i.amount_cents === null ? undefined : amount(i.amount_cents)} to={i.link} />;
};
