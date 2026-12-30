import type { Run as Data } from '@pentad/shared/schemas';
import { plainPct, ukClock, ukDay, ukDaysAhead } from '@pentad/core/format';
import { Icon } from '../components/icon.tsx';
import { AgentIcon, AGENTS, ArrowButton, Credit, Heading, LinkRow, Logo, RUN_STATES, type Agent } from '../components/parts.tsx';
import { Screen, Skeleton } from '../components/screen.tsx';
import { More, Short } from '../components/short.tsx';
import { Link } from '../router.tsx';
import { apiPath, assetPath, proposalPath, researchPath, runPath } from '../routes.ts';
import { expired, nextEvening, what } from '../words.ts';

type Run = NonNullable<Data['run']>;
/** What waits for the Owner's own hand stands in sight whatever else was missing. */
const ASKS = /reached no phone|no key yet/;
/** Of the others the worst is said without a tap: what kept the run from its work, then what is held, then the decision. The others keep their order. */
const WORST = [/could not start|broke off|no list of names/i, /hold at Alpaca/, /loss of the day/, /portfolio manager|into proposals/, /researched/];
const rank = (m: string): number => { const at = WORST.findIndex(w => w.test(m)); return at === -1 ? WORST.length : at; };
const RESULT: Record<Exclude<Run['proposals'][number]['status'], 'expired'>, string> = {
  awaiting_approval: 'Awaiting approval', approved: 'Approved by you', blocked: 'Blocked', skipped: 'Skipped by you', confirmed: 'Sent', failed_recheck: 'A check failed at approval', closed: 'Closed',
};
/** "Tomorrow, 21:15 UK": the day in words when it is near. */
const nextRun = (at: string, asOf: string): string => {
  return `${['Today', 'Tomorrow'][ukDaysAhead(at, asOf)] ?? ukDay(at, asOf)}, ${ukClock(at)} UK`;
};

const Result = ({ run }: { run: Run }) => {
  const [first, ...more] = run.proposals;
  if (!first) return run.status === 'running' || run.status === 'scheduled' ? <Short line="Not decided yet" /> : <Short line="No trade today" more={run.no_trade && <p>{run.no_trade}</p>} />;
  return (
    <Link className="card cta slim" to={first.status === 'blocked' ? proposalPath(first.id, 'risk') : '/proposals'}>
      <Logo symbol={first.symbol} mark={first.logo} size={38} />
      <div className="cta-text"><div className="cta-title">{more.length ? `${run.proposals.length} proposals` : what(first)}</div><div className="cta-sub">{more.length ? run.proposals.map(what).join(', ') : `${first.weight_bps === null ? '' : `${plainPct(BigInt(first.weight_bps))} of portfolio · `}${first.status === 'expired' ? expired(first) : RESULT[first.status]}`}</div></div>
      <ArrowButton />
    </Link>
  );
};

const Ready = ({ data: { run, next_run_at, as_of, credit } }: { data: Data }) => {
  const next = <div className="nextrun"><Icon name="clock" /><b>Next run</b><span className="muted">{nextRun(next_run_at, as_of)}</span></div>;
  const schedule = <LinkRow to="/schedule" icon="calendar" label="Research schedule" />;
  if (!run) return <><p className="plain">{`The first run is ${nextEvening(as_of)}.`}</p>{next}{schedule}</>;
  const [title, icon, tone] = RUN_STATES[run.status];
  const asks = run.missing.filter(m => ASKS.test(m)), [worst, ...others] = run.missing.filter(m => !ASKS.test(m)).sort((a, b) => rank(a) - rank(b));
  const minutes = run.finished_at === null ? null : Math.max(1, Math.round((Date.parse(run.finished_at) - Date.parse(run.started_at)) / 60_000));
  const chart = run.proposals[0] ? assetPath(run.proposals[0].symbol, '/chart') : '/discover';
  // Sentiment has no place of its own to open (design/navigation.md).
  const places: Record<Agent, string | null> = { fundamentals: '/news', sentiment: null, technicals: chart, manager: '/proposals', risk: '/agents' };
  return (
    <>
      <div className="card runcard">
        <div className="run-top"><span className={tone}><Icon name={icon} size={36} weight={1.8} /></span><div><h2 className="run-title">{title}</h2><div className="sub">{`${ukDay(run.started_at, as_of)} · ${ukClock(run.started_at)}${run.finished_at ? `–${ukClock(run.finished_at)}` : ''} UK`}</div></div></div>
        <div className="stats3"><div><b>{`${run.done}/${run.total}`}</b><span>Assets</span></div><i className="vr" /><div><b>{minutes === null ? '—' : `${minutes} min`}</b><span>Duration</span></div><i className="vr" /><div><b>{run.proposals.length}</b><span>{run.proposals.length === 1 ? 'Proposal' : 'Proposals'}</span></div></div>
      </div>
      {run.coins_only && <p className="plain">US market closed: coins only</p>}
      {run.status === 'failed' && run.last_good_id && <p className="plain"><Link className="c-lime" to={runPath(run.last_good_id)}>Open the last good run</Link></p>}
      <Heading beside={run.timeline.length > 0 && <More about="the steps"><ul>{run.timeline.map(t => <li key={t.agent}><b>{AGENTS[t.agent].name}</b>{` ${t.note}`}</li>)}</ul></More>}>Run timeline</Heading>
      <ol className="timeline icons">
        {run.timeline.map(t => {
          const row = <><AgentIcon agent={t.agent} size={24} /><div className="row-main"><div className="tl-title">{AGENTS[t.agent].name}</div>{!t.well && <div className="sub">{t.note}</div>}</div><span className="tl-time">{t.at ? ukClock(t.at) : ''}</span></>;
          const to = places[t.agent];
          return <li key={t.agent}>{to ? <Link className="tl-row" to={to}>{row}</Link> : <div className="tl-row">{row}</div>}</li>;
        })}
      </ol>
      {asks.map(m => <p key={m} className="sub c-amber">{m}</p>)}
      {worst && <Short look="c-amber" line={`${worst}${others.length > 0 ? ` And ${others.length} more.` : ''}`} more={others.length > 0 && <ul>{others.map(m => <li key={m}>{m}</li>)}</ul>} />}
      <Heading>Result</Heading>
      <Result run={run} />
      {next}
      {(run.status === 'complete' || run.status === 'degraded') && <LinkRow to={researchPath(run.id)} icon="file-text" label="Every name of this run" />}
      {schedule}
      <Credit of={credit} />
    </>
  );
};

export const DailyRun = ({ id }: { id: string }) => (
  <Screen<Data> id="14-daily-run" path={apiPath('runs', id)} back={{ label: 'Agents', to: '/agents' }} title={{ text: 'Daily run' }} missing="There is no such run." loading={<Skeleton blocks={[[121, 4], [23, 15], [208, 6], [23, 15], [59, 6], [32, 14], [44, 12], [44, 12]]} />}>
    {data => <Ready data={data} />}
  </Screen>
);
