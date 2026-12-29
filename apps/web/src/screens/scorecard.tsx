import { useState } from 'react';
import type { Scorecard as Data, ScoreRange } from '@pentad/shared/schemas';
import { pointsAhead, signedPct, ukDay } from '@pentad/core/format';
import { AreaChart } from '../components/area-chart.tsx';
import { AgentIcon, AGENTS, Heading, Logo, tone } from '../components/parts.tsx';
import { Screen, Skeleton } from '../components/screen.tsx';
import { Link } from '../router.tsx';

const RANGES: readonly (readonly [ScoreRange, string])[] = [['30', '30 days'], ['90', '90 days'], ['all', 'All']];
const CALLS = { buy: 'Buy', hold: 'Hold', sell: 'Sell' } as const;
const GRADES = { open: 'Open', right: 'Right', wrong: 'Wrong' } as const;
/** Fewer final grades than this say nothing about how good the calls are. */
const ENOUGH = 10;

const Ranges = ({ value, onChange }: { value: ScoreRange; onChange: (r: ScoreRange) => void }) => (
  <div className="seg3" role="group" aria-label="Range">{RANGES.map(([r, name]) => <button key={r} type="button" aria-pressed={r === value} onClick={() => onChange(r)}>{name}</button>)}</div>
);
const move = (bps: number): string => (bps === 0 ? 'no change' : `${bps < 0 ? 'fell' : 'rose'} ${signedPct(BigInt(Math.abs(bps)), 1).slice(1)}`);

const Ready = ({ data }: { data: Data }) => {
  const { trial, calls } = data;
  const pentad = signedPct(BigInt(data.pentad_bps), 2), hold = signedPct(BigInt(data.benchmark_bps), 2);
  const ahead = data.pentad_bps - data.benchmark_bps;
  if (!trial) return <p className="plain">{data.mode === 'paper' ? 'The paper trial has not started.' : 'The trial has not started.'}</p>;
  return (
    <>
      {trial.note && <p className="plain">{trial.note}</p>}
      <Link className="legend sc" to="/portfolio"><span className="lg c-lime"><i className="ln" />{`Pentad ${pentad}`}</span><span className="lg"><i className="ln dash" />{`Buy & hold ${hold}`}</span></Link>
      <div className="chart"><AreaChart values={data.equity.pentad_cents} compare={data.equity.benchmark_cents} fill={0.73} label={`Value over time: Pentad ${pentad}, buy and hold ${hold}.`} /></div>
      <div className="card stats4">
        <div><b className={tone(ahead)}>{pointsAhead(BigInt(Math.max(data.pentad_bps, data.benchmark_bps)), BigInt(Math.min(data.pentad_bps, data.benchmark_bps))).replace('+', ahead < 0 ? '\u2212' : '+')}</b><span>{ahead < 0 ? 'Behind buy & hold' : 'Ahead of buy & hold'}</span></div>
        <div>{calls.total < ENOUGH ? <><b>—</b><span>Not enough calls yet</span></> : <><b>{`${Math.round((calls.right * 100) / calls.total)}%`}</b><span>{`${calls.right} of ${calls.total} calls correct`}</span></>}</div>
        <div><b className={tone(data.max_drawdown_bps)}>{signedPct(BigInt(data.max_drawdown_bps), 1)}</b><span>Max drawdown</span></div>
        <div><b>{`${trial.week} week${trial.week === 1 ? '' : 's'}`}</b><span>{`${trial.min_weeks}–${trial.max_weeks} week ${data.mode === 'paper' ? 'paper ' : ''}trial`}</span></div>
      </div>
      <Heading>Check accuracy</Heading>
      <div className="acc">{data.accuracy.map(a => <Link key={a.check} className="acc-row" to="/runs/latest"><AgentIcon agent={a.check} size={24} /><span className="acc-label">{AGENTS[a.check].name}</span><span className="bar" aria-hidden="true"><i style={{ width: `${a.pct ?? 0}%` }} /></span><b>{a.pct === null ? '—' : `${a.pct}%`}</b></Link>)}</div>
      <Heading>Recent calls</Heading>
      {data.recent.length === 0 && <p className="plain">No calls yet.</p>}
      <div className="calls">
        {data.recent.map(c => (
          <Link key={c.id} className="call-row" to={c.grade === 'open' ? '/proposals' : '/orders'}>
            <span className="muted">{ukDay(c.at, data.as_of)}</span><Logo symbol={c.symbol} mark={c.logo} size={27} /><span className="call-title">{`${CALLS[c.action]} ${c.symbol}`}</span>
            <span className={`grade ${c.grade}`}>{c.grade === 'open' || c.move_bps === null ? GRADES[c.grade] : <><b>{GRADES[c.grade]}</b>{` \u00a0·\u00a0 ${move(c.move_bps)}`}</>}</span>
          </Link>
        ))}
      </div>
    </>
  );
};

const sub = (d: Data): string => (d.trial ? `${d.mode === 'paper' ? 'Paper run' : 'Live run'} · Week ${d.trial.week}` : 'Not started');

export const Scorecard = () => {
  const [range, show] = useState<ScoreRange>('all');
  const ranges = <Ranges value={range} onChange={show} />;
  return (
    <Screen<Data> id="20-scorecard" path={`/api/scorecard?range=${range}`} title={{ text: 'Scorecard', look: 'tab', sub }} loading={<Skeleton blocks={[[39, 15], [18, 11], [90, 8], [128, 12], [24, 21], [102, 7], [24, 13], [117, 7]]} />} without={ranges}>
      {data => <>{ranges}<Ready data={data} /></>}
    </Screen>
  );
};
