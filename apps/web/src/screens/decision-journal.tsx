import type { Decision, DecisionJournal as Data } from '@pentad/shared/schemas';
import { plainPct, price, ukClock, ukWhen } from '@pentad/core/format';
import { DayList, ListRow } from '../components/day-list.tsx';
import { Chevron, Chips, Credit, Logo } from '../components/parts.tsx';
import { Screen, Skeleton } from '../components/screen.tsx';
import { Link, oneOf, useKept } from '../router.tsx';
import { orderPath, reportPath } from '../routes.ts';
import { expired, orderState, priceMove } from '../words.ts';

const FILTERS = ['All', 'Buy or sell'] as const;
type Filter = (typeof FILTERS)[number];
const EMPTY: Record<Filter, string> = { All: 'No decision has been made yet.', 'Buy or sell': 'No decision to buy or sell yet.' };
const address = (filter: Filter, before?: string): string => {
  const asked = new URLSearchParams({ ...(filter !== 'All' && { only: 'trades' }), ...(before !== undefined && { before }) }).toString();
  return `/api/decisions${asked && `?${asked}`}`;
};

const CALLS = { buy: 'Buy', hold: 'Hold', sell: 'Sell' } as const;
const ANSWERS = { approved: 'You approved it', confirmed: 'You confirmed it', skipped: 'You skipped it' } as const;

/** The checks it failed, after a colon. */
const which = ({ failed }: NonNullable<Decision['proposal']>): string => (failed.length > 0 ? `: ${failed.map(f => f.label).join(', ')}` : '');

/** One decision and what became of it, in the order in which it happened. */
const Row = ({ d, asOf }: { d: Decision; asOf: string }) => {
  const { proposal: p, order: o, grade: g } = d;
  return (
    <div className="decision">
      <ListRow mark={<Logo symbol={d.symbol} mark={d.logo} size={33} />} text={`${CALLS[d.call]} ${d.symbol}${d.weight_bps === null ? '' : ` · ${plainPct(BigInt(d.weight_bps))} of portfolio`}`} sub={`${ukClock(d.at)} UK${d.practice ? ' · Practice' : ''}`} to={reportPath(d.run_id, d.symbol)} />
      <div className="became">
        <p>{d.reason ?? 'Its reason is not stored.'}{d.note && ` ${d.note}`}</p>
        {p && <p>{p.status === 'blocked' ? `Blocked by the limits${which(p)}.` : 'Passed the limits.'}</p>}
        {p?.answer && <p>{`${ANSWERS[p.answer.what]}: ${ukWhen(p.answer.at, asOf).replace('Today', 'today')} UK.`}</p>}
        {p?.status === 'failed_recheck' && <p>{`Then a check failed${which(p)}.`}</p>}
        {p?.status === 'awaiting_approval' && <p>Waiting for your answer.</p>}
        {p?.status === 'expired' && <p>{`${expired(p)}.`}</p>}
        {o && <Link className="became-order" to={orderPath(o.id)}><span>{`Order: ${orderState(o)[0].toLowerCase()}, ${o.filled_qty} of ${o.qty}${o.avg_fill_price === null ? '' : ` at ${price(o.avg_fill_price)}`}`}</span><Chevron /></Link>}
        {g && <p>{g.of === 'trade' ? 'The trade: ' : 'The call: '}<b className={`grade ${g.grade}`}>{g.grade}</b>{g.let_go ? ', because its prices never came.' : `${g.move_bps === null ? '' : `, the price ${priceMove(g.move_bps).replace('no change', 'did not change')}`}${g.final ? '.' : ' so far.'}`}</p>}
      </div>
    </div>
  );
};

/** Screen 34 (APP-234): each call of the manager, a Hold too, through the limits, the Owner's answer, the order and the grade. */
export const DecisionJournal = () => {
  const [filter, choose] = useKept<Filter>('filter', 'All', oneOf(FILTERS));
  return (
    <Screen<Data> id="34-decision-journal" path={address(filter)} back={{ label: 'Menu', to: '/menu' }} title={{ text: 'Decision journal' }} chooses={<Chips label="Show" chips={FILTERS} value={filter} onChange={choose} />} loading={<Skeleton blocks={[[155, 14, 'wide'], [135, 14, 'wide'], [135, 14, 'wide']]} />}>
      {(data, offline) => <><DayList key={filter} first={data} older={before => address(filter, before)} offline={offline} empty={EMPTY[filter]} row={d => <Row d={d} asOf={data.as_of} />} /><Credit of={data.credit} /></>}
    </Screen>
  );
};
