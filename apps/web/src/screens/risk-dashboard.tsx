import type { NoBuys, Risk } from '@pentad/shared/schemas';
import { plainPct, ukWhen } from '@pentad/core/format';
import { Icon } from '../components/icon.tsx';
import { Chevron, Heading, KeyValues, LinkRow } from '../components/parts.tsx';
import { Screen, Skeleton } from '../components/screen.tsx';
import { useAmount } from '../hidden.ts';
import { incidentTitle } from '../incidents.ts';
import { Link } from '../router.tsx';
import { incidentPath, positionPath } from '../routes.ts';

/** One sentence for each thing that stops a buy, and the screen where the Owner sees to it. */
const WHY: Record<NoBuys, { text: (names: string, limit: number) => string; to?: string }> = {
  switch_on: { text: () => 'All trading is stopped.', to: '/agents' },
  loss_day: { text: () => 'The daily loss limit was reached. You can still sell.', to: '/agents' },
  not_connected: { text: () => 'Alpaca is not connected.', to: '/agents' },
  account_blocked: { text: () => 'Alpaca has blocked the account.', to: '/agents' },
  account_not_safe: { text: () => 'The account may sell short or borrow. Change it back in Alpaca\u2019s own app.', to: '/agents' },
  no_stop: { text: names => `No working stop-loss: ${names}.`, to: '/protection' },
  unanswered: { text: () => 'Something was done outside Pentad. Say whether it was you.', to: '/orders' },
  stranger: { text: names => `Held or on order, and not a name Pentad knows: ${names}.`, to: '/orders' },
  trades_used: { text: (_, limit) => `The ${limit} new trades of today are used.`, to: '/orders' },
  unread: { text: () => 'Not everything could be read, and without it no buy passes.' },
};

const NOT_KNOWN = 'Not known';
const Ready = ({ data }: { data: Risk }) => {
  const amount = useAmount(), { buying, position: { largest, limit_bps: most }, daily_loss: loss, new_trades: trades, cash, read_at: at } = data;
  const pct = (bps: number): string => plainPct(BigInt(bps));
  return (
    <>
      {buying.state === 'open' ? (
        <><p className="strongline" role="status">Buying is open</p><p className="plain">Nothing stands in the way of a buy. Each order still needs your approval.</p></>
      ) : (
        <>
          <p className="strongline" role="status">No buy passes now</p>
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
          <div className="card aglist">{data.incidents.map(i => <Link key={i.id} className="ag-row" to={incidentPath(i.id)}><div className="row-main why">{incidentTitle(i)}<div className="sub">{`Seen ${ukWhen(i.seen_at, data.as_of).replace('Today', 'today')} UK`}</div></div><Chevron /></Link>)}</div></>
      )}
      <Heading>Limits</Heading>
      <KeyValues rows={[
        ['Largest holding', largest === null ? NOT_KNOWN : largest.name === null ? `Nothing held, limit ${pct(most)}` : `${largest.name.symbol} ${pct(largest.weight_bps)} of ${pct(most)}`],
        ['Loss today', loss.used === null ? NOT_KNOWN : `${loss.used} of ${pct(loss.limit_bps)}`],
        ['New trades today', trades.used === null ? NOT_KNOWN : `${trades.used} of ${trades.limit}`],
        ['Stop-loss', `${pct(data.stop_loss_bps)} under the price paid`],
      ]} />
      <Heading>Cash</Heading>
      <KeyValues rows={[['In the account', cash === null ? NOT_KNOWN : amount(cash.cents)], ['Held back for open orders', cash === null ? NOT_KNOWN : amount(cash.reserved_cents)]]} />
      <p className="plain">{at === null ? 'Alpaca was not read for this. What is not known is not good news.' : `Read from Alpaca ${ukWhen(at, data.as_of).replace('Today', 'today')} UK.`}</p>
      {largest?.name && <LinkRow to={positionPath(largest.name.symbol)} icon="wallet" label={`Open ${largest.name.symbol}`} look="wide" />}
      <LinkRow to="/protection" icon="shield-check" label="Position protection" look="wide" />
      <LinkRow to="/reconciliation" icon="arrow-left-right" label="Reconciliation" look="wide" />
      <LinkRow to="/agents#stop" icon="octagon" label={'Go to \u201cStop all trading\u201d'} look="wide" />
    </>
  );
};

export const RiskDashboard = () => (
  <Screen<Risk> id="37-risk-dashboard" path="/api/risk" back={{ label: 'Menu', to: '/menu' }} title={{ text: 'Risk dashboard' }} loading={<Skeleton blocks={[[84, 13], [24, 16], [150, 9], [24, 16], [81, 9], [51, 24, 'wide'], [51, 9, 'wide'], [51, 9, 'wide']]} />}>
    {data => <Ready data={data} />}
  </Screen>
);
