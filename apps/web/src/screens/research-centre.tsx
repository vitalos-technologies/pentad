import type { ResearchCentre as Data, ResearchName } from '@pentad/shared/schemas';
import { ukClock, ukDay } from '@pentad/core/format';
import { Icon } from '../components/icon.tsx';
import { AGENTS, CallPill, Chips, Credit, Heading, LinkRow, Logo, RUN_STATES, Signals } from '../components/parts.tsx';
import { Screen, Skeleton } from '../components/screen.tsx';
import { Link, oneOf, useKept } from '../router.tsx';
import { reportPath, runPath } from '../routes.ts';
import { nextEvening, SIGN_WORDS } from '../words.ts';

const FILTERS = ['All', 'Changed', 'Missing'] as const;
type Filter = (typeof FILTERS)[number];
const KEEPS: Record<Filter, (n: ResearchName) => boolean> = { All: () => true, Changed: n => !!n.changed?.length, Missing: n => n.missing.length > 0 };

/** The missing checks of a name, those with the same reason together. */
const whys = (missing: ResearchName['missing']): [why: string, checks: string][] => [...new Set(missing.map(m => m.why))].map(why => [why, missing.filter(m => m.why === why).map(m => AGENTS[m.check].name).join(', ')]);

const Name = ({ n, run, asOf }: { n: ResearchName; run: string; asOf: string }) => {
  const { fundamentals: f, sentiment: s, technicals: t } = n.checks;
  const row = (
    <>
      <Logo symbol={n.symbol} mark={n.logo} />
      <div className="row-main">
        <div className="tk">{n.symbol}</div><div className="sub">{n.sub}</div>
        {n.changed?.map(c => <p key={c.check} className="rn-line">{`${AGENTS[c.check].name}: was ${SIGN_WORDS[c.from]}${c.on === null ? '' : ` on ${ukDay(c.on, asOf)}`}, now ${SIGN_WORDS[n.checks[c.check].sign]}.`}</p>)}
        {whys(n.missing).map(([why, checks]) => <p key={why} className="rn-line">{`${checks}: ${why}`}</p>)}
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
  if (!run) return <p className="plain">{`No evening has finished yet. The next run is ${nextEvening(as_of)}.`}</p>;
  const [title, icon, tone] = RUN_STATES[run.status], shown = names.filter(KEEPS[filter]);
  const groups = [['Pinned', shown.filter(n => n.pinned)], ['Held', shown.filter(n => !n.pinned && n.held)], ['Other names', shown.filter(n => !n.pinned && !n.held)]] as const;
  const none = filter === 'Missing' ? 'Nothing was missing.' : data.compared_with === null ? 'There is no earlier evening to compare with.' : 'No check changed.';
  return (
    <>
      <div className="card runcard">
        <div className="run-top"><span className={tone}><Icon name={icon} size={36} weight={1.8} /></span><div><h2 className="run-title">{title}</h2><div className="sub">{`${ukDay(run.date, as_of)}${run.finished_at ? ` · finished ${ukClock(run.finished_at)} UK` : ''}`}</div></div></div>
        <div className="stats3"><div><b>{data.due}</b><span>Due</span></div><i className="vr" /><div><b>{data.done}</b><span>Done</span></div><i className="vr" /><div><b>{data.pinned}</b><span>Pinned</span></div></div>
      </div>
      {run.practice && <p className="plain">Practice evening: real prices, a pretend account. Nothing to approve.</p>}
      {data.coins_only && <p className="plain">US market closed: this run covered coins only.</p>}
      {names.some(n => n.checks.sentiment.label === 'Not used') && <p className="plain">Sentiment is not used: no news source is on your list.</p>}
      {data.compared_with !== null && <p className="plain">{`Changes are since ${ukDay(data.compared_with.date, as_of)}${data.compared_with.whole ? '.' : ", an evening that wasn't whole."}`}</p>}
      <Chips label="Show" chips={FILTERS} value={filter} onChange={choose} />
      {shown.length === 0 && <p className="plain">{none}</p>}
      {groups.map(([group, of]) => of.length > 0 && <section key={group}><Heading right={<span className="muted">{of.length}</span>}>{group}</Heading><ul className="card list">{of.map(n => <li key={n.symbol}><Name n={n} run={run.id} asOf={as_of} /></li>)}</ul></section>)}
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
