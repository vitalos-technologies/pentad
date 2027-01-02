import type { IntelScorecard as Score, IntelSources as Data } from '@pentad/shared/schemas';
import { AI_WORDS, HEADLINE_WORDS, READING_WORDS, SOURCE_WORDS } from '@pentad/shared/intel-words';
import { grouped, money, signedPct, ukDay } from '@pentad/core/format';
import { atUk, Fold } from '../components/intel.tsx';
import { Lines } from '../components/intel-charts.tsx';
import type { IconName } from '../components/icon.tsx';
import { Credit, Heading, LinkRow, tone } from '../components/parts.tsx';
import { Screen, Skeleton } from '../components/screen.tsx';
import { Short } from '../components/short.tsx';
import { useAmount } from '../hidden.ts';
import { Link, secure } from '../router.tsx';
import { intelPath } from '../routes.ts';

const LOOKS: Record<Data['sources'][number]['state'], readonly [IconName, string]> = { ok: ['circle-check', 'c-mint'], late: ['clock', 'c-amber'], down: ['circle-x', 'c-coral'], off: ['circle-minus', ''], evening: ['clock', ''] };
const dollars = (micro: number): string => money(BigInt(Math.round(micro / 10_000)));

const Source = ({ of: s, asOf }: { of: Data['sources'][number]; asOf: string }) => (
  <Fold title={s.name} icon={LOOKS[s.state][0]} colour={LOOKS[s.state][1]} right={<span className={`src-state ${LOOKS[s.state][1]}`}>{SOURCE_WORDS[s.state]}</span>}>
    <dl className="src">
      {([['For', s.uses], ...(s.state === 'evening' ? [['Read by', 'The evening run']] as const : [['Last answer', s.last_ok_at ? atUk(s.last_ok_at, asOf) : 'None yet'], ['Good answers, 7 days', s.good_share_pct === null ? 'Not known' : `${s.good_share_pct}%`], ['Items, 24 h', grouped(String(s.items_24h))]] as const), ['Stored', s.stored], ['Kept', s.kept], ['Goes to the AI', AI_WORDS[s.ai]]] as const).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
    </dl>
    {s.credit ? <Credit of={{ text: s.credit, url: s.url }} /> : secure(s.url) && <p className="foot"><a className="credit" href={s.url} target="_blank" rel="noopener noreferrer">{s.name}</a></p>}
  </Fold>
);

const Sources = ({ data: { sources, headlines, matching: m, spend, as_of } }: { data: Data }) => {
  const own = sources.filter(s => s.state !== 'evening').length, ok = sources.filter(s => s.state === 'ok').length, used = spend.limit_micro_usd ? Math.min(100, (spend.today_micro_usd / spend.limit_micro_usd) * 100) : 0;
  return (
    <>
      <div className="card runcard flat wide"><div className="stats3"><div><b>{`${ok} of ${own}`}</b><span>Working</span></div><i className="vr" /><div><b>{grouped(String(sources.reduce((n, s) => n + s.items_24h, 0)))}</b><span>Items, 24 h</span></div><i className="vr" /><div><b>{dollars(spend.month_micro_usd)}</b><span>AI this month</span></div></div></div>
      <Heading>Sources</Heading>
      {sources.length === 0 ? <p className="plain">No source is set up.</p> : <div className="card folds wide">{sources.map(s => <Source key={s.id} of={s} asOf={as_of} />)}</div>}
      {headlines.length > 0 && <><Heading>On the News page</Heading><dl className="card kv wide">{headlines.map(h => <div key={h.id} className="kv-row"><dt>{h.name}</dt><dd>{h.state === 'ok' && h.at ? atUk(h.at, as_of) : HEADLINE_WORDS[h.state]}</dd></div>)}</dl><p className="sub">No AI reads these.</p></>}
      <Heading>AI today</Heading>
      <div className="card spent wide"><div><b>{dollars(spend.today_micro_usd)}</b><span className="muted">{`of ${dollars(spend.limit_micro_usd)}`}</span></div><div className="bar" aria-hidden="true"><i style={{ width: `${used}%` }} /></div></div>
      <Heading>Finding the right stock</Heading>
      {m ? (
        <>
          <dl className="card kv wide"><div className="kv-row"><dt>Right</dt><dd>{`${m.precision_pct}%`}</dd></div><div className="kv-row"><dt>Found</dt><dd>{`${m.recall_pct}%`}</dd></div><div className="kv-row"><dt>Set aside, 24 h</dt><dd>{m.aside_24h}</dd></div>{m.names_aside > 0 && <div className="kv-row"><dt>Stocks set aside</dt><dd>{m.names_aside}</dd></div>}</dl>
          <Short line={`${m.sample} stories read twice, ${ukDay(`${m.marked_on}T12:00:00Z`, as_of)}`} more={<><p>Pentad has to decide for each story which stock or coin it is about. This says how well it does that.</p><p><b>Right</b> Of 100 stories that Pentad gave to a stock or coin, so many really are about it.</p><p><b>Found</b> Of 100 stories that are about a stock or coin, so many were given to it. The others were missed.</p><p><b>Set aside</b> Stories Pentad was too unsure about, so they don’t count.</p><p>To measure it, two AI readers judged each story without seeing what Pentad had decided. Where they differ, the stricter one counts.</p>{m.names_aside > 0 && <p><b>Stocks set aside</b> The company behind the short name isn’t the one Pentad knows, so nothing is collected for it.</p>}</>} />
        </>
      ) : <p className="plain">Not measured yet.</p>}
    </>
  );
};

/** Screen 73: where everything comes from, what may be done with it, and what it costs (INT-010, INT-012, INT-021). */
export const IntelSources = () => (
  <Screen<Data> id="73-intel-sources" path="/api/intelligence/sources" back={{ label: 'Intelligence', to: '/intelligence' }} title={{ text: 'Sources' }} loading={<Skeleton blocks={[[62, 8, 'wide'], [25, 20], [400, 9, 'wide'], [25, 20], [174, 9, 'wide'], [17, 6], [25, 20], [66, 9, 'wide'], [25, 20], [92, 9, 'wide'], [20, 12]]} />}>
    {data => <Sources data={data} />}
  </Screen>
);

/** Fewer days than this say nothing about which is better: about three months of trading. */
const ENOUGH = 60;
/** So many turns of a reading have to have been judged before a share of them is told. */
const JUDGED = 20;
const Compared = ({ data }: { data: Score }) => {
  const amount = useAmount(), { a, b, line, days, as_of, readings, differ } = data;
  const pct = (bps: number | null | undefined): [string, string] => (bps === null || bps === undefined ? ['Not known', ''] : [signedPct(BigInt(bps), 2), tone(bps)]);
  const rows = a && b ? ([
    ['Value', [amount(a.value_cents, c => money(c, true)), ''], [amount(b.value_cents, c => money(c, true)), '']], ['Return after costs', pct(a.return_bps), pct(b.return_bps)], ['Deepest fall', pct(a.deepest_fall_bps), pct(b.deepest_fall_bps)],
    ['Usual daily move', [a.swing_bps === null ? 'Not known' : pct(a.swing_bps)[0].replace('+', ''), ''], [b.swing_bps === null ? 'Not known' : pct(b.swing_bps)[0].replace('+', ''), '']], ['Trades', [String(a.trades), ''], [String(b.trades), '']],
    ['Winners', [a.winners_pct === null ? 'Too few' : `${a.winners_pct}%`, ''], [b.winners_pct === null ? 'Too few' : `${b.winners_pct}%`, '']],
  ] as [string, [string, string], [string, string]][]) : [];
  const text = (v: number | null): { said: string; drawn: string } => { const t = v === null ? 'Not known' : amount(v, c => money(c, true)); return { said: t, drawn: t }; };
  return (
    <>
      {data.runs && <Short line="The same portfolio, with and without Intelligence" more={<><p>Two pretend portfolios show whether Intelligence helps. A works without it, B with it. Everything else is the same: the first day, the money, the stocks and coins, prices, costs and limits. Neither places an order anywhere.</p><p>Keep in mind: while news is off, A has no opinion on the news and goes by two checks. B has three. So B can buy what A can’t, and probably trades more.</p><p>A share that may not be traded at the moment stays at its last known price.</p></>} />}
      {days < ENOUGH && <p className="few">{!data.runs ? 'No comparison is running.' : data.kept_back ? 'Shown after the Phase 4 report.' : days === 0 ? 'Not begun yet.' : `${days === 1 ? '1 day' : `${days} days`}: too few to say anything.`}</p>}
      {a && b && line.length > 1 && (
        <Lines days={line.map(l => l.day)} asOf={as_of} text={text} series={[{ name: 'A', look: 'lime', values: line.map(l => l.a_cents) }, { name: 'B', look: 'purple', values: line.map(l => l.b_cents) }, ...(line.some(l => l.benchmark_cents !== null) ? [{ name: 'Market', look: 'dash' as const, values: line.map(l => l.benchmark_cents) }] : [])]} />
      )}
      {rows.length > 0 && (
        <div className="card ab-in wide"><table className="ab">
          <thead><tr><td /><th scope="col"><i className="ln lime" />A<span>Without</span></th><th scope="col"><i className="ln purple" />B<span>With</span></th></tr></thead>
          <tbody>{rows.map(([name, [x, xl], [y, yl]]) => <tr key={name}><th scope="row">{name}</th><td className={xl}>{x}</td><td className={yl}>{y}</td></tr>)}</tbody>
        </table></div>
      )}
      {differ.length > 0 && <><Heading>Where they differ</Heading><div className="card list wide">{differ.map(d => <Link key={`${d.symbol} ${d.day}`} className="row dif" to={intelPath(d.symbol)}><span className="row-main"><span className="tk">{d.symbol}</span><span className="sub wraps said">{`${ukDay(`${d.day}T12:00:00Z`, as_of)} · ${d.why}`}</span></span><span className="dif-ab"><span><i className="ln lime" />{`A ${d.a}`}</span><span><i className="ln purple" />{`B ${d.b}`}</span></span></Link>)}</div></>}
      {readings.length > 0 && <><Heading>How often each was right</Heading><dl className="card kv wide">{readings.map(r => <div key={r.reading} className="kv-row"><dt>{READING_WORDS[r.reading]}</dt><dd>{r.right_pct === null || r.judged < JUDGED ? 'Too few' : `${r.right_pct}%`}<small>{` of ${r.judged}`}</small></dd></div>)}</dl></>}
      <LinkRow to="/scorecard" icon="trending-up" label="Pentad’s scorecard" />
    </>
  );
};

/** Screen 74 (INT-051). */
export const IntelScorecard = () => (
  <Screen<Score> id="74-intel-scorecard" path="/api/intelligence/scorecard" back={{ label: 'Intelligence', to: '/intelligence' }} title={{ text: 'Intelligence scorecard', look: 'long' }} loading={<Skeleton blocks={[[18, 12], [39, 10], [215, 12, 'wide'], [281, 12, 'wide'], [25, 20], [113, 9, 'wide'], [25, 20], [90, 9, 'wide'], [44, 12, 'wide']]} />}>
    {data => <Compared data={data} />}
  </Screen>
);
