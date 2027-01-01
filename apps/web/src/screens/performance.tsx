import type { Performance as Data } from '@pentad/shared/schemas';
import { signedMoney, ukDay } from '@pentad/core/format';
import { rightPct } from '@pentad/core/right-pct';
import { AGENTS, Heading, tone } from '../components/parts.tsx';
import { useRange } from '../components/range.tsx';
import { Screen, Skeleton } from '../components/screen.tsx';
import { More, Short } from '../components/short.tsx';
import { useAmount } from '../hidden.ts';

interface Hits { right: number; final: number; ranked: boolean }
interface Earned { gain_cents: number; sales: number; ranked: boolean }
const plural = (n: number, one: string): string => `${n} ${one}${n === 1 ? '' : 's'}`;

/** One table: what it is of, its figure, and the number of cases beside it. */
const Table = ({ title, rows, none }: { title: string; none: string; rows: { label: string; figure: string; look: string; cases: string }[] }) => (
  <>
    <h3 className="table-title">{title}</h3>
    {rows.length === 0 ? <p className="plain">{none}</p> : (
      <dl className="card kv">{rows.map(r => <div key={r.label} className="kv-row"><dt>{r.label}</dt><dd className="pair"><span className="muted">{r.cases}</span>{r.figure && <span className={r.look} data-fig="">{r.figure}</span>}</dd></div>)}</dl>
    )}
  </>
);

const Ready = ({ data }: { data: Data }) => {
  const amount = useAmount(), { period, right, earned, enough } = data, day = (d: string): string => ukDay(`${d}T12:00:00Z`, data.as_of);
  if (!period) return <p className="plain">Starts with the second US close.</p>;
  const hit = (label: string, h: Hits) => ({ label, figure: h.ranked ? `${rightPct(h.right, h.final)}%` : '', look: '', cases: h.final === 0 ? 'None final yet' : `${h.right} of ${h.final} right` });
  const got = (label: string, e: Earned) => ({ label, figure: amount(e.gain_cents, signedMoney), look: tone(e.gain_cents), cases: plural(e.sales, 'sale') });
  return (
    <>
      <Short line={`${day(period.from)} to ${day(period.to)}`} more={<p>{`With fewer than ${enough} cases there is only the count, and those rows are in the order of their names: a few cases say little.`}</p>} />
      <Heading beside={<More about="right and wrong"><p>A call or a check is right or wrong by what the price did after it. That says nothing of money.</p></More>}>How often it was right</Heading>
      <Table title="By check" none="No check is final yet." rows={right.checks.map(c => hit(AGENTS[c.check].name, c))} />
      <Table title="Calls by stock" none="No call is final yet." rows={right.names.map(n => hit(n.symbol, n))} />
      {right.sectors.length > 0 && <Table title="Calls by sector" none="" rows={right.sectors.map(s => hit(s.label, s))} />}
      <Heading beside={<More about="what the trades earned"><p>Gains made by selling and those still open, without dividends and fees.</p></More>}>What the trades earned</Heading>
      <Table title="By stock" none="Nothing was held in this time." rows={earned.names.map(n => got(n.symbol, n))} />
      {earned.sectors.length > 0 && <Table title="By sector" none="" rows={earned.sectors.map(s => got(s.label, s))} />}
      {earned.left_out.length > 0 && <Short look="c-amber" line={`Left out: ${earned.left_out.join(', ')}`} more={<p>The number held fits no record.</p>} />}
    </>
  );
};

/** Below the ranges. Also while the figures of a range just chosen are on their way: those of another never stand under it. */
const BLOCKS = [[18, 12], [25, 20], [90, 39], [62, 39], [25, 20], [118, 39], [118, 39]] as const;
export const Performance = () => {
  const [range, ranges] = useRange();
  return (
    <Screen<Data> id="43-analytics" path={`/api/performance?range=${range}`} back={{ label: 'Scorecard', to: '/scorecard' }} title={{ text: 'Performance breakdown', look: 'compact' }} loading={<Skeleton blocks={[[39, 15], ...BLOCKS]} />} without={ranges}>
      {data => <>{ranges}{data.range === range ? <Ready data={data} /> : <Skeleton blocks={BLOCKS} />}</>}
    </Screen>
  );
};
