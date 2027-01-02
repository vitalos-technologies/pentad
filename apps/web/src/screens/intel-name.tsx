import { useState, type ReactNode } from 'react';
import type { AssetIntelligence as Data, IntelReport as One } from '@pentad/shared/schemas';
import { CONNECTION_WORDS, EVENT_WORDS, INSIDER_WORDS, NO_READING, signed } from '@pentad/shared/intel-words';
import { grouped, money, signedPct, ukDay, ukWhen } from '@pentad/core/format';
import { BY, FeedRow, Overall, Parts, Readings, Statements, Written } from '../components/intel.tsx';
import { FindingCard } from '../components/intel-finding.tsx';
import { Lines, StoryBars, type Series } from '../components/intel-charts.tsx';
import { Icon } from '../components/icon.tsx';
import { Chevron, Credit, Heading, LinkRow, Logo, tone } from '../components/parts.tsx';
import { Screen, Skeleton } from '../components/screen.tsx';
import { Short } from '../components/short.tsx';
import { Link, secure } from '../router.tsx';
import { apiPath, assetPath, intelPath, intelReportPath } from '../routes.ts';

/** Rows a list shows before "Show all". */
const FEW = 4;
/** The first rows of a list, and the others on a tap. */
function Some<T>({ of, what, children }: { of: readonly T[]; what: string; children: (some: readonly T[]) => ReactNode }) {
  const [all, show] = useState(false);
  return <>{children(all ? of : of.slice(0, FEW))}{of.length > FEW && !all && <button type="button" className="btn outline block" aria-label={`Show all ${of.length} ${what}`} onClick={() => show(true)}>{`Show all ${of.length}`}</button>}</>;
}

const text = (v: number | null): { said: string; drawn: ReactNode } => ({ said: v === null ? NO_READING : signed(v), drawn: v === null ? <span className="none">{NO_READING}</span> : <b className={tone(Math.round(v))}>{signed(v)}</b> });
const Charts = ({ data: { history: h, as_of } }: { data: Data }) => {
  const days = h.map(d => d.day), series: Series[] = [{ name: 'Overall', look: 'lime', values: h.map(d => d.overall) }, { name: 'News', look: 'purple', values: h.map(d => d.news) }];
  return (
    <>
      {h.some(d => d.overall !== null) && <><Heading>Over time</Heading><Lines days={days} series={series.filter(s => s.values.some(v => v !== null))} zero={0} text={text} asOf={as_of} /></>}
      {h.some(d => d.stories !== null) && <><Heading>Stories a day</Heading><StoryBars days={days} stories={h.map(d => d.stories)} usual={h.map(d => d.usual)} asOf={as_of} /></>}
    </>
  );
};

/** Counted for the Owner to see and for nothing else (INT-062). The evening run reads them once a day, so the count ends where it did. */
const Articles = ({ of: a, asOf }: { of: Data['articles']; asOf: string }) => {
  const rows: [string, string | number | null][] = [['Articles, 24 hours', a.day ?? 'Not known'], [a.since === null ? 'Articles, 3 days' : `Since ${ukWhen(a.since, asOf)}`, a.three_days], ['Usual day', a.usual ?? 'Not known yet'], ['Newest', a.newest_at && ukWhen(a.newest_at, asOf)], ['In the headlines', a.events.map(e => EVENT_WORDS[e]).join(', ') || null], ['Read up to', a.until && ukWhen(a.until, asOf)]];
  return (
    <>
      <Heading>Benzinga, through Alpaca</Heading>
      {a.three_days === null ? <p className="plain">{a.until === null ? 'No news stored yet.' : `No news stored since ${ukWhen(a.until, asOf)}.`}</p>
        : <dl className="card kv wide">{rows.filter(([, value]) => value !== null).map(([name, value]) => <div key={name} className="kv-row"><dt>{name}</dt><dd>{value}</dd></div>)}</dl>}
      <Short line="No AI reads them" more={<><p>Pentad’s own code counts these articles and looks in the headlines for events, such as a takeover. No reading counts them, and this count changes nothing that Pentad decides.</p><p>Pentad fetches them once a day, in the evening, so later articles are missing here. An article about more than five stocks or coins is counted, but its headline says little about a single one, so it is left out of “In the headlines”.</p></>} />
    </>
  );
};

const short = (cents: number): string => { const n = Math.abs(cents) / 100; return n >= 1e6 ? `${money(BigInt(Math.round(n / 1e4)))}M` : n >= 1e4 ? `${money(BigInt(Math.round(n / 1e3) * 100), true)}K` : money(BigInt(Math.abs(cents)), true); };
/** What people of the company did, newest first. Only a trade on the open market that no plan had set counts for the reading, so the others are pale. */
const Insiders = ({ of, asOf }: { of: readonly Data['insiders'][number][]; asOf: string }) => (
  <ul className="card list wide">{of.map(i => {
    const counts = (i.kind === 'buy' || i.kind === 'sale') && i.planned !== true;
    return (
      <li key={i.id}><a className={`row tr ${counts ? '' : 'pale'}`} href={secure(i.url) ? i.url : undefined} target="_blank" rel="noopener noreferrer">
        <span className={`fd-ic ${counts ? (i.kind === 'buy' ? 'green' : 'red') : ''}`}><Icon name="user-round" size={19} /></span>
        <span className="row-main"><span className="tr-t">{`${INSIDER_WORDS[i.kind]} ${grouped(i.qty)}`}{i.planned && <span className="own">Planned</span>}</span><span className="sub wraps">{`${i.role}, ${i.person} · ${ukDay(`${i.traded_on}T12:00:00Z`, asOf)}`}</span></span>
        {i.value_cents !== null && <span className="row-num"><b className="num">{short(i.value_cents)}</b></span>}<Icon name="arrow-up-right" size={17} weight={2.2} />
      </a></li>
    );
  })}</ul>
);
/** What the company did and how the price moved after it, beside its sector. */
const Events = ({ of, asOf }: { of: readonly Data['events'][number][]; asOf: string }) => (
  <ul className="card list wide">{of.map(e => (
    <li key={e.id}><a className="row tr" href={secure(e.url) ? e.url : undefined} target="_blank" rel="noopener noreferrer">
      <span className={`fd-ic ${e.tone === 'good' ? 'green' : e.tone === 'bad' ? 'red' : ''}`}><Icon name="zap" size={19} /></span>
      <span className="row-main"><span className="tr-t">{EVENT_WORDS[e.type]}{e.standing === 'reported' && <span className="own">Not confirmed</span>}</span><span className="sub wraps">{[ukDay(e.at, asOf), e.detail].filter(Boolean).join(' · ')} · <span className="whole">{e.source}</span></span></span>
      <span className="row-num">{e.move_bps === null ? <span className="none">Not known</span> : <b className={`num ${tone(e.move_bps)}`}>{signedPct(BigInt(e.move_bps), 1)}</b>}{e.sector_move_bps !== null && <span className="ev-sector">Sector <span className={tone(e.sector_move_bps)}>{signedPct(BigInt(e.sector_move_bps), 1)}</span></span>}</span>
    </a></li>
  ))}</ul>
);

const Ready = ({ data }: { data: Data }) => {
  const { symbol, report, as_of, insiders, events, connected, findings, feed, earlier } = data;
  return (
    <>
      <div className="ident big"><Logo symbol={symbol} mark={data.logo} size={40} /><div className="ident-main"><h1 className="ident-name xl">{data.name}</h1><div className="sub xl">{symbol}{data.held && <span className="own">You own it</span>}</div></div></div>
      <Overall readings={data.readings} asOf={as_of}>{report && report.summary.length > 0 && <Statements of={report.summary} />}</Overall>
      {report ? <><Parts of={report} /><Written of={report} asOf={as_of} /></> : <p className="plain">{data.analyst ? 'No report yet.' : 'No report: the AI analyst is off.'}</p>}
      {findings.length > 0 && <><Heading>Open now</Heading>{findings.map(f => <FindingCard key={f.id} of={f} asOf={as_of} here />)}</>}
      <Heading>Readings</Heading>
      <Readings of={data.readings} asOf={as_of} />
      <Charts data={data} />
      <Articles of={data.articles} asOf={as_of} />
      {insiders.length > 0 && <><Heading>Insider trades</Heading><Some of={insiders} what="insider trades">{some => <Insiders of={some} asOf={as_of} />}</Some></>}
      {events.length > 0 && <><Heading right={<span className="muted">Move after</span>}>Company events</Heading><Some of={events} what="company events">{some => <Events of={some} asOf={as_of} />}</Some></>}
      {connected.length > 0 && <><Heading right={<span className="muted">Inferred</span>}>Connected stocks</Heading><div className="card list wide">{connected.map(c => <Link key={c.symbol} className="row conn-name" to={intelPath(c.symbol)}><span className="row-main"><span className="tk">{c.symbol}</span><span className="sub wraps">{CONNECTION_WORDS[c.how]}</span>{c.line && <span className="fd-more said">{c.line}</span>}</span><Chevron /></Link>)}</div></>}
      {feed.length > 0 && <><Heading>Newest</Heading><Some of={feed} what="news">{some => <div className="card list wide">{some.map(f => <FeedRow key={f.id} of={f} asOf={as_of} here />)}</div>}</Some></>}
      {earlier.length > 0 && <><Heading>Earlier reports</Heading><div className="card list wide">{earlier.map(e => <Link key={e.id} className="row slimrow" to={intelReportPath(e.id)}><span className="row-main"><span className="tr-t">{ukDay(e.at, as_of)}</span><span className="sub wraps said">{e.line}</span></span><Chevron /></Link>)}</div></>}
      <LinkRow to={assetPath(symbol)} icon="chart-candlestick" label="Price and research" />
      {data.credits.map(c => <Credit key={c.url} of={c} />)}
    </>
  );
};

/** Screen 69: everything about one name. */
export const NameIntelligence = ({ symbol }: { symbol: string }) => (
  <Screen<Data> id="69-name-intelligence" path={apiPath('intelligence/assets', symbol)} back={{ label: 'Intelligence', to: '/intelligence' }} missing="Pentad does not cover this stock or coin."
    right={(data, pill) => (data?.sample && data.mode === 'paper' ? <span className="sample">Sample data</span> : pill)}
    loading={<Skeleton blocks={[[44, 0], [271, 16, 'wide'], [460, 12, 'wide'], [17, 8], [25, 20], [73, 9, 'wide'], [25, 20], [479, 9, 'wide'], [25, 20], [199, 9, 'wide'], [25, 20], [199, 9, 'wide'], [25, 20], [174, 9, 'wide'], [20, 12], [25, 20], [227, 9, 'wide'], [25, 20], [192, 9, 'wide'], [25, 20], [148, 9, 'wide'], [25, 20], [134, 9, 'wide'], [25, 20], [113, 9, 'wide'], [44, 12, 'wide'], [17, 9]]} />}>
    {data => <Ready data={data} />}
  </Screen>
);

/** Screen 75: one report as it was written. What it said of the day may not hold any more, so its time stands first. */
export const IntelReport = ({ id }: { id: string }) => (
  <Screen<One> id="75-intel-report" path={apiPath('intelligence/reports', id)} back={{ label: 'Intelligence', to: '/intelligence' }} title={{ text: 'Report', more: () => BY, sub: d => `${ukWhen(d.report.at, d.as_of)} UK` }} missing="There is no such report."
    loading={<Skeleton blocks={[[46, 12, 'wide'], [108, 12, 'wide'], [1280, 12, 'wide']]} />}>
    {({ name, report }) => (
      <>
        {name && <Link className="card linkrow in-name" to={intelPath(name.symbol)}><Logo symbol={name.symbol} mark={name.logo} size={34} /><b>{name.name}</b><Chevron /></Link>}
        {report.summary.length > 0 && <div className="card brief wide"><Statements of={report.summary} /></div>}
        <Parts of={report} all />
        {report.dropped > 0 && <p className="plain">{`${report.dropped} left out`}</p>}
      </>
    )}
  </Screen>
);
