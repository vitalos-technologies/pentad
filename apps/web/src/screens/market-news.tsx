import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react';
import type { News as Data, NewsEdition, NewsItem, NewsOutlet, OfficialRecord } from '@pentad/shared/schemas';
import { signedPct, ukDay, ukWhen } from '@pentad/core/format';
import { signed } from '@pentad/shared/intel-words';
import { Reason } from '../components/action.tsx';
import { ArticleRows } from '../components/article-row.tsx';
import { Icon } from '../components/icon.tsx';
import { AGENTS, Chevron, Credit, Heading, Logo, nameTone, Tile, tone } from '../components/parts.tsx';
import { Screen, Skeleton } from '../components/screen.tsx';
import { useStays } from '../components/shell.tsx';
import { useMarks } from '../marks.ts';
import { Link, secure, useKept } from '../router.tsx';
import { apiPath, intelPath, namePath } from '../routes.ts';

const SECTIONS: Record<string, string> = { all: 'All', names: 'Your stocks', pentad: 'Pentad', official: 'Official', markets: 'Markets', economy: 'Economy', companies: 'Companies', tech: 'Technology', crypto: 'Crypto', saved: 'Saved' };
const KINDS: Partial<Record<NewsItem['kind'], string>> = { company: 'Company update', earnings: 'Earnings', analyst: 'Analyst', filing: 'Filing', economy: 'Economy' };
const HOUR = 3_600_000;

const age = (at: string, asOf: string): string => {
  const hours = (Date.parse(asOf) - Date.parse(at)) / HOUR;
  return hours < 1 ? `${Math.max(1, Math.round(hours * 60))}m` : hours < 24 ? `${Math.floor(hours)}h` : ukDay(at, asOf);
};

/** For a second link to the same place, right beside the first: named once, and one stop for a keyboard. */
const AGAIN = { 'aria-hidden': true, tabIndex: -1 } as const;
/** To the story itself, in a new tab: https only, whatever the answer says. An article of Pentad's own is a page of the app. Without either it leads to the name. */
const Story = ({ n, className, children, again }: { n: NewsItem; className: string; children: ReactNode; again?: true }) => {
  if (n.url && secure(n.url)) return <a className={className} {...(again && AGAIN)} href={n.url} target="_blank" rel="noopener noreferrer">{children}</a>;
  const to = n.page ?? (n.names[0] && namePath(n.names[0]));
  return to ? <Link className={className} to={to} {...(again && AGAIN)}>{children}</Link> : <div className={className}>{children}</div>;
};

/** One of the three patterns, always the same one for the same story, so that a column of one outlet's is not one picture over and over. */
const pattern = (id: string): number => { let n = 0; for (let k = 0; k < id.length; k++) n = (n * 31 + id.charCodeAt(k)) % 3; return n; };
/**
 * A story's picture when it came with one that may be shown. An outlet's never does: its place has the outlet's initials on a colour of its own, drawn here, and
 * no logo (CMP-015). Any other without one has the name's own mark, or a sign for news. Nothing moves when a picture doesn't come (DAT-023).
 */
const Picture = ({ n, of, height }: { n: NewsItem; of: readonly NewsOutlet[]; height: number }) => {
  const [lost, lose] = useState<string | null>(null), outlet = of.find(o => o.id === n.outlet);
  if (n.image && n.image !== lost) return <span className="picture" style={{ height }}><img src={n.image} alt="" height={height} onError={() => lose(n.image)} /></span>;
  if (outlet) return <span className={`picture cover p${pattern(n.id)}`} style={{ height, backgroundColor: `var(--cover-${outlet.cover})`, fontSize: Math.round(height * 0.36) }} aria-hidden="true">{outlet.initials}</span>;
  return <span className="picture" style={{ height }}>{n.names[0] && n.kind !== 'economy' ? <Logo symbol={n.names[0].symbol} mark={n.names[0].logo} size={Math.round(height * 0.56)} /> : <Icon name="newspaper" size={Math.round(height * 0.5)} weight={1.6} />}</span>;
};

interface Marks { is: (id: string, was: boolean) => boolean; turn: (id: string, on: boolean) => void; busy: boolean; at: string | null }
interface Page { data: Data; marks: Marks; offline: boolean }
/** Only on what can be kept. */
const Save = ({ n, page: { marks, offline } }: { n: NewsItem; page: Page }) => {
  if (n.saved === null) return null;
  const on = marks.is(n.id, n.saved);
  return <button type="button" className={`hit ${on ? 'c-lime' : ''}`} aria-pressed={on} aria-label={`Save: ${n.headline.replace('\n', ' ')}`} disabled={marks.busy || offline} aria-busy={marks.at === n.id || undefined} onClick={() => marks.turn(n.id, !on)}><Icon name="bookmark" filled={on} /></button>;
};

/** "Example Post and 2 others", then how long ago. */
const told = (n: NewsItem, asOf: string): string => [n.source && `${n.source}${n.also.length ? ` and ${n.also.length} other${n.also.length > 1 ? 's' : ''}` : ''}`, n.published_at && age(n.published_at, asOf)].filter(Boolean).join(' · ');
/** How far that stock has moved today, which is not what the story did to it. */
const Move = ({ of: { change_bps: move } }: { of: NewsItem['names'][number] }) => (move === null ? null : <>{' '}<span className={`news-move ${tone(move)}`}>{signedPct(BigInt(move), 1)}</span></>);
/** Whom a story is about, who tells it and how old it is. `under`: the stock whose heading it stands below. */
const Meta = ({ n, asOf, under }: { n: NewsItem; asOf: string; under?: string | undefined }) => {
  const rest = told(n, asOf), names = n.names.filter(x => x.symbol !== under);
  return <>{names.map((name, k) => <Fragment key={name.symbol}>{k > 0 && ' · '}<b className={name.colour ? `c-${name.colour}` : nameTone(name.symbol)}>{name.symbol}</b><Move of={name} /></Fragment>)}{names.length > 0 && rest && ' · '}{rest}</>;
};
const since = (at: string, asOf: string): string => { const minutes = Math.max(1, Math.round((Date.parse(asOf) - Date.parse(at)) / 60_000)), days = Math.floor(minutes / 1440); return minutes < 60 ? `${minutes}\u00a0min\u00a0ago` : days < 1 ? `${Math.floor(minutes / 60)}\u00a0h\u00a0ago` : `${days}\u00a0day${days > 1 ? 's' : ''}\u00a0ago`; };
/** The engine's own reading of the stock. Its words say whose it is: nobody has judged the headline above it. */
const Reading = ({ n: { reading, names: [name] }, asOf }: { n: NewsItem; asOf: string }) => (reading && name ? <Link className="news-reading" to={intelPath(name.symbol)}>{`Pentad’s reading of ${name.symbol}: ${signed(reading.value)}, ${since(reading.at, asOf)}`}</Link> : null);

const Lead = ({ n, page }: { n: NewsItem; page: Page }) => {
  const [name] = n.names, { data } = page;
  return (
    <article className="card feature">
      <Story n={n} className="feature-pic" again><Picture n={n} of={data.outlets} height={122} /></Story>
      <div className="feature-body">
        <div className="feature-meta">
          {n.outlet === null && name ? <><Logo symbol={name.symbol} mark={name.logo} size={23} /><b>{name.symbol}<Move of={name} /><i>·</i></b><span>{[KINDS[n.kind], told(n, data.as_of)].filter(Boolean).join(' \u00a0· \u00a0')}</span></> : <span><Meta n={n} asOf={data.as_of} /></span>}
          <Save n={n} page={page} />
        </div>
        <Story n={n} className="feature-title">{n.headline.split('\n').map((l, k) => <Fragment key={l}>{k > 0 && <br />}{l}</Fragment>)}</Story>
        {n.standfirst && <p className="news-stand">{n.standfirst}</p>}
        <Reading n={n} asOf={data.as_of} />
        {n.used_by && <Link className="feature-used" to="/runs/latest"><span className="c-purple"><Icon name="file-text" size={18} /></span>{`Used by ${AGENTS[n.used_by].name}`}<Icon name="chevron-right" size={16} weight={2.4} /></Link>}
      </div>
    </article>
  );
};

const Rows = ({ stories, page, keep = false, under }: { stories: readonly NewsItem[]; page: Page; keep?: boolean; under?: string }) => (
  <div className="rows">
    {stories.map(n => (
      <div key={n.id} className="news-row">
        <div className="news-words"><Story n={n} className="news-story"><div className="news-meta"><Meta n={n} asOf={page.data.as_of} under={under} /></div><div className="news-title">{n.headline}</div></Story><Reading n={n} asOf={page.data.as_of} /></div>
        {keep && <Save n={n} page={page} />}
        <Story n={n} className="news-pic" again><Picture n={n} of={page.data.outlets} height={52} /></Story>
      </div>
    ))}
  </div>
);

/** An outlet's own list: the headline, and how old it is. */
const Lines = ({ stories, asOf }: { stories: readonly NewsItem[]; asOf: string }) => (
  <div className="lines">
    {stories.map(n => (
      <Story key={n.id} n={n} className="news-line">
        {n.published_at && <time dateTime={n.published_at}>{age(n.published_at, asOf)}</time>}
        <span><span className="news-title">{n.headline}</span>{n.names.length > 0 && <span className="news-meta"><Meta n={{ ...n, source: null, published_at: null }} asOf={asOf} /></span>}</span>
      </Story>
    ))}
  </div>
);

/** What a section has more of than stands here. */
const All = ({ total, of, show }: { total?: number; of: string; show: () => void }) => <button type="button" className="hit more" aria-label={`View all${total ? ` ${total}` : ''} of ${of}`} onClick={show}>{`View all${total ? ` ${total}` : ''}`}</button>;
/** A subject: its weightiest story, and the next ones. */
const Subject = ({ of: { id, first, next, total }, page: { data }, show }: { of: NewsEdition['subjects'][number]; page: Page; show: (section: string) => void }) => {
  const name = SECTIONS[id]!, meta = (n: NewsItem): ReactNode => <div className="news-meta"><Meta n={n} asOf={data.as_of} /></div>;
  return (
    <section className="news-subject" aria-label={name}>
      <Heading {...(total > 1 + next.length && { right: <All total={total} of={name} show={() => show(id)} /> })}>{name}</Heading>
      <div className="card news-block">
        <Story n={first} className="block-first"><Picture n={first} of={data.outlets} height={80} /><div>{meta(first)}<div className="news-title">{first.headline}</div></div></Story>
        {next.map(n => <Story key={n.id} n={n} className="block-next">{meta(n)}<div className="news-title">{n.headline}</div></Story>)}
      </div>
    </section>
  );
};
/** Every outlet's own list, with what belongs in no subject. */
const Outlets = ({ of, show }: { of: readonly NewsOutlet[]; show: (section: string) => void }) => (
  <section aria-label="By outlet">
    <Heading>By outlet</Heading>
    <div className="card news-outlets">
      {of.map(o => <button key={o.id} type="button" onClick={() => show(o.id)}><span className="picture cover p0" style={{ backgroundColor: `var(--cover-${o.cover})` }} aria-hidden="true">{o.initials}</span><b>{o.name}</b><span>{o.stories}</span><Chevron /></button>)}
    </div>
  </section>
);

/** What offices published, by the office's own title or our code's line from its figures: nobody chose it. Each opens the office's own page. */
const Records = ({ records, asOf }: { records: readonly OfficialRecord[]; asOf: string }) => (
  <div className="lines">
    {records.map(r => {
      const line = <><time dateTime={r.at}>{age(r.at, asOf)}</time><span><span className="news-title">{r.title}</span><span className="news-meta">{r.names.map(n => <Fragment key={n}><b className={nameTone(n)}>{n}</b>{' · '}</Fragment>)}{r.office}{r.changed && ' · page changed'}</span>{r.refused && <span className="news-meta">{r.refused}</span>}</span></>;
      return secure(r.url) ? <a key={r.id} className="news-line" href={r.url} target="_blank" rel="noopener noreferrer">{line}</a> : <div key={r.id} className="news-line">{line}</div>;
    })}
  </div>
);
/** What became of a week's records, why a title is missing, and how many notices aren't here at all. */
const Week = ({ of: { records, kept_out: out, week: w } }: { of: Data['official'] }) => {
  const left = [...(records.some(r => r.untitled) ? ['Some titles aren’t shown: they may point at a person.'] : []), ...(out ? [`${out} ${records.length ? 'more ' : ''}${out === 1 ? 'notice isn’t' : 'notices aren’t'} here: minor, off topic, not in English, withdrawn, or worded for an AI.`] : [])].join(' ');
  if (!w) return left ? <p className="news-note">{left}</p> : null;
  const no = w.refused.reduce((n, r) => n + r.count, 0), many = (n: number, what: string): string => `${n} ${what}${n === 1 ? '' : 's'}`;
  const said = [many(records.length, 'record'), ...(w.articles || no ? [many(w.articles, 'article')] : []), ...(no ? [`${no} refused (${w.refused.map(r => `${r.by.replace(/^The /, '').toLowerCase()} ${r.count}`).join(', ')})`] : [])].join(', ');
  return <p className="news-note">{`The last 7 days: ${said}. ${left}`.trim()}</p>;
};

const Edition = ({ of: { lead, yours, subjects }, page, show }: { of: NewsEdition; page: Page; show: (section: string) => void }) => {
  const { outlets, pentad, official: { records }, as_of } = page.data;
  return (
    <>
      {!lead && pentad.length + records.length + yours.length + subjects.length === 0 && <p className="plain">No news in the last three days.</p>}
      {lead && <Lead n={lead} page={page} />}
      {yours.length > 0 && <><Heading right={<All of="Your stocks" show={() => show('names')} />}>Your stocks</Heading><Rows stories={yours} page={page} /></>}
      {pentad.length > 0 && <><Heading right={<All of="Pentad" show={() => show('pentad')} />}>From Pentad</Heading><ArticleRows articles={pentad} asOf={as_of} /></>}
      {subjects.map(s => <Subject key={s.id} of={s} page={page} show={show} />)}
      {records.length > 0 && <><Heading right={<All of="Official news" show={() => show('official')} />}>Official news</Heading><Records records={records} asOf={as_of} /></>}
      {outlets.length > 0 && <Outlets of={outlets} show={show} />}
    </>
  );
};

/** How new this is, where it isn't of just now. Null otherwise: who sent nothing is simply not here, and Sources says who. */
function note({ outlets, alpaca, waits, as_of }: Data): string | null {
  const clock = (at: string): string => ukWhen(at, as_of).replace('Today, ', ''), all = [...outlets, ...(alpaca?.at ? [{ ...alpaca, at: alpaca.at, name: 'Alpaca' }] : [])];
  const oldest = all.map(o => o.at).sort()[0], old = all.filter(o => o.state === 'old'), since = old.map(o => o.at).sort()[0];
  if (waits) return `${oldest ? `As of ${clock(oldest)}` : 'These are from before'}: the evening run comes first.`;
  if (!oldest) return 'These came with the evening run.';
  return since ? `${old.length > 2 ? `${old.length} sources` : old.map(o => o.name).join(' and ')}: as of ${clock(since)}.` : null;
}

const NOTHING: Record<string, string> = { names: 'No news about your stocks in the last days.', saved: 'Nothing saved yet.' };
/** An outlet's own list names it once, with the way to its site. */
const List = ({ page }: { page: Page }) => {
  const { data } = page, outlet = data.outlets.find(o => o.id === data.tab);
  if (data.tab === 'pentad') return <ArticleRows articles={data.pentad} asOf={data.as_of} />;
  if (data.tab === 'official') return <><Week of={data.official} />{data.official.records.length === 0 && <p className="plain">No other official news in the last 7 days.</p>}<Records records={data.official.records} asOf={data.as_of} /></>;
  if (!data.list.length && !outlet) return <p className="plain">{NOTHING[data.tab] ?? 'Nothing here now.'}</p>;
  // His own stand stock by stock, the one with the newest story first.
  const mine = data.tab === 'names' ? new Map<string, NewsItem[]>() : null;
  if (mine) for (const n of data.list) { const of = (n.names.find(x => x.mine) ?? n.names[0])?.symbol ?? ''; mine.set(of, [...(mine.get(of) ?? []), n]); }
  if (mine) return <>{[...mine].map(([symbol, stories]) => <section key={symbol} aria-label={symbol}><Heading right={<Move of={stories[0]!.names.find(x => x.symbol === symbol)!} />}>{symbol}</Heading><Rows stories={stories} page={page} keep under={symbol} /></section>)}</>;
  if (!outlet) return <Rows stories={data.list} page={page} keep />;
  return (
    <>
      <p className="news-from"><span>{`${outlet.name}, as of ${ukWhen(outlet.at, data.as_of).replace('Today, ', '')}`}</span>{outlet.site && secure(outlet.site) && <a href={outlet.site} target="_blank" rel="noopener noreferrer">{'Its site '}<Icon name="arrow-up-right" size={15} weight={2.2} /></a>}</p>
      {data.list.length > 0 ? <Lines stories={data.list} asOf={data.as_of} /> : <p className="plain">Nothing here now.</p>}
    </>
  );
};

const Ready = ({ data, offline, show }: { data: Data; offline: boolean; show: (section: string) => void }) => {
  const marks = useMarks(data.as_of, id => apiPath('news', id, '/save')), page = { data, marks, offline }, says = ['saved', 'pentad', 'official'].includes(data.tab) || data.outlets.some(o => o.id === data.tab) ? null : note(data);
  return (
    <>
      {says && <p className="news-note" role="status">{says}</p>}
      <Reason offline={false} problem={marks.problem} />
      {data.edition ? <Edition of={data.edition} page={page} show={show} /> : <List page={page} />}
      <Credit of={data.credit} />
      {data.official.credits.map(c => <Credit key={c.text} of={c} />)}
    </>
  );
};

/** All first and Saved last. A section that nothing can fill isn't among them, and an outlet is there while its list is open. */
const sectionsOf = (data: Data | null, open: string): (readonly [id: string, label: string])[] => [...['all', ...(data?.sections ?? ['names'])].map(id => [id, SECTIONS[id]!] as const), ...(data?.outlets.filter(o => o.id === open).map(o => [o.id, o.name] as const) ?? []), ['saved', 'Saved']];
/** One row to the side. It stays under the bar while the page scrolls (APP-313). */
const Sections = ({ data, value, show }: { data: Data | null; value: string; show: (section: string) => void }) => {
  const row = useRef<HTMLDivElement>(null), all = sectionsOf(data, value), [began, over] = useStays();
  // The marked one is never out of sight.
  useEffect(() => { const r = row.current, on = r?.querySelector<HTMLElement>('[aria-pressed=true]'); if (r && on) r.scrollLeft = on.offsetLeft - (r.clientWidth - on.offsetWidth) / 2; }, [value, all.length]);
  return <><i ref={began} className="began" /><div className={`chips sections${over ? ' over' : ''}`} role="group" aria-label="Section" ref={row}>{all.map(([id, label]) => <button key={id} type="button" className="chip" aria-pressed={id === value} onClick={() => show(id)}>{id === 'saved' && <Icon name="bookmark" size={17} />}{label}</button>)}</div></>;
};

/** The room of an edition before it is here: the big story, your stocks, Pentad's articles, the subjects, the official news, the outlets, and whose words these are. */
const EDITION = [[265, 8], [25, 10], [271, 2], [25, 10], [206, 2], ...[243, 278, 296, 243, 173, 272, 158].flatMap((h): [number, number][] => [[25, 10], [h, 4]]), [54, 10]] as const;
const isSection = (v: unknown): boolean => typeof v === 'string' && /^[a-z][a-z0-9-]{1,19}$/.test(v);
export const MarketNews = () => {
  const [tab, keep] = useKept('tab', 'all', isSection);
  /** A section begins at its own top. Where the row has stayed under the bar it stays there, and doesn't leave the finger that has just touched it. */
  const show = (section: string): void => {
    const page = document.documentElement, row = document.querySelector('.sections'), stays = row ? parseFloat(getComputedStyle(row).top) : NaN;
    const began = row?.previousElementSibling?.getBoundingClientRect().top ?? 0;
    keep(section);
    page.scrollTop = stays > 0 ? Math.min(page.scrollTop, Math.max(0, Math.ceil(page.scrollTop + began - stays) + 2)) : 0;
  };
  const calendar = <Link className="card linkrow slimrow" to="/calendar"><Tile icon="calendar" size={36} /><b>Market calendar</b><Chevron /></Link>;
  return (
    <Screen<Data> id="07-market-news" about={d => [d.tab, d.edition, d.pentad, d.official, d.list]} path={`/api/news?tab=${tab}`} title={{ text: 'Market news', look: 'compact' }} loading={<Skeleton blocks={[[32, 5], ...EDITION, [48, 27]]} />} without={<><Sections data={null} value={tab} show={show} />{calendar}</>}>
      {(data, offline) => {
        // Until the chosen section is here nothing of the one before stands under it. One that is gone was answered with All.
        const here = data.tab === tab || !sectionsOf(data, tab).some(([id]) => id === tab);
        return <><Sections data={data} value={here ? data.tab : tab} show={show} />{here ? <Ready data={data} offline={offline} show={show} /> : <Skeleton blocks={[[234, 8], [25, 10], [180, 2]]} />}{calendar}</>;
      }}
    </Screen>
  );
};
