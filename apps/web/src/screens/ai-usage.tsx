import type { AiUsage as Data } from '@pentad/shared/schemas';
import { ukDay } from '@pentad/core/format';
import { AGENTS, Heading, LinkRow } from '../components/parts.tsx';
import { Screen, Skeleton } from '../components/screen.tsx';
import { Short } from '../components/short.tsx';
import { Link } from '../router.tsx';
import { runPath } from '../routes.ts';
import { aiCost } from '../words.ts';

type Day = Data['days'][number];
type Count = NonNullable<Day['count']>;
const calls = (n: number): string => `${n} ${n === 1 ? 'call' : 'calls'}`;
const WHO = { fundamentals: AGENTS.fundamentals.name, sentiment: AGENTS.sentiment.name, manager: AGENTS.manager.name, other: 'Other' } as const;
const agents = ({ agents: of }: Count): string => (Object.keys(WHO) as (keyof typeof WHO)[]).filter(k => of[k] > 0).map(k => `${WHO[k]} ${aiCost(of[k])}`).join(' · ');

/** Days one after the other without a count stand in one row. */
const rowsOf = (days: readonly Day[]): (Day & { until: string })[] => days.reduce<(Day & { until: string })[]>((rows, d) => {
  const last = rows.at(-1);
  if (!d.count && last && !last.count) last.until = d.date; else rows.push({ ...d, until: d.date });
  return rows;
}, []);

const Counted = ({ date, count, asOf }: { date: string; count: Count; asOf: string }) => {
  const [only, ...more] = count.runs, evening = more.length === 0 ? only?.id ?? null : null;
  const row = (
    <>
      <div className="row-main">
        <div className="tk">{ukDay(date, asOf)}</div><div className="sub">{agents(count)}</div>
        {count.at_most > 0 && <p className="rn-line">{`${calls(count.at_most)} counted at the most`}</p>}
      </div>
      <div className="row-num"><div className="num">{aiCost(count.micro)}</div><div className="sub">{calls(count.calls)}</div></div>
    </>
  );
  if (evening !== null) return <Link className="row cost" to={runPath(evening)}>{row}</Link>;
  return (
    <>
      <div className="row cost">{row}</div>
      {count.runs.map(r => {
        const part = <><span className="row-main">{r.id === null ? 'Outside an evening run' : 'Evening run'}</span><span>{`${aiCost(r.micro)} · ${calls(r.calls)}`}</span></>;
        return r.id === null ? <div key="none" className="row cost-run">{part}</div> : <Link key={r.id} className="row cost-run" to={runPath(r.id)}>{part}</Link>;
      })}
    </>
  );
};

const Ready = ({ data: { days, month, limit_micro: limit, as_of } }: { data: Data }) => {
  const today = days[0]?.count ?? null;
  return (
    <>
      <div className="hero small">{month.days_counted === 0 ? '—' : aiCost(month.micro)}</div>
      <Short line={month.days_counted === 0 ? 'Nothing counted this month' : `${month.days_counted} ${month.days_counted === 1 ? 'day' : 'days'} counted since ${ukDay(month.from, as_of)}`} more={<>
        <p>Pentad counts this itself. The bill from Anthropic, who make the AI, may differ. A day on which nothing was counted may still have cost something.</p>
        <p>If Pentad never hears what a question to the AI cost, it counts the most it could have cost.</p>
        <p>Once the limit of a day is reached, the AI is asked nothing more that day.</p>
      </>} />
      <div className="card daily"><div className="daily-main">
        <div className="daily-top"><b>Today</b><b>{today ? aiCost(today.micro) : 'Nothing counted'}</b></div>
        {today && <div className="bar" aria-hidden="true"><i style={{ width: `${Math.min(100, (today.micro / limit) * 100)}%` }} /></div>}
        <div className="cta-sub">{`Limit ${aiCost(limit).replace(/00$/, '')} a day`}</div>
      </div></div>
      <Heading>Last 30 days</Heading>
      <ul className="card list wide costs">
        {rowsOf(days).map(d => <li key={d.date}>{d.count ? <Counted date={d.date} count={d.count} asOf={as_of} /> : <div className="row"><div className="row-main muted">{d.until === d.date ? ukDay(d.date, as_of) : `${ukDay(d.until, as_of)} to ${ukDay(d.date, as_of)}`}</div><span className="muted">Nothing counted</span></div>}</li>)}
      </ul>
      <LinkRow to="/agents" icon="shield-check" label="Limits" />
    </>
  );
};

/** Screen 48 (APP-248): what the AI cost by Pentad's own count. A limit is never shown as money spent (APP-213). */
export const AiUsage = () => (
  <Screen<Data> id="48-ai-usage" path="/api/ai-usage" back={{ label: 'Menu', to: '/menu' }} title={{ text: 'AI usage and costs' }} loading={<Skeleton blocks={[[38, 6], [18, 4], [75, 13], [25, 20], [407, 9, 'wide'], [44, 12]]} />}>
    {data => <Ready data={data} />}
  </Screen>
);
