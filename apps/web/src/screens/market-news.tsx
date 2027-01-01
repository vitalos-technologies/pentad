import { Fragment, useState, type ReactNode } from 'react';
import type { News as Data, NewsItem, NewsTab } from '@pentad/shared/schemas';
import { ukDay } from '@pentad/core/format';
import { Reason } from '../components/action.tsx';
import { Icon } from '../components/icon.tsx';
import { AGENTS, Chevron, Chips, Heading, Logo, nameTone, Tile } from '../components/parts.tsx';
import { Screen, Skeleton } from '../components/screen.tsx';
import { useMarks } from '../marks.ts';
import { Link, secure, useKept, oneOf } from '../router.tsx';
import { apiPath, namePath } from '../routes.ts';

const TABS = { Watchlist: 'watchlist', Markets: 'markets', Saved: 'saved' } as const satisfies Record<string, NewsTab>;
const KINDS: Record<NewsItem['kind'], string> = { company: 'Company update', earnings: 'Earnings', analyst: 'Analyst', filing: 'Filing', economy: 'Economy' };
const HOUR = 3_600_000;

const age = (at: string, asOf: string): string => {
  const hours = (Date.parse(asOf) - Date.parse(at)) / HOUR;
  return hours < 1 ? `${Math.max(1, Math.round(hours * 60))}m` : hours < 24 ? `${Math.floor(hours)}h` : ukDay(at, asOf);
};

/** For a second link to the same place, right beside the first: named once, and one stop for a keyboard. */
const AGAIN = { 'aria-hidden': true, tabIndex: -1 } as const;
/** To the story itself, in a new tab, when there is one: https only, whatever the answer says. Otherwise to the name. */
const Story = ({ n, className, children, again }: { n: NewsItem; className: string; children: ReactNode; again?: true }) =>
  n.url && secure(n.url) ? <a className={className} {...(again && AGAIN)} href={n.url} target="_blank" rel="noopener noreferrer">{children}</a> : <Link className={className} to={namePath(n)} {...(again && AGAIN)}>{children}</Link>;

/** Without a picture, or when it does not come, the space has the name's own mark; a story of the whole market has a sign for news. Nothing moves (DAT-023). */
const Picture = ({ n, height }: { n: NewsItem; height: number }) => {
  const [lost, lose] = useState<string | null>(null);
  return (
    <span className="picture" style={{ height }}>
      {n.image && n.image !== lost ? <img src={n.image} alt="" height={height} onError={() => lose(n.image)} />
        : n.kind === 'economy' ? <Icon name="newspaper" size={Math.round(height * 0.5)} weight={1.6} /> : <Logo symbol={n.symbol} mark={n.logo} size={Math.round(height * 0.56)} />}
    </span>
  );
};

interface Marks { is: (id: string, was: boolean) => boolean; turn: (id: string, on: boolean) => void; busy: boolean; at: string | null }
const Save = ({ n, marks, offline }: { n: NewsItem; marks: Marks; offline: boolean }) => {
  const on = marks.is(n.id, n.saved);
  return <button type="button" className={`hit ${on ? 'c-lime' : ''}`} aria-pressed={on} aria-label={`Save: ${n.headline.replace('\n', ' ')}`} disabled={marks.busy || offline} aria-busy={marks.at === n.id || undefined} onClick={() => marks.turn(n.id, !on)}><Icon name="bookmark" filled={on} /></button>;
};

const Feature = ({ n, asOf, marks, offline }: { n: NewsItem; asOf: string; marks: Marks; offline: boolean }) => (
  <article className="card feature">
    <Story n={n} className="feature-pic" again><Picture n={n} height={122} /></Story>
    <div className="feature-body">
      <div className="feature-meta"><Logo symbol={n.symbol} mark={n.logo} size={23} /><b>{n.symbol}</b><span>{`· \u00a0${KINDS[n.kind]} \u00a0· \u00a0${age(n.published_at, asOf)}${n.source ? ` \u00a0· \u00a0${n.source}` : ''}`}</span><Save n={n} marks={marks} offline={offline} /></div>
      <Story n={n} className="feature-title">{n.headline.split('\n').map((l, k) => <Fragment key={l}>{k > 0 && <br />}{l}</Fragment>)}</Story>
      {n.used_by && <Link className="feature-used" to="/runs/latest"><span className="c-purple"><Icon name="file-text" size={18} /></span>{`Used by ${AGENTS[n.used_by].name}`}<Icon name="chevron-right" size={16} weight={2.4} /></Link>}
    </div>
  </article>
);

const Ready = ({ data, offline }: { data: Data; offline: boolean }) => {
  const marks = useMarks(data.as_of, id => apiPath('news', id, '/save'));
  if (!data.feature && data.latest.length === 0) return <p className="plain">{data.tab === 'saved' ? 'Nothing saved yet.' : 'No news in the last three days.'}</p>;
  return (
    <>
      {data.feature && <Feature n={data.feature} asOf={data.as_of} marks={marks} offline={offline} />}
      <Reason offline={false} problem={marks.problem} />
      <Heading>Latest</Heading>
      <div className="latest">
        {data.latest.map(n => <Story key={n.id} n={n} className="news-row"><div><div className="news-meta"><b className={n.colour ? `c-${n.colour}` : nameTone(n.symbol)}>{n.symbol}</b>{` · ${age(n.published_at, data.as_of)}${n.source ? ` · ${n.source}` : ''}`}</div><div className="news-title">{n.headline}</div></div><Picture n={n} height={52} /></Story>)}
      </div>
    </>
  );
};

export const MarketNews = () => {
  const [tab, show] = useKept<keyof typeof TABS>('tab', 'Watchlist', oneOf(Object.keys(TABS)));
  const chips = <Chips label="List" chips={Object.keys(TABS) as (keyof typeof TABS)[]} value={tab} onChange={show} icons={{ Saved: 'bookmark' }} />;
  const calendar = <Link className="card linkrow slimrow" to="/calendar"><Tile icon="calendar" size={36} /><b>Market calendar</b><Chevron /></Link>;
  return (
    <Screen<Data> id="07-market-news" about={d => ({ ...d, as_of: null })} path={`/api/news?tab=${TABS[tab]}`} back={{ label: 'Today', to: '/' }} title={{ text: 'Market news', look: 'compact' }} loading={<Skeleton blocks={[[32, 5], [234, 8], [25, 10], [180, 2], [41, 10]]} />} without={<>{chips}{calendar}</>}>
      {(data, offline) => <>{chips}{data.tab === TABS[tab] ? <Ready data={data} offline={offline} /> : <Skeleton blocks={[[234, 8], [25, 10], [180, 2]]} />}{calendar}</>}
    </Screen>
  );
};
