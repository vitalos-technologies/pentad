import type { Scorecard as Data } from '@pentad/shared/schemas';
import { pointsAhead, signedMoney, signedPct, ukDay } from '@pentad/core/format';
import { rightPct } from '@pentad/core/right-pct';
import { AreaChart } from '../components/area-chart.tsx';
import { dayWords } from '../components/finger.tsx';
import { AgentIcon, AGENTS, Heading, KeyValues, LinkRow, Logo, tone } from '../components/parts.tsx';
import { Screen, Skeleton } from '../components/screen.tsx';
import { More, Short } from '../components/short.tsx';
import { useRange } from '../components/range.tsx';
import { useAmount } from '../hidden.ts';
import { Link } from '../router.tsx';
import { priceMove } from '../words.ts';

const CALLS = { buy: 'Buy', hold: 'Hold', sell: 'Sell' } as const;
const GRADES = { open: 'Open', right: 'Right', wrong: 'Wrong' } as const;
/** Fewer final grades than this say nothing about how good the calls are. */
const ENOUGH = 10;


/** What needs a word about the line: each day and name once. */
const Notes = ({ data }: { data: Data }) => {
  const amount = useAmount();
  const days = (kinds: readonly Data['marks'][number]['kind'][]): string => [...new Set(data.marks.filter(m => kinds.includes(m.kind)).map(m => ukDay(`${m.date}T12:00:00Z`, data.as_of)))].join(', ');
  const first = (kind: 'not_explained' | 'not_comparable'): [name: string, day: string][] => {
    const found = new Map<string, string>();
    for (const m of data.marks) if (m.kind === kind && !found.has(m.symbol)) found.set(m.symbol, ukDay(`${m.date}T12:00:00Z`, data.as_of));
    return [...found].map(([symbol, day]) => [symbol === 'USD' ? 'the cash' : symbol, day]);
  };
  const paid = days(['paid_in', 'paid_out']), odd = first('not_explained'), apart = first('not_comparable');
  const all = (names: typeof odd, word: string): string => names.map(([name, day]) => `${name} ${word} ${day}`).join(', ');
  const more = (names: typeof odd): string => (names.length > 1 ? `, and ${names.length - 1} more` : '');
  const title = (name: string): string => (name === 'the cash' ? 'Cash' : name);
  const lines = [
    odd.length > 0 && `Not explained: ${all(odd, 'on')}. The figures stay as they are.`,
    apart.length > 0 && `Cannot be compared: ${all(apart, 'since')}.`,
    paid && `Paid in or out on ${paid}: neither a gain nor a loss.`,
    data.left_out.length > 0 && `Buy & hold goes without ${data.left_out.join(', ')}: no price on the first day.`,
    data.dividends_added_cents > 0 && `Pentad includes ${amount(data.dividends_added_cents)} of dividends that Alpaca has not paid. Alpaca's own figure leaves them out.`,
    data.trial?.note,
  ].filter(l => typeof l === 'string' && l !== '');
  const line = odd[0] ? `${title(odd[0][0])}, ${odd[0][1]}: not explained${more(odd)}` : apart[0] ? `${title(apart[0][0])}, since ${apart[0][1]}: not comparable${more(apart)}` : 'About this line';
  return lines.length > 0 && <Short line={line} look={odd[0] || apart[0] ? 'c-amber' : ''} more={lines.map(l => <p key={l as string}>{l}</p>)} />;
};

/** The Owner's own trades, apart from the agents' figures and below them (ADR-036, rule 18). They are no calls, so nothing here says right or wrong. */
const Own = ({ own }: { own: NonNullable<Data['own']> }) => {
  const amount = useAmount(), { buys, sales, sales_of_agents: theirs, held, closed, with_gain: won, gain_cents: gain, not_known: lost } = own;
  const beside = (n: number, what: string | false): string => (what ? `${n} \u00b7 ${what}` : String(n));
  return (
    <>
      <Heading beside={<More about="your own trades"><p>They are in no call and no check above. The line at the top is the whole account, yours included.</p>{theirs > 0 && <p>What the agents had bought is theirs until you sell it, so its gain or loss isn&rsquo;t here.</p>}</More>}>Your own trades</Heading>
      <KeyValues rows={[
        ['Bought', beside(buys, held > 0 && `${held} still held`)], ['Sold', beside(sales, theirs > 0 && `${theirs} bought by the agents`)],
        ...(closed > 0 ? [['Finished', `${closed} \u00b7 ${won || 'none'} with a gain`] as const] : []), ...(gain === null ? [] : [['Together', amount(gain, signedMoney), tone(gain)] as const]),
        ...(lost > 0 ? [['Outcome not known', String(lost), 'muted'] as const] : []),
      ]} />
    </>
  );
};

/** What this screen leads to, before the trial too. */
const Further = () => <><LinkRow to="/analytics" icon="chart-no-axes-column" label="Performance breakdown" /><LinkRow to="/portfolio-history" icon="calendar-days" label="Portfolio history" /></>;

const known = (bps: number | null): string => (bps === null ? 'not known yet' : signedPct(BigInt(bps), 2));
const Ready = ({ data }: { data: Data }) => {
  const amount = useAmount();
  const { trial, calls, pentad_bps: ours, benchmark_bps: theirs, max_drawdown_bps: fall } = data;
  if (!trial) return <><p className="plain">{data.mode === 'paper' ? 'The paper trial has not started.' : 'The trial has not started.'}</p><Further /></>;
  const ahead = ours === null || theirs === null ? null : ours - theirs;
  return (
    <>
      <Link className="legend sc" to="/portfolio"><span className="lg c-lime"><i className="ln" />{ours !== null && ours < 0 ? <span>Pentad <span className="c-coral">{known(ours)}</span></span> : `Pentad ${ours === null ? '—' : known(ours)}`}</span><span className="lg"><i className="ln dash" />{`Buy & hold ${theirs === null ? '—' : known(theirs)}`}</span></Link>
      {data.equity.pentad_cents.length > 1 ? <div className="chart"><AreaChart values={data.equity.pentad_cents} compare={data.equity.benchmark_cents} marks={data.marks.map(m => m.at)} fill={0.73} times={dayWords(data.equity.days, data.as_of)} say={amount} label={`Value over time: Pentad ${known(ours)}, buy and hold ${known(theirs)}.`} /></div>
        : <p className="plain">No line before the second US close.</p>}
      <Notes data={data} />
      <div className="card stats4">
        <div>{ahead === null ? <><b>—</b><span>Against buy & hold</span></> : <><b className={tone(ahead)}>{pointsAhead(BigInt(Math.max(ours!, theirs!)), BigInt(Math.min(ours!, theirs!))).replace('+', ahead < 0 ? '\u2212' : '+')}</b><span>{ahead < 0 ? 'Behind buy & hold' : 'Ahead of buy & hold'}</span></>}</div>
        <div>{calls.total < ENOUGH ? <><b>—</b><span>Not enough calls yet</span></> : <><b>{`${rightPct(calls.right, calls.total)}%`}</b><span>{`${calls.right} of ${calls.total} calls correct`}</span></>}{calls.let_go > 0 && <span className="let-go">{`${calls.let_go} without a final grade`}</span>}</div>
        <div>{fall === null ? <b>—</b> : <b className={tone(fall)}>{signedPct(BigInt(fall), 1)}</b>}<span>Max drawdown</span></div>
        <div><b>{`${trial.week} week${trial.week === 1 ? '' : 's'}`}</b><span className="with-i"><span>{data.mode === 'paper' ? 'Paper trial' : 'Trial'}</span><More about="the trial"><p>{`It lasts ${trial.min_weeks} to ${trial.max_weeks} weeks.`}</p></More></span></div>
      </div>
      <Heading>Check accuracy</Heading>
      <div className="acc">{data.accuracy.map(a => <Link key={a.check} className="acc-row" to="/runs/latest"><AgentIcon agent={a.check} size={24} /><span className="acc-label">{AGENTS[a.check].name}</span><span className="bar" aria-hidden="true"><i style={{ width: `${a.pct ?? 0}%` }} /></span><b>{a.pct === null ? a.says ?? '—' : `${a.pct}%`}</b></Link>)}</div>
      {data.accuracy.filter(a => a.no_opinion > 0).map(a => <p key={a.check} className="plain">{`${AGENTS[a.check].name} had nothing to judge ${a.no_opinion} time${a.no_opinion === 1 ? '' : 's'}. That isn't graded.`}</p>)}
      <Heading>Recent calls</Heading>
      {data.recent.length === 0 && <p className="plain">No calls yet.</p>}
      <div className="calls">
        {data.recent.map(c => (
          <Link key={c.id} className="call-row" to={c.grade === 'open' ? '/proposals' : '/orders'}>
            <span className="muted">{ukDay(c.at, data.as_of)}</span><Logo symbol={c.symbol} mark={c.logo} size={27} /><span className="call-title">{`${CALLS[c.action]} ${c.symbol}`}</span>
            <span className={`grade ${c.grade}`}>{c.grade === 'open' || c.move_bps === null ? GRADES[c.grade] : <><b>{GRADES[c.grade]}</b>{` \u00a0·\u00a0 ${priceMove(c.move_bps)}`}</>}</span>
          </Link>
        ))}
      </div>
      <LinkRow to="/decisions" icon="file-text" label="Every decision" />
      {data.own && <Own own={data.own} />}
      <Further />
    </>
  );
};

const sub = (d: Data): string => (d.trial ? `${d.mode === 'paper' ? 'Paper run' : 'Live run'} · Week ${d.trial.week}` : 'Not started');

/** Below the ranges. Also while the figures of a range just chosen are on their way: those of another never stand under it. */
const BLOCKS = [[18, 11], [90, 8], [128, 12], [24, 21], [102, 7], [24, 13], [117, 7], [44, 12], [44, 12], [44, 12]] as const;
export const Scorecard = () => {
  const [range, ranges] = useRange();
  return (
    <Screen<Data> id="20-scorecard" path={`/api/scorecard?range=${range}`} title={{ text: 'Scorecard', look: 'tab', sub }} loading={<Skeleton blocks={[[39, 15], ...BLOCKS]} />} without={ranges}>
      {data => <>{ranges}{data.range === range ? <Ready data={data} /> : <Skeleton blocks={BLOCKS} />}</>}
    </Screen>
  );
};
