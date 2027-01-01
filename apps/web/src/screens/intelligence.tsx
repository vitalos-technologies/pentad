import { useState, type ReactNode } from 'react';
import type { FeedItem, Finding, Intelligence as Data } from '@pentad/shared/schemas';
import { ukClock, ukDay } from '@pentad/core/format';
import { DayList, type Page } from '../components/day-list.tsx';
import { calm, FeedRow, FINDING_LOOK, Overall, Parts, Points, Readings, Scale, Statements, Way, Weight, Written, atUk } from '../components/intel.tsx';
import { Icon, type IconName } from '../components/icon.tsx';
import { Chevron, Credit, Heading, Logo, Tile } from '../components/parts.tsx';
import { Screen, Skeleton } from '../components/screen.tsx';
import { Link } from '../router.tsx';
import { intelPath } from '../routes.ts';

const PLACES: readonly (readonly [label: string, to: string, icon: IconName])[] = [
  ['Sectors', '/intelligence/sectors', 'layers'], ['Crypto', '/intelligence/crypto', 'coins'], ['Risks', '/intelligence/findings', 'triangle-alert'], ['Scorecard', '/intelligence/scorecard', 'trending-up'], ['Alerts', '/settings#intelligence', 'bell'],
];
const SHOWN = 3;

/** How the engine itself stands, in one line. */
function Engine({ of: s, asOf }: { of: Data['state']; asOf: string }) {
  const off = s.sources_off === s.sources, [look, text] = off ? ['', 'Off. Nothing is being read.'] : s.last_at === null ? ['none', 'No source answers.'] : [s.sources_ok === s.sources ? 'ok' : 'some', `${s.sources_ok} of ${s.sources} sources working · ${atUk(s.last_at, asOf)}`];
  return <Link className="engine" to="/intelligence/sources"><i className={`dot ${look}`} /><span>{text}</span><Chevron /></Link>;
}

const All = ({ to, count, what }: { to: string; count: number; what: string }) => <Link className="muted all" to={to} aria-label={`All ${count > SHOWN ? `${count} ` : ''}${what}`}>{count > SHOWN ? `All ${count}` : 'All'}</Link>;
const Findings = ({ of, title, to, none }: { of: readonly Finding[]; title: string; to: string; none: string }) => (
  <>
    <Heading right={of.length > 0 && <All to={to} count={of.length} what={title.toLowerCase()} />}>{title}</Heading>
    {of.length === 0 ? <p className="plain">{none}</p> : <div className="card list wide">{of.slice(0, SHOWN).map(f => (
      <Link key={f.id} className="row fnd" to={f.symbol ? intelPath(f.symbol) : '/intelligence/sectors'}>
        <Tile icon={FINDING_LOOK[f.kind][0]} look={FINDING_LOOK[f.kind][1]} size={34} />
        <span className="row-main"><span className="tk">{f.symbol ?? f.sub}{f.held && <span className="own">You own it</span>}</span><span className="sub wraps said">{f.changed}</span></span>
        <Weight of={f} />
      </Link>
    ))}</div>}
  </>
);

/** What Claude wrote of the whole market: its summary, and the rest on a tap. */
function Brief({ of, asOf }: { of: NonNullable<Data['brief']>; asOf: string }) {
  const [open, turn] = useState(false);
  return (
    <>
      <Heading right={<button type="button" className="muted all" aria-expanded={open} onClick={() => turn(!open)}>{open ? 'Less' : 'More'}</button>}>Today&rsquo;s brief</Heading>
      <div className="card brief wide"><Statements of={of.summary} /></div>
      {open && <Parts of={of} />}
      <Written of={of} asOf={asOf} />
    </>
  );
}

const Section = ({ title, right, children }: { title: string; right?: ReactNode; children: ReactNode }) => <><Heading right={right}>{title}</Heading>{children}</>;

const Ready = ({ data, offline }: { data: Data; offline: boolean }) => {
  const { as_of, moved, sectors, ahead, brief } = data, first: Page<FeedItem> = { mode: data.mode, as_of, items: data.feed, next: data.next };
  return (
    <>
      <Engine of={data.state} asOf={as_of} />
      <div className="jump" role="group" aria-label="More of Intelligence">{PLACES.map(([label, to, icon]) => <Link key={to} to={to}><span className="jump-ic"><Icon name={icon} size={22} /></span><span>{label}</span></Link>)}</div>
      <Overall readings={data.market} asOf={as_of} read={`${data.state.covered} of ${data.state.names}`} />
      <Readings of={data.market} asOf={as_of} />
      {brief && <Brief of={brief} asOf={as_of} />}
      {moved.length > 0 && <Section title="Changed most"><div className="card list wide">{moved.map(n => (
        <Link key={n.symbol} className="row" to={intelPath(n.symbol)}><Logo symbol={n.symbol} mark={n.logo} size={34} /><span className="row-main"><span className="tk">{n.symbol}{n.held && <span className="own">You own it</span>}</span><span className="sub wraps said">{n.line}</span></span><span className="row-num"><Points value={n.overall} /><Way direction={n.direction} /></span></Link>
      ))}</div></Section>}
      <Findings title="Risks" of={data.risks} to="/intelligence/findings" none={calm(data.state.looked_at, 'No open risk.')} />
      <Findings title="Opportunities" of={data.opportunities} to="/intelligence/findings?show=opportunities" none={calm(data.state.looked_at, 'No open opportunity.')} />
      {sectors.length > 0 && <Section title="Sectors" right={<All to="/intelligence/sectors" count={0} what="sectors" />}><div className="sectors in-strip">{sectors.map(s => <Link key={s.sector} className="card sector in-sector" to="/intelligence/sectors"><b>{s.sector}</b><span className="in-line"><Points value={s.value} /><Way direction={s.direction} /></span>{s.value !== null && <Scale value={s.value} />}</Link>)}</div></Section>}
      {ahead.length > 0 && <Section title="Days ahead" right={<Link className="muted all" to="/calendar">Calendar</Link>}><ul className="card list wide due">{ahead.map(d => (
        <li key={d.id} className="row"><span className="due-day"><b>{ukDay(d.at, as_of)}</b><span className="sub">{ukClock(d.at)}</span></span><span className="row-main"><span className="due-t">{d.title}</span><span className="sub wraps">{[d.state === 'out' && d.value !== null ? `Came in at ${d.value}` : null, d.before && `Before: ${d.before}`, d.source].filter(Boolean).join(' · ')}</span></span></li>
      ))}</ul></Section>}
      <Heading>Feed</Heading>
      <DayList first={first} older={cursor => `/api/intelligence/feed?before=${encodeURIComponent(cursor)}`} offline={offline} empty="Nothing yet." row={f => <FeedRow of={f} asOf={as_of} />} />
      {data.credits.map(c => <Credit key={c.url} of={c} />)}
    </>
  );
};

/** Screen 68 (INT-060): what the engine knows now, the market first. */
export const Intelligence = () => (
  <Screen<Data> id="68-intelligence" path="/api/intelligence" back={{ label: 'Menu', to: '/menu' }} title={{ text: 'Intelligence' }} loading={<Skeleton blocks={[[44, 2], [66, 4], [170, 14, 'wide'], [213, 12, 'wide'], [28, 20], [170, 9, 'wide'], [17, 8], [25, 20], [224, 9, 'wide'], [28, 20], [181, 9, 'wide'], [28, 20], [181, 9, 'wide'], [28, 20], [86, 9], [28, 20], [169, 9, 'wide'], [25, 20], [467, 14, 'wide'], [44, 14], [17, 9]]} />}>
    {(data, offline) => <Ready data={data} offline={offline} />}
  </Screen>
);
