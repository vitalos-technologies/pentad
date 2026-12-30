import type { Scorecard as Data, ScoreRange } from '@pentad/shared/schemas';
import { pointsAhead, signedPct, ukDay } from '@pentad/core/format';
import { AreaChart } from '../components/area-chart.tsx';
import { AgentIcon, AGENTS, Heading, Logo, tone } from '../components/parts.tsx';
import { Screen, Skeleton } from '../components/screen.tsx';
import { useAmount } from '../hidden.ts';
import { Link, useKept, oneOf } from '../router.tsx';

const RANGES: readonly (readonly [ScoreRange, string])[] = [['30', '30 days'], ['90', '90 days'], ['all', 'All']];
const CALLS = { buy: 'Buy', hold: 'Hold', sell: 'Sell' } as const;
const GRADES = { open: 'Open', right: 'Right', wrong: 'Wrong' } as const;
/** Fewer final grades than this say nothing about how good the calls are. */
const ENOUGH = 10;

const Ranges = ({ value, onChange }: { value: ScoreRange; onChange: (r: ScoreRange) => void }) => (
  <div className="seg3" role="group" aria-label="Range">{RANGES.map(([r, name]) => <button key={r} type="button" aria-pressed={r === value} onClick={() => onChange(r)}>{name}</button>)}</div>
);
const move = (bps: number): string => (bps === 0 ? 'no change' : `${bps < 0 ? 'fell' : 'rose'} ${signedPct(BigInt(Math.abs(bps)), 1).slice(1)}`);

/** What needs a word about the line: each day and name once. */
const Notes = ({ data }: { data: Data }) => {
  const days = (kinds: readonly Data['marks'][number]['kind'][]): string => [...new Set(data.marks.filter(m => kinds.includes(m.kind)).map(m => ukDay(`${m.date}T12:00:00Z`, data.as_of)))].join(', ');
  const named = (kind: 'not_explained' | 'not_comparable', word: string): string => {
    const first = new Map<string, string>();
    for (const m of data.marks) if (m.kind === kind && !first.has(m.symbol)) first.set(m.symbol, ukDay(`${m.date}T12:00:00Z`, data.as_of));
    return [...first].map(([symbol, day]) => `${symbol === 'USD' ? 'the cash' : symbol} ${word} ${day}`).join(', ');
  };
  const amount = useAmount();
  const paid = days(['paid_in', 'paid_out']), odd = named('not_explained', 'on'), apart = named('not_comparable', 'since');
  return (
    <>
      {paid && <p className="plain">{`Paid in or out on ${paid}: neither a gain nor a loss.`}</p>}
      {odd && <p className="plain">{`Not explained: ${odd}. The figures stay as they are.`}</p>}
      {apart && <p className="plain">{`Cannot be compared: ${apart}.`}</p>}
      {data.left_out.length > 0 && <p className="plain">{`Buy & hold goes without ${data.left_out.join(', ')}: no price on the first day.`}</p>}
      {data.dividends_added_cents > 0 && <p className="plain">{`Pentad includes ${amount(data.dividends_added_cents)} of dividends that Alpaca has not paid. Alpaca's own figure leaves them out.`}</p>}
    </>
  );
};

const known = (bps: number | null): string => (bps === null ? 'not known yet' : signedPct(BigInt(bps), 2));
const Ready = ({ data }: { data: Data }) => {
  const { trial, calls, pentad_bps: ours, benchmark_bps: theirs, max_drawdown_bps: fall } = data;
  if (!trial) return <p className="plain">{data.mode === 'paper' ? 'The paper trial has not started.' : 'The trial has not started.'}</p>;
  const ahead = ours === null || theirs === null ? null : ours - theirs;
  return (
    <>
      {trial.note && <p className="plain">{trial.note}</p>}
      <Link className="legend sc" to="/portfolio"><span className="lg c-lime"><i className="ln" />{`Pentad ${ours === null ? '—' : known(ours)}`}</span><span className="lg"><i className="ln dash" />{`Buy & hold ${theirs === null ? '—' : known(theirs)}`}</span></Link>
      {data.equity.pentad_cents.length > 1 ? <div className="chart"><AreaChart values={data.equity.pentad_cents} compare={data.equity.benchmark_cents} marks={data.marks.map(m => m.at)} fill={0.73} label={`Value over time: Pentad ${known(ours)}, buy and hold ${known(theirs)}.`} /></div>
        : <p className="plain">No line yet: it starts with the second US close.</p>}
      <Notes data={data} />
      <div className="card stats4">
        <div>{ahead === null ? <><b>—</b><span>Against buy & hold</span></> : <><b className={tone(ahead)}>{pointsAhead(BigInt(Math.max(ours!, theirs!)), BigInt(Math.min(ours!, theirs!))).replace('+', ahead < 0 ? '\u2212' : '+')}</b><span>{ahead < 0 ? 'Behind buy & hold' : 'Ahead of buy & hold'}</span></>}</div>
        <div>{calls.total < ENOUGH ? <><b>—</b><span>Not enough calls yet</span></> : <><b>{`${Math.round((calls.right * 100) / calls.total)}%`}</b><span>{`${calls.right} of ${calls.total} calls correct`}</span></>}{calls.let_go > 0 && <span className="let-go">{`${calls.let_go} without a final grade`}</span>}</div>
        <div>{fall === null ? <b>—</b> : <b className={tone(fall)}>{signedPct(BigInt(fall), 1)}</b>}<span>Max drawdown</span></div>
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

/** Below the ranges. Also while the figures of a range just chosen are on their way: those of another never stand under it. */
const BLOCKS = [[18, 11], [90, 8], [128, 12], [24, 21], [102, 7], [24, 13], [117, 7]] as const;
export const Scorecard = () => {
  const [range, show] = useKept<ScoreRange>('range', 'all', oneOf(RANGES.map(([r]) => r)));
  const ranges = <Ranges value={range} onChange={show} />;
  return (
    <Screen<Data> id="20-scorecard" path={`/api/scorecard?range=${range}`} title={{ text: 'Scorecard', look: 'tab', sub }} loading={<Skeleton blocks={[[39, 15], ...BLOCKS]} />} without={ranges}>
      {data => <>{ranges}{data.range === range ? <Ready data={data} /> : <Skeleton blocks={BLOCKS} />}</>}
    </Screen>
  );
};
