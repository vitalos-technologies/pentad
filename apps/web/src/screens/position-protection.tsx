import type { Protected, Protection } from '@pentad/shared/schemas';
import { grouped, price, ukWhen } from '@pentad/core/format';
import { Heading, KeyValues, LinkRow } from '../components/parts.tsx';
import { Screen, Skeleton } from '../components/screen.tsx';
import { Short } from '../components/short.tsx';
import { Link } from '../router.tsx';
import { positionPath } from '../routes.ts';

type Row = readonly [label: string, value: string, tone?: string];
const NOT_KNOWN = 'Not known';
const at = (stop: string | null): string => (stop === null ? '' : ` at ${price(stop)}`);

const atAlpaca = ({ broker: { state, covers, stop }, sent }: Protected): Row => {
  const label = 'At Alpaca';
  switch (state) {
    case 'whole': return [label, `Confirmed${at(stop)}`, 'c-mint'];
    case 'part': return [label, `Only for ${covers === null ? 'a part' : grouped(covers)}${at(stop)}`, 'c-coral'];
    case 'none': return [label, sent ? 'Sent, not confirmed' : 'None', 'c-coral'];
    case 'selling': return [label, 'Being sold now'];
    case 'crumb': return [label, 'Too small to need one'];
    case 'unknown': return [label, NOT_KNOWN];
  }
};
const WATCH: Record<Exclude<Protected['watch']['state'], 'on'>, Row[1]> = {
  closed: 'When New York opens', late: 'No, the check is late', buying: 'After its buy has ended', blocked: 'No, Alpaca has blocked the account', no_price: 'No, no fresh price', not_ours: 'No, bought elsewhere', unknown: NOT_KNOWN,
};
const byPentad = ({ watch: { state, stop } }: Protected): Row => {
  const label = 'Watched by Pentad', says = state === 'on' ? `Yes${at(stop)}` : WATCH[state];
  return state === 'late' || state === 'no_price' || state === 'blocked' ? [label, says, 'c-coral'] : [label, says];
};

/** The first line and its colour: how it stands at Alpaca, for that is what protects while Pentad is not looking. */
function sayAll(holdings: readonly Protected[]): [line: string, look: string] {
  const bare = holdings.filter(h => h.broker.state === 'none' || h.broker.state === 'part').length;
  if (bare > 0) return [`${bare} of ${holdings.length} ${holdings.length === 1 ? 'holding' : 'holdings'} without a full stop-loss`, 'c-coral'];
  if (holdings.some(h => h.broker.state === 'unknown')) return ['The stop-losses could not be read', 'c-amber'];
  return [holdings.every(h => h.broker.state === 'whole') ? 'Every holding has its stop-loss' : 'No holding is missing a stop-loss', ''];
}

const Ready = ({ data: { connected, holdings, as_of } }: { data: Protection }) => {
  if (!holdings) return connected ? <Short look="loud c-amber" role="status" line={'Holdings not read. Look in Alpaca\u2019s own app.'} more={<p>Pentad couldn’t ask Alpaca what you hold, so it can’t say what is protected.</p>} />
    : <Short look="loud" role="status" line="Alpaca is not connected" more={<p>Your holdings and their stop-losses show here once it is.</p>} />;
  if (!holdings.length) return <Short look="loud" role="status" line="Nothing is held" />;
  const [line, look] = sayAll(holdings);
  return (
    <>
      <Short look={`loud ${look}`} role="status" line={line} more={
        <>
          <p>A stop-loss sells a holding by itself once its price has fallen too far. It waits at Alpaca, so it works even while your phone is off. For shares it ends each day when New York closes, and Pentad then places a new one.</p>
          <p>If Pentad itself is down at that moment, your shares have no stop-loss until it runs again. Then look in Alpaca’s own app.</p>
          <p>While the market is open, Pentad also watches the price itself. If it falls that far and no stop-loss is there, Pentad sells.</p>
        </>
      } />
      {holdings.map(h => (
        <section key={h.name.symbol}>
          <Heading right={<span className="muted">{`${grouped(h.qty)} ${h.qty === '1' ? h.unit.slice(0, -1) : h.unit}`}</span>}><Link className="hit" to={positionPath(h.name.symbol)}>{h.name.symbol}</Link></Heading>
          <KeyValues rows={[atAlpaca(h), byPentad(h)]} />
        </section>
      ))}
      <Short line="The sale can be at a lower price." more={<p>A stop-loss only says when to sell, not at what price. You get the price of that moment. If a share drops fast, a stop-loss set at $92 may sell at $90.</p>} />
      <Short line={`Read ${ukWhen(as_of, as_of).replace('Today', 'today')} UK`} />
      <LinkRow to="/orders" icon="file-text" label="Order history" look="wide" />
    </>
  );
};

export const PositionProtection = () => (
  <Screen<Protection> id="38-position-protection" path="/api/protection" back={{ label: 'Risk dashboard', to: '/risk' }} title={{ text: 'Position protection' }} loading={<Skeleton blocks={[[36, 13], [24, 16], [62, 9], [24, 16], [62, 9], [24, 16], [62, 9], [54, 12], [44, 14, 'wide']]} />}>
    {data => <Ready data={data} />}
  </Screen>
);
