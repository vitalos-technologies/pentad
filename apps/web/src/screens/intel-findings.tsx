import type { Finding, IntelFindings as Data } from '@pentad/shared/schemas';
import { FindingCard } from '../components/intel-finding.tsx';
import { calm, FeedRow } from '../components/intel.tsx';
import { Chevron, Credit, LinkRow, share } from '../components/parts.tsx';
import { Screen, Skeleton } from '../components/screen.tsx';
import { Link, oneOf, useKept } from '../router.tsx';
import { intelPath } from '../routes.ts';

const TABS = { risks: 'Risks', opportunities: 'Opportunities', holdings: 'Your holdings' } as const;
type Tab = keyof typeof TABS;
const known = oneOf(Object.keys(TABS));

const List = ({ of, asOf, none }: { of: readonly Finding[]; asOf: string; none: string }) => (of.length === 0 ? <p className="plain">{none}</p> : <>{of.map(f => <FindingCard key={f.id} of={f} asOf={asOf} />)}</>);
/** What the news of the moment means for each holding, the largest first. */
const Holdings = ({ of, asOf }: { of: Data['exposure']; asOf: string }) => (!of?.length ? <p className="plain">{of ? 'You hold nothing.' : 'Not known yet.'}</p> : (
  <>{of.map(h => (
    <section key={h.symbol} className="card expo wide" aria-label={h.symbol}>
      <Link className="expo-top" to={intelPath(h.symbol)}><b className="tk">{h.symbol}</b><span className="muted">{h.weight_bps === null ? 'Share not known' : `${share(h.weight_bps)} of your portfolio`}</span><Chevron /></Link>
      {h.lines.length === 0 ? <p className="sub wraps">Nothing new.</p> : h.lines.map(f => <FeedRow key={f.id} of={f} asOf={asOf} here />)}
    </section>
  ))}</>
));

const Ready = ({ data, tab }: { data: Data; tab: Tab }) => (
  <>
    {tab === 'risks' && <List of={data.risks} asOf={data.as_of} none={calm(data.looked_at, 'No open risk.')} />}
    {tab === 'opportunities' && <List of={data.opportunities} asOf={data.as_of} none={calm(data.looked_at, 'No open opportunity.')} />}
    {tab === 'holdings' && <><Holdings of={data.exposure} asOf={data.as_of} /><LinkRow to="/portfolio" icon="wallet" label="Portfolio" /></>}
    {data.credits.map(c => <Credit key={c.url} of={c} />)}
  </>
);

/** Screen 72 (INT-033). `?show=` names the tab it opens with. */
export const IntelFindings = () => {
  const asked = new URLSearchParams(window.location.search).get('show');
  const [tab, show] = useKept<Tab>('tab', known(asked) ? asked as Tab : 'risks', known);
  return (
    <Screen<Data> id="72-intel-findings" path="/api/intelligence/findings" back={{ label: 'Intelligence', to: '/intelligence' }} title={{ text: 'Risks and opportunities', look: 'long' }}
      chooses={<div className="seg3 tabs" role="group" aria-label="Show">{(Object.keys(TABS) as Tab[]).map(t => <button key={t} type="button" aria-pressed={t === tab} onClick={() => show(t)}>{TABS[t]}</button>)}</div>}
      loading={<Skeleton blocks={[[62, 14, 'wide'], [73, 10, 'wide'], [62, 10, 'wide'], [62, 10, 'wide'], [17, 9]]} />}>
      {data => <Ready data={data} tab={tab} />}
    </Screen>
  );
};
