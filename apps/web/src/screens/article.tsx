import type { NewsArticle as Data } from '@pentad/shared/schemas';
import { ukWhen } from '@pentad/core/format';
import { ArticleGraphic } from '../components/article-graphics.tsx';
import { ArticleRows, kindAndTime } from '../components/article-row.tsx';
import { Cover } from '../components/cover.tsx';
import { Icon } from '../components/icon.tsx';
import { Heading, Logo } from '../components/parts.tsx';
import { Screen, Skeleton } from '../components/screen.tsx';
import { Link, secure } from '../router.tsx';
import { apiPath, assetPath } from '../routes.ts';

const Out = ({ to, children }: { to: string; children: string }) => (secure(to) ? <a href={to} target="_blank" rel="noopener noreferrer">{children}</a> : <>{children}</>);

const Text = ({ data: d }: { data: Data }) => {
  const last = d.paragraphs.length - 1;
  return <div className="arttext">{d.paragraphs.map((p, k) => <div key={k}><p>{p}</p>{d.graphics.filter(g => Math.min(g.after, last) === k).map((g, n) => <ArticleGraphic key={n} g={g} asOf={d.as_of} />)}</div>)}</div>;
};

const Ready = ({ data: d }: { data: Data }) => (
  <article className="art">
    <Cover cover={d.cover} />
    <div className="arthead"><p className="artmeta">{kindAndTime(d, d.as_of)}</p>{d.sample && <span className="sample">Sample data</span>}</div>
    <h1>{d.title}</h1>
    {d.withdrawn ? (
      <div className="card artnote gone"><b>Withdrawn</b><p>{d.withdrawn.text}</p><span>{ukWhen(d.withdrawn.at, d.as_of)}</span></div>
    ) : (
      <>
        {d.revised.map(n => <p key={n.text} className="artrevised">{n.text}</p>)}
        <p className="artlead">{d.standfirst}</p>
        {d.names.length > 0 && <div className="artnames">{d.names.map(n => <Link key={n.symbol} className="artname" to={assetPath(n.symbol)}><Logo symbol={n.symbol} mark={n.logo} size={22} /><b>{n.symbol}</b><Icon name="chevron-right" size={14} weight={2.4} /></Link>)}</div>}
        {d.notes.map(n => <div key={n.at + n.text} className="card artnote"><b>Correction</b><p>{n.text}</p><span>{ukWhen(n.at, d.as_of)}</span></div>)}
        <Text data={d} />
      </>
    )}
    <Heading>Sources</Heading>
    <ul className="card artfrom">{d.sources.map(s => <li key={s.url + s.what}><b><Out to={s.url}>{s.what}</Out></b><span>{`${s.name} · ${ukWhen(s.at, d.as_of)}`}</span></li>)}</ul>
    <p className="artby">{`Written by AI from ${d.sources.length} ${d.sources.length === 1 ? 'source' : 'sources'}. Checked by code and two AI editors.`}</p>
    {d.credits.map(c => <p key={c.text} className="artcredit"><Out to={c.url}>{c.text}</Out></p>)}
    {d.more.length > 0 && <><Heading>More from Pentad</Heading><ArticleRows articles={d.more} asOf={d.as_of} /></>}
  </article>
);

const Loading = () => <Skeleton blocks={[[150, 4], [134, 13], [297, 15], [448, 14], [209, 15], [93, 12], [376, 24]]} />;

export const Article = ({ id }: { id: string }) => (
  <Screen<Data> id="77-article" path={apiPath('articles', id)} back={{ label: 'Market news', to: '/news' }} loading={<Loading />} missing="There is no article at this address.">
    {data => <Ready data={data} />}
  </Screen>
);
