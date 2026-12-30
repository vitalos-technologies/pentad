import type { TradeFilter, TradeRow, Trades as Data } from '@pentad/shared/schemas';
import { money, price, ukClock } from '@pentad/core/format';
import { DayList, ListRow, ListSearch } from '../components/day-list.tsx';
import { Icon } from '../components/icon.tsx';
import { Chevron, Chips, LinkRow, Logo, Tile } from '../components/parts.tsx';
import { Screen, Skeleton } from '../components/screen.tsx';
import { useAmount } from '../hidden.ts';
import { isText, oneOf, useKept } from '../router.tsx';
import { orderPath } from '../routes.ts';
import { SIDES } from '../words.ts';

const FILTERS = { All: 'all', Buys: 'buys', Sells: 'sells', Fees: 'fees' } as const satisfies Record<string, TradeFilter>;

const Row = ({ r }: { r: TradeRow }) => {
  const amount = useAmount(), of = r.name ? ` ${r.name.symbol}` : '', qty = r.qty === null ? null : `${r.qty}${r.unit ? ` ${r.unit}` : ''}`;
  const sub = r.kind === 'fee' ? [qty, r.day_only ? 'For the whole day' : `${ukClock(r.at)} UK`]
    : [`${qty ?? 'Quantity not known'}${r.price === null ? '' : ` at ${price(r.price)}`}`, r.part && `Part ${r.part.n} of ${r.part.of}`, r.order_id === null && 'Outside Pentad', !r.day_only && `${ukClock(r.at)} UK`];
  return (
    <ListRow mark={r.name ? <Logo symbol={r.name.symbol} mark={r.name.logo} size={33} /> : <Tile icon="file-text" size={33} />} text={r.kind === 'fee' ? `${r.returned ? 'Fee paid back' : 'Fee'}${r.name ? `:${of}` : ''}` : `${SIDES[r.side!]}${of}`}
      sub={sub.filter(Boolean).join(' · ')} right={r.amount_cents === null ? '—' : amount(r.amount_cents, money)} to={r.order_id && orderPath(r.order_id)} />
  );
};

export const Trades = () => {
  const [filter, show] = useKept<keyof typeof FILTERS>('filter', 'All', oneOf(Object.keys(FILTERS)));
  const [name, choose] = useKept('name', new URLSearchParams(window.location.search).get('name') ?? '', isText);
  const query = `filter=${FILTERS[filter]}${name === '' ? '' : `&name=${encodeURIComponent(name)}`}`, path = `/api/trades?${query}`;
  return (
    <Screen<Data> id="30-trades" path={path} back={{ label: 'Order history', to: '/orders' }} title={{ text: 'Trade ledger' }}
      chooses={<><ListSearch label="Find a name" value={name} onChange={choose} /><Chips label="Kind" chips={Object.keys(FILTERS) as (keyof typeof FILTERS)[]} value={filter} onChange={show} /></>} loading={<Skeleton blocks={[[83, 14, 'wide'], [135, 14, 'wide'], [44, 12, 'wide'], [44, 12, 'wide']]} />}>
      {(data, offline) => (
        <>
          <DayList key={query} first={data} older={next => `${path}&before=${encodeURIComponent(next)}`} offline={offline} empty={filter === 'All' && name === '' ? 'Nothing was bought or sold yet.' : 'Nothing matches.'} row={r => <Row r={r} />} />
          {data.items.length > 0 && <a className="card linkrow wide" href={`/api/trades/export.csv?${query}`} download><span className="lr-ic"><Icon name="download" size={24} /></span><b>Export this list</b><span className="lr-right">CSV</span><Chevron /></a>}
          <LinkRow to="/closed-positions" icon="briefcase-business" label="Closed positions" look="wide" />
        </>
      )}
    </Screen>
  );
};
