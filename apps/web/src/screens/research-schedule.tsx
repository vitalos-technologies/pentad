import type { Schedule as Data } from '@pentad/shared/schemas';
import { ukClock, ukDay, ukDaysAhead, ukLongDay, ukWhen } from '@pentad/core/format';
import { Icon } from '../components/icon.tsx';
import { Chevron, Heading, LinkRow } from '../components/parts.tsx';
import { Screen, Skeleton } from '../components/screen.tsx';
import { Link } from '../router.tsx';
import { runPath } from '../routes.ts';

const MISSED: Record<Data['missed'][number]['what'], string> = { no_run: 'There was no run', failed: 'The run failed', not_whole: 'The run was incomplete', late: 'Late: the run has not finished yet', not_finished: 'The run did not finish' };
/** Those that are no failure, or not one yet. */
const MILD: readonly string[] = ['not_whole', 'late'];
const COVERS: Record<Data['runs'][number]['covers'], string> = { all: 'Shares and coins', coins: 'Coins only', not_known: 'Coins. Not known yet whether New York is open' };
/** "Friday, 1 Jan", with the year when it is another one than now. */
const longDay = (day: string, asOf: string): string => { const at = `${day}T12:00:00Z`; return `${ukLongDay(at).split(',')[0]!}, ${ukDay(at, asOf)}`; };

const Ready = ({ data }: { data: Data }) => (
  <>
    <p className="plain">{`One run each day at ${data.run_time} UK.`}</p>
    <Heading right={<span className="muted">UK time</span>}>Next runs</Heading>
    <ul className="card list wide">
      {data.runs.map(r => (
        <li key={r.day} className="row">
          <div className="row-main"><div className="ev-title">{['Today', 'Tomorrow'][ukDaysAhead(r.at, data.as_of)] ?? longDay(r.day, data.as_of)}</div><div className="sub wraps">{`${COVERS[r.covers]}${r.closed ? `: ${r.closed}` : ''}`}</div></div>
          <b className="num">{ukClock(r.at)}</b>
        </li>
      ))}
    </ul>
    <Heading>Last complete run</Heading>
    {data.last_good ? <LinkRow to={runPath(data.last_good.id)} icon="circle-check" label={`${ukWhen(data.last_good.at, data.as_of)} UK`} look="flush" /> : <p className="plain">No run has been complete yet.</p>}
    <Heading>{`Missed or late in the last ${data.looked_back_days} days`}</Heading>
    {!data.has_list ? <p className="plain">There is no list of names yet, so no run was due.</p> : data.missed.length === 0 ? <p className="plain">None.</p> : (
      <ul className="card list wide">
        {data.missed.map(m => {
          const text = <><span className={MILD.includes(m.what) ? 'c-amber' : 'c-coral'}><Icon name={MILD.includes(m.what) ? 'info' : 'circle-x'} size={24} /></span><div className="row-main"><div className="ev-title">{longDay(m.day, data.as_of)}</div><div className="sub wraps">{MISSED[m.what]}</div></div></>;
          return <li key={m.day}>{m.run_id === null ? <div className="row">{text}</div> : <Link className="row" to={runPath(m.run_id)}>{text}<Chevron /></Link>}</li>;
        })}
      </ul>
    )}
    <Heading>New York is closed</Heading>
    {data.closed_days.length > 0 && <ul className="card list wide">{data.closed_days.map(d => <li key={d.day} className="row"><div className="row-main"><div className="ev-title">{longDay(d.day, data.as_of)}</div><div className="sub wraps">{d.name}</div></div></li>)}</ul>}
    <p className="plain">{`And at weekends. The exchange has published its days up to ${ukDay(`${data.closed_known_until}T12:00:00Z`, data.as_of)}.`}</p>
    <LinkRow to="/runs/latest" icon="agents" label="Daily run" />
  </>
);

/** Screen 35 (APP-235). Read only: a run is not started from here. */
export const ResearchSchedule = () => (
  <Screen<Data> id="35-research-schedule" path="/api/schedule" back={{ label: 'Menu', to: '/menu' }} title={{ text: 'Research schedule', look: 'compact' }} loading={<Skeleton blocks={[[18, 12], [22, 20], [391, 9, 'wide'], [22, 20], [44, 0], [22, 20], [18, 12], [22, 20], [169, 9, 'wide'], [34, 12], [44, 12]]} />}>
    {data => <Ready data={data} />}
  </Screen>
);
