import type { Decision, DecisionJournal as Data } from '@pentad/shared/schemas';
import { plainPct, price, ukClock, ukWhen } from '@pentad/core/format';
import { DayList, ListRow } from '../components/day-list.tsx';
import { Chevron, Chips, Credit, Logo } from '../components/parts.tsx';
import { Screen, Skeleton } from '../components/screen.tsx';
import { Short } from '../components/short.tsx';
import { Link, oneOf, useKept } from '../router.tsx';
import { orderPath, reportPath, runPath } from '../routes.ts';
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
type Idea = NonNullable<Decision['proposal']>;
/** The checks it failed, after a colon. */
const which = ({ failed }: Idea): string => (failed.length > 0 ? `: ${failed.map(f => f.label).join(', ')}` : '');
/** What became of a proposal, in one short line. That it passed the limits is only said behind the "i": what matters there is when it did not. */
const end = (p: Idea): string => (p.status === 'blocked' ? `Blocked${which(p)}` : p.status === 'failed_recheck' ? `A check failed${which(p)}` : p.status === 'awaiting_approval' ? 'Waiting for your answer' : p.status === 'expired' ? expired(p) : p.answer ? ANSWERS[p.answer.what] : 'Passed the limits');

/** One decision and what became of it. Why it was made, and the steps between, stand behind the "i" (ADR-029). */
const Row = ({ d, asOf }: { d: Decision; asOf: string }) => {
  const { proposal: p, order: o, grade: g } = d;
  return (
    <div className="decision">
      <ListRow mark={<Logo symbol={d.symbol} mark={d.logo} size={33} />} text={`${CALLS[d.call]} ${d.symbol}${d.weight_bps === null ? '' : ` · ${plainPct(BigInt(d.weight_bps))} of portfolio`}`} sub={`${ukClock(d.at)} UK${d.practice ? ' · Practice' : ''}`} to={d.has_report ? reportPath(d.run_id, d.symbol) : runPath(d.run_id)} />
      <div className="became">
        <Short line={p ? end(p) : 'Why'} more={<>
          <p>{d.reason ?? 'Its reason is not stored.'}{d.note && ` ${d.note}`}</p>
          {p && p.status !== 'blocked' && <p>{p.status === 'failed_recheck' ? 'It passed all your limits at first.' : 'It passed all your limits.'}</p>}
          {p?.answer && <p>{`${ANSWERS[p.answer.what]}: ${ukWhen(p.answer.at, asOf).replace('Today', 'today')} UK.`}</p>}
        </>} />
        {o && <Link className="became-order" to={orderPath(o.id)}><span>{`${orderState(o)[0]}: ${o.filled_qty} of ${o.qty}${o.avg_fill_price === null ? '' : ` at ${price(o.avg_fill_price)}`}`}</span><Chevron /></Link>}
        {g && <p>{g.let_go ? 'Counted as ' : g.of === 'trade' ? 'Trade ' : 'Call '}<b className={`grade ${g.grade}`}>{g.grade}</b>{g.let_go ? ': no prices came' : `${g.move_bps === null ? '' : `: ${priceMove(g.move_bps)}`}${g.final ? '' : ' so far'}`}</p>}
      </div>
    </div>
  );
};

/** Screen 34 (APP-234): each call of the manager, a Hold too, through the limits, the Owner's answer, the order and the grade. */
export const DecisionJournal = () => {
  const [filter, choose] = useKept<Filter>('filter', 'All', oneOf(FILTERS));
  return (
    <Screen<Data> id="34-decision-journal" path={address(filter)} back={{ label: 'Menu', to: '/menu' }} title={{ text: 'Decision journal' }} chooses={<Chips label="Show" chips={FILTERS} value={filter} onChange={choose} />} loading={<Skeleton blocks={[[118, 14, 'wide'], [139, 14, 'wide'], [139, 14, 'wide']]} />}>
      {(data, offline) => <><DayList key={filter} first={data} older={before => address(filter, before)} offline={offline} empty={EMPTY[filter]} row={d => <Row d={d} asOf={data.as_of} />} /><Credit of={data.credit} /></>}
    </Screen>
  );
};
