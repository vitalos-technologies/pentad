import type { ResearchCentre as Data, ResearchName } from '@pentad/shared/schemas';
import { ukClock, ukDay } from '@pentad/core/format';
import { Icon } from '../components/icon.tsx';
import { AGENTS, CallPill, Chips, Credit, Heading, LinkRow, Logo, RUN_STATES, Signals, SignalsKey } from '../components/parts.tsx';
import { Screen, Skeleton } from '../components/screen.tsx';
import { Short } from '../components/short.tsx';
import { Link, oneOf, useKept } from '../router.tsx';
import { reportPath, runPath } from '../routes.ts';
import { nextEvening, PRACTICE, SIGN_WORDS } from '../words.ts';

const FILTERS = ['All', 'Changed', 'Missing'] as const;
type Filter = (typeof FILTERS)[number];
const KEEPS: Record<Filter, (n: ResearchName) => boolean> = { All: () => true, Changed: n => !!n.changed?.length, Missing: n => n.missing.length > 0 };

/** The missing checks of a name, those with the same reason together. */
const whys = (missing: ResearchName['missing']): [why: string, checks: string][] => [...new Set(missing.map(m => m.why))].map(why => [why, missing.filter(m => m.why === why).map(m => AGENTS[m.check].name).join(', ')]);

/** What is missing for every name that misses something, and for the same reason: it is said once above the list. Null when the names differ. */
const shared = (names: readonly ResearchName[]): { why: string; checks: string; of: number } | null => {
  const some = names.filter(n => n.missing.length > 0).map(n => whys(n.missing)), [first] = some, one = first?.[0];
  return one && some.length > 1 && some.every(w => w.length === 1 && w[0]!.join() === one.join()) ? { why: one[0], checks: one[1], of: some.length } : null;
};

const Name = ({ n, run, asOf, said }: { n: ResearchName; run: string; asOf: string; said: boolean }) => {
  const { fundamentals: f, sentiment: s, technicals: t } = n.checks;
  const row = (
    <>
      <Logo symbol={n.symbol} mark={n.logo} />
      <div className="row-main">
        <div className="tk">{n.symbol}</div><div className="sub">{n.sub}</div>
        {n.changed?.map(c => <p key={c.check} className="rn-line">{`${AGENTS[c.check].name}: was ${SIGN_WORDS[c.from]}${c.on === null ? '' : ` on ${ukDay(c.on, asOf)}`}, now ${SIGN_WORDS[n.checks[c.check].sign]}.`}</p>)}
        {!said && whys(n.missing).map(([why, checks]) => <p key={why} className="rn-line">{`${checks}: ${why}`}</p>)}
      </div>
      <Signals signals={{ F: f.sign, S: s.sign, T: t.sign }} />
      {n.call && <CallPill call={n.call} />}
    </>
  );
  // Without a verdict of any kind there is no report to open.
  return [f, s, t].every(c => c.label === 'No verdict') ? <div className="row rn">{row}</div> : <Link className="row rn" to={reportPath(run, n.symbol)}>{row}</Link>;
};

const Ready = ({ data: { run, names, as_of, ...data } }: { data: Data }) => {
  const [filter, choose] = useKept<Filter>('filter', 'All', oneOf(FILTERS));
  if (!run) return <p className="plain">{`No evening yet. Next run ${nextEvening(as_of)}.`}</p>;
  const all = shared(names), [title, icon, tone] = RUN_STATES[run.status], shown = names.filter(KEEPS[filter]);
  const groups = [['Pinned', shown.filter(n => n.pinned)], ['Held', shown.filter(n => !n.pinned && n.held)], ['Others', shown.filter(n => !n.pinned && !n.held)]] as const;
  const none = filter === 'Missing' ? 'Nothing was missing.' : data.compared_with === null ? 'There is no earlier evening to compare with.' : 'No check changed.';
  return (
    <>
      <div className="card runcard">
        <div className="run-top"><span className={tone}><Icon name={icon} size={36} weight={1.8} /></span><div><h2 className="run-title">{title}</h2><div className="sub">{`${ukDay(run.date, as_of)}${run.finished_at ? ` · finished ${ukClock(run.finished_at)} UK` : ''}`}</div></div></div>
        <div className="stats3"><div><b>{data.due}</b><span>Due</span></div><i className="vr" /><div><b>{data.done}</b><span>Done</span></div><i className="vr" /><div><b>{data.pinned}</b><span>Pinned</span></div></div>
      </div>
      {run.practice && <Short line="Practice evening: nothing to approve" more={<p>{PRACTICE}</p>} />}
      {data.coins_only && <p className="plain">US market closed: coins only</p>}
      {names.some(n => n.checks.sentiment.label === 'Not used') && <Short line="Sentiment is not used" more={<p>Sentiment judges the news. No news source is on your list, so it has nothing to judge.</p>} />}
      {data.compared_with !== null && <Short line={`Changes since ${ukDay(data.compared_with.date, as_of)}${data.compared_with.whole ? '' : ", which wasn't whole"}`} />}
      {all && <Short line={all.why} more={<p>{`${all.checks}, for ${all.of} stocks and coins.`}</p>} />}
      <Chips label="Show" chips={FILTERS} value={filter} onChange={choose} />
      {shown.length === 0 && <p className="plain">{none}</p>}
      {groups.filter(([, of]) => of.length > 0).map(([group, of], k) => <section key={group}><Heading beside={k === 0 && <SignalsKey />} right={<span className="muted">{of.length}</span>}>{group}</Heading><ul className="card list">{of.map(n => <li key={n.symbol}><Name n={n} run={run.id} asOf={as_of} said={all !== null} /></li>)}</ul></section>)}
      <LinkRow to={runPath(run.id)} icon="agents" label="Daily run" />
      <Credit of={data.credit} />
    </>
  );
};

/** Screen 32 (APP-232): every name an evening was due to research. `?run=` names the evening. */
export const ResearchCentre = () => {
  const run = new URLSearchParams(window.location.search).get('run');
  return (
    <Screen<Data> id="32-research-centre" path={`/api/research${run === null ? '' : `?run=${encodeURIComponent(run)}`}`} back={{ label: 'Menu', to: '/menu' }} title={{ text: 'Research centre' }} missing="There is no such evening, or it has not finished." loading={<Skeleton blocks={[[121, 4], [32, 12], [23, 20], [280, 9], [44, 12]]} />}>
      {data => <Ready data={data} />}
    </Screen>
  );
};
