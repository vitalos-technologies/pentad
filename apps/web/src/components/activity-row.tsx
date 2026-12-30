import type { Activity } from '@pentad/shared/schemas';
import { ukClock } from '@pentad/core/format';
import { useAmount } from '../hidden.ts';
import { Link } from '../router.tsx';
import { routeFor } from '../routes.ts';
import type { IconName } from './icon.tsx';
import { Chevron, Logo, Tile } from './parts.tsx';

type Item = Activity['items'][number];
const LOOKS: Record<Item['kind'], readonly [IconName, 'olive' | 'green' | 'purple' | 'red']> = { orders: ['clock', 'olive'], research: ['agents', 'green'], alerts: ['bell', 'purple'], system: ['shield-check', 'olive'] };

/** One thing that happened, and the way to what it is about. An address that is none of the app's screens is no link. */
export const ActivityRow = ({ i }: { i: Item }) => {
  const amount = useAmount();
  const inside = i.link.startsWith('/') && !i.link.startsWith('//') && routeFor(i.link.split(/[?#]/)[0]!) !== undefined;
  const row = (
    <>
      {i.name ? <Logo symbol={i.name.symbol} mark={i.name.logo} size={33} /> : <Tile icon={LOOKS[i.kind][0]} look={LOOKS[i.kind][1]} size={33} />}
      <div className="row-main"><div className="act-text">{i.text}</div><div className="sub">{`${ukClock(i.at)} UK`}</div></div>
      {i.amount_cents !== null && <div className="row-num"><div className="num">{amount(i.amount_cents)}</div></div>}
      {inside && <Chevron />}
    </>
  );
  return inside ? <Link className="row ord act" to={i.link}>{row}</Link> : <div className="row ord act">{row}</div>;
};
