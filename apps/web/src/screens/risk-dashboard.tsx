import type { NoBuys, Risk } from '@pentad/shared/schemas';
import { plainPct, ukWhen } from '@pentad/core/format';
import { Icon } from '../components/icon.tsx';
import { Chevron, Heading, KeyValues, LinkRow } from '../components/parts.tsx';
import { Screen, Skeleton } from '../components/screen.tsx';
import { More, Short } from '../components/short.tsx';
import { useAmount } from '../hidden.ts';
import { incidentTitle } from '../incidents.ts';
import { Link } from '../router.tsx';
import { incidentPath, positionPath } from '../routes.ts';

/** One sentence for each thing that stops a buy, and the screen where the Owner sees to it. */
const WHY: Record<NoBuys, { text: (names: string, limit: number) => string; to?: string }> = {
  switch_on: { text: () => 'Trading is stopped.', to: '/agents' },
  loss_day: { text: () => 'Daily loss limit reached. You can still sell.', to: '/agents' },
  not_connected: { text: () => 'Alpaca is not connected.', to: '/agents' },
  account_blocked: { text: () => 'Alpaca has blocked the account.', to: '/agents' },
  account_not_safe: { text: () => 'The account may sell short or borrow. Change that at Alpaca.', to: '/agents' },
  other_account: { text: () => 'Alpaca answers for another kind of account.', to: '/agents' },
  no_stop: { text: names => `No working stop-loss: ${names}.`, to: '/protection' },
  unanswered: { text: () => 'Something was done outside Pentad. Was it you?', to: '/orders' },
  stranger: { text: names => `Pentad doesn’t know: ${names}.`, to: '/orders' },
  trades_used: { text: (_, limit) => `All ${limit} new trades of today are used.`, to: '/orders' },
  no_cash: { text: () => 'No cash is free for a buy.', to: '/orders' },
  unread: { text: () => 'Not everything could be read.' },
};

const NOT_KNOWN = 'Not known';
const Ready = ({ data }: { data: Risk }) => {
  const amount = useAmount(), { buying, position: { largest, limit_bps: most }, daily_loss: loss, new_trades: trades, cash, read_at: at } = data;
  const pct = (bps: number): string => plainPct(BigInt(bps));
  return (
    <>
      {buying.state === 'open' ? (
        <Short look="loud" role="status" line="Buying is open" more={<p>Nothing stands in the way of a buy. Each order still needs your approval.</p>} />
      ) : (
        <>
          <Short look="loud c-coral" role="status" line="No buy passes now" more={<p>Each line below is a reason why nothing can be bought right now. All of them have to be gone first. Tap a line with an arrow to go where you can see to it.</p>} />
          <div className="card aglist">
            {buying.reasons.map(({ why, names }) => {
              const { text, to } = WHY[why], says = <><span className="ag-ic c-coral"><Icon name="circle-x" size={24} /></span><div className="row-main why">{text(names.join(', '), trades.limit)}</div></>;
              return to ? <Link key={why} className="ag-row" to={to}>{says}<Chevron /></Link> : <div key={why} className="ag-row">{says}</div>;
            })}
          </div>
        </>
      )}
      {data.incidents.length > 0 && (
        <><Heading>Not over yet</Heading>
          <div className="card aglist">{data.incidents.map(i => <Link key={i.id} className="ag-row" to={incidentPath(i.id)}><div className="row-main why">{incidentTitle({ ...i, state: 'open' })}<div className="sub">{`Seen ${ukWhen(i.seen_at, data.as_of).replace('Today', 'today')} UK`}</div></div><Chevron /></Link>)}</div></>
      )}
      <Heading beside={<More about="the limits"><p>A buy may bring one stock or coin to its limit at most. When its price rises, it can grow past that by itself.</p><p>If you lose as much as the daily limit, nothing is bought until the next day’s evening run has finished.</p><p>Code checks every order against these limits, and no agent can change them.</p></More>}>Limits</Heading>
      <KeyValues rows={[
        ['Largest holding', largest === null ? NOT_KNOWN : largest.name === null ? `Nothing held, limit ${pct(most)}` : `${largest.name.symbol} ${pct(largest.weight_bps)} of ${pct(most)}`],
        ['Loss today', loss.used === null ? NOT_KNOWN : `${loss.used} of ${pct(loss.limit_bps)}`, loss.stopped || (loss.used !== null && parseFloat(loss.used) * 100 >= loss.limit_bps) ? 'c-coral' : undefined],
        ['New trades today', trades.used === null ? NOT_KNOWN : `${trades.used} of ${trades.limit}`],
        ['Stop-loss', `${pct(data.stop_loss_bps)} under the price paid`],
      ]} />
      <Heading beside={<More about="cash held back"><p>Money kept aside for orders that are still open and for a buy you have just approved, so that it isn’t spent twice.</p></More>}>Cash</Heading>
      <KeyValues rows={[['In the account', cash === null ? NOT_KNOWN : amount(cash.cents)], ['Held back for open orders', cash === null ? NOT_KNOWN : amount(cash.reserved_cents)]]} />
      <Short look={at === null ? 'c-amber' : ''} line={at === null ? 'Not read from Alpaca' : `Read ${ukWhen(at, data.as_of).replace('Today', 'today')} UK`} more={at === null && <p>Pentad couldn’t read this from Alpaca. Don’t take a missing figure for good news.</p>} />
      {largest?.name && <LinkRow to={positionPath(largest.name.symbol)} icon="wallet" label={`Open ${largest.name.symbol}`} look="wide" />}
      <LinkRow to="/protection" icon="shield-check" label="Position protection" look="wide" />
      <LinkRow to="/reconciliation" icon="arrow-left-right" label="Reconciliation" look="wide" />
      <LinkRow to="/agents#stop" icon="octagon" label={'Go to \u201cStop all trading\u201d'} look="wide" />
    </>
  );
};

export const RiskDashboard = () => (
  <Screen<Risk> id="37-risk-dashboard" path="/api/risk" back={{ label: 'Menu', to: '/menu' }} title={{ text: 'Risk dashboard' }} loading={<Skeleton blocks={[[23, 13], [24, 16], [150, 9], [24, 16], [81, 9], [51, 24, 'wide'], [51, 9, 'wide'], [51, 9, 'wide']]} />}>
    {data => <Ready data={data} />}
  </Screen>
);
