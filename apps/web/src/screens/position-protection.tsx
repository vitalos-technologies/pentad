import type { Protected, Protection } from '@pentad/shared/schemas';
import { price, ukWhen } from '@pentad/core/format';
import { Heading, KeyValues, LinkRow } from '../components/parts.tsx';
import { Screen, Skeleton } from '../components/screen.tsx';
import { Link } from '../router.tsx';
import { positionPath } from '../routes.ts';

type Row = readonly [label: string, value: string, tone?: string];
const NOT_KNOWN = 'Not known';
const at = (stop: string | null): string => (stop === null ? '' : ` at ${price(stop)}`);

const atAlpaca = ({ broker: { state, covers, stop }, sent }: Protected): Row => {
  const label = 'At Alpaca';
  switch (state) {
    case 'whole': return [label, `Confirmed${at(stop)}`, 'c-mint'];
    case 'part': return [label, `Only for ${covers}${at(stop)}`, 'c-coral'];
    case 'none': return [label, sent ? 'Sent, not confirmed' : 'None', 'c-coral'];
    case 'selling': return [label, 'Being sold now'];
    case 'crumb': return [label, 'Too small to need one'];
    case 'unknown': return [label, NOT_KNOWN];
  }
};
const WATCH: Record<Exclude<Protected['watch']['state'], 'on'>, Row[1]> = {
  closed: 'When New York opens', late: 'No, the check is late', buying: 'After its buy has ended', no_price: 'No, no fresh price', not_ours: 'No, bought elsewhere', unknown: NOT_KNOWN,
};
const byPentad = ({ watch: { state, stop } }: Protected): Row => {
  const label = 'Watched by Pentad', says = state === 'on' ? `Yes${at(stop)}` : WATCH[state];
  return state === 'late' || state === 'no_price' ? [label, says, 'c-coral'] : [label, says];
};

/** The first line: how it stands at Alpaca, for that is what protects while Pentad is not looking. */
function sayAll(holdings: readonly Protected[]): string {
  const bare = holdings.filter(h => h.broker.state === 'none' || h.broker.state === 'part').length;
  if (bare > 0) return `${bare} of ${holdings.length} ${holdings.length === 1 ? 'holding' : 'holdings'} without a full stop-loss`;
  if (holdings.some(h => h.broker.state === 'unknown')) return 'The stop-losses could not be read';
  return holdings.every(h => h.broker.state === 'whole') ? 'Every holding has its stop-loss' : 'No holding is missing a stop-loss';
}

const Ready = ({ data: { connected, holdings, as_of } }: { data: Protection }) => {
  if (!holdings) return <><p className="strongline" role="status">{connected ? 'Your holdings could not be read' : 'Alpaca is not connected'}</p><p className="plain">{connected ? 'So it is not known what is protected. Look in Alpaca\u2019s own app.' : 'Your holdings and their stop-losses show here once it is.'}</p></>;
  if (!holdings.length) return <><p className="strongline" role="status">Nothing is held</p><p className="plain">There is nothing to protect.</p></>;
  return (
    <>
      <p className="strongline" role="status">{sayAll(holdings)}</p>
      <p className="plain">A stop-loss at Alpaca works without Pentad. Pentad also watches the price and sells if none is there.</p>
      {holdings.map(h => (
        <section key={h.name.symbol}>
          <Heading right={<span className="muted">{`${h.qty} ${h.qty === '1' ? h.unit.slice(0, -1) : h.unit}`}</span>}><Link className="hit" to={positionPath(h.name.symbol)}>{h.name.symbol}</Link></Heading>
          <KeyValues rows={[atAlpaca(h), byPentad(h)]} />
        </section>
      ))}
      <p className="plain">{`Read from Alpaca ${ukWhen(as_of, as_of).replace('Today', 'today')} UK. A stop-loss is an order to sell once the price has fallen that far. The sale can be at a lower price.`}</p>
      <LinkRow to="/orders" icon="file-text" label="Order history" look="wide" />
    </>
  );
};

export const PositionProtection = () => (
  <Screen<Protection> id="38-position-protection" path="/api/protection" back={{ label: 'Risk dashboard', to: '/risk' }} title={{ text: 'Position protection' }} loading={<Skeleton blocks={[[34, 13], [36, 12], [24, 16], [62, 9], [24, 16], [62, 9], [24, 16], [62, 9], [54, 12], [44, 14, 'wide']]} />}>
    {data => <Ready data={data} />}
  </Screen>
);
