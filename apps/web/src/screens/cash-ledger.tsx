import { CashFilter, type Cash, type CashWhat } from '@pentad/shared/schemas';
import { signedMoney, ukClock, ukWhen } from '@pentad/core/format';
import { DayList, ListRow, ListSearch } from '../components/day-list.tsx';
import { Chips, Heading, KeyValues, LinkRow, Logo, Tile, tone } from '../components/parts.tsx';
import { Screen, Skeleton } from '../components/screen.tsx';
import { More, Short } from '../components/short.tsx';
import { useAmount } from '../hidden.ts';
import { isText, oneOf, useKept } from '../router.tsx';
import { orderPath } from '../routes.ts';

const FILTERS = { All: 'all', Trades: 'trades', 'Income and fees': 'income', Transfers: 'transfers', Other: 'other' } as const satisfies Record<string, CashFilter>;
type Filter = keyof typeof FILTERS;
const CHIPS = Object.keys(FILTERS) as Filter[];
type Item = Cash['items'][number];

const SAYS: Record<CashWhat, (what: string, name: string) => string> = {
  bought: what => `Bought ${what}`, sold: what => `Sold ${what}`, outside: what => `${what}, traded outside Pentad`, dividend: (_, name) => `Dividend${name && ` of ${name}`}`, fee: (_, name) => `Fee${name && ` for ${name}`}`,
  paid_in: () => 'Paid in', paid_out: () => 'Paid out', accepted: () => 'A difference you accepted', other: (_, name) => `Booked by Alpaca${name && `, ${name}`}`,
};
const NOT_KNOWN = 'Not known';

const Row = ({ item: { at, day_only, what, name, qty, amount_cents, after_cents, order } }: { item: Item }) => {
  const amount = useAmount(), symbol = name?.symbol ?? '';
  return (
    <ListRow mark={name ? <Logo symbol={name.symbol} mark={name.logo} size={33} /> : <Tile icon="arrow-left-right" size={33} />} text={SAYS[what]([qty, symbol].filter(Boolean).join(' '), symbol)}
      sub={`${day_only ? 'No time given' : `${ukClock(at)} UK`} \u00b7 then ${amount(after_cents)}`} right={<span className={tone(amount_cents)}>{amount(amount_cents, signedMoney)}</span>} to={order === null ? null : orderPath(order)} />
  );
};

const Top = ({ data }: { data: Cash }) => {
  const amount = useAmount(), { at_alpaca_cents: there, by_records_cents: here, reserved_cents: reserved, buying_power_cents: free, start, as_of } = data;
  const say = (cents: number | null): string => (cents === null ? NOT_KNOWN : amount(cents));
  return (
    <>
      <Heading beside={<More about="these figures"><p><b>Held back</b> is money kept aside for orders that are still open and for a buy you have just approved.</p><p><b>Buying power</b> is the cash at Alpaca less that: what Pentad can still spend.</p></More>}>Cash</Heading>
      <KeyValues rows={[['At Alpaca now', say(there)], ['By Pentad\u2019s records', say(here)], ['Held back for open orders', say(reserved)], ['Buying power', say(free)]]} />
      {!data.connected && <Short line="Alpaca is not connected" more={<p>So you see only Pentad’s own records here, and nothing from Alpaca.</p>} />}
      {there !== null && here !== null && there !== here && <><Short look="c-amber" role="status" line="The two are not the same" more={<p>An order that was carried out a moment ago can explain it. So can the fee for a coin, which Alpaca takes only at the end of the day.</p>} /><LinkRow to="/reconciliation" icon="arrow-left-right" label="Reconciliation" look="wide" /></>}
      <Heading>Movements</Heading>
      {start && <Short line={`Began with ${amount(start.cents)} on ${ukWhen(start.at, as_of).replace('Today', 'today').replace(',', ' at')} UK`} />}
    </>
  );
};

export function CashLedger() {
  const [filter, choose] = useKept<Filter>('filter', 'All', oneOf(CHIPS)), [name, search] = useKept('name', '', isText);
  const path = `/api/cash?filter=${FILTERS[filter]}${name && `&name=${encodeURIComponent(name)}`}`;
  return (
    <Screen<Cash> id="24-cash-ledger" path={path} back={{ label: 'Portfolio', to: '/portfolio' }} title={{ text: 'Cash ledger' }} loading={<Skeleton blocks={[[24, 20], [118, 9], [24, 20], [18, 12], [84, 13], [136, 13], [84, 13], [84, 13]]} />}
      chooses={<><ListSearch label="Stock, coin or ticker" value={name} onChange={search} /><Chips label="What to show" chips={CHIPS} value={filter} onChange={choose} /></>}>
      {(data, offline) => (
        <>
          <Top data={data} />
          <DayList key={`${filter} ${name}`} first={data} older={cursor => `${path}&before=${encodeURIComponent(cursor)}`} offline={offline} row={i => <Row item={i} />}
            empty={!data.start ? 'No cash is recorded yet.' : filter === 'All' && name === '' ? 'Nothing has changed it since.' : 'Nothing of this kind has changed it.'} />
        </>
      )}
    </Screen>
  );
}
