import type { ClosedPosition, ClosedPositions as Data } from '@pentad/shared/schemas';
import { signedMoney, signedPct, ukDay, ukDaysAhead } from '@pentad/core/format';
import { DayList, inLine, ListRow } from '../components/day-list.tsx';
import { LinkRow, Logo, tone } from '../components/parts.tsx';
import { Screen, Skeleton } from '../components/screen.tsx';
import { Short } from '../components/short.tsx';
import { useAmount } from '../hidden.ts';

const PATH = '/api/closed-positions';
/** How long, from the first buy to the last sale, by the days of London. */
const length = (r: ClosedPosition, asOf: string): string => {
  if (r.from === null) return 'No record of the buy';
  const days = ukDaysAhead(r.at, r.from);
  return days === 0 ? 'Bought the same day' : `Held ${days} ${days === 1 ? 'day' : 'days'}, from ${ukDay(r.from, asOf)}`;
};

const Row = ({ r, asOf }: { r: ClosedPosition; asOf: string }) => {
  const amount = useAmount();
  const sub = [length(r, asOf), r.gain_cents === null ? 'Outcome not known' : r.gain_bps !== null && signedPct(BigInt(r.gain_bps), 2), `${r.fills} ${r.fills === 1 ? 'fill' : 'fills'}`];
  return <ListRow mark={<Logo symbol={r.name.symbol} mark={r.name.logo} size={33} />} text={r.name.symbol} sub={inLine(sub)} to={`/trades?name=${encodeURIComponent(r.name.symbol)}`}
    right={r.gain_cents === null ? '—' : <span className={tone(r.gain_cents)}>{amount(r.gain_cents, signedMoney)}</span>} />;
};

export const ClosedPositions = () => (
  <Screen<Data> id="31-closed-positions" path={PATH} back={{ label: 'Order history', to: '/orders' }} title={{ text: 'Closed positions' }} loading={<Skeleton blocks={[[35, 12], [101, 14, 'wide'], [44, 12, 'wide'], [44, 12, 'wide']]} />}>
    {(data, offline) => (
      <>
        <Short line="Before fees and dividends" more={<p>Each line is one holding, from the day you first bought it until nothing of it was left. Fees and dividends are not in the figure.</p>} />
        {data.not_told.length > 0 && <Short look="c-amber" line={`No record of how ${data.not_told.join(', ')} went`} more={<p>You no longer hold any of it, but Pentad has no record of a sale that explains that.</p>} />}
        <DayList first={data} older={next => `${PATH}?before=${encodeURIComponent(next)}`} offline={offline} empty="Nothing closed yet." row={r => <Row r={r} asOf={data.as_of} />} />
        <LinkRow to="/trades" icon="arrow-left-right" label="Trade ledger" look="wide" />
        <LinkRow to="/profit-loss" icon="trending-up" label="Profit and loss" look="wide" />
      </>
    )}
  </Screen>
);
