import { useEffect, useRef, useState } from 'react';
import { onEnter } from '../components/action.tsx';
import { Icon } from '../components/icon.tsx';
import { Chevron, Heading, LinkRow } from '../components/parts.tsx';
import { OwnScreen } from '../components/screen.tsx';
import { articlePath, find, ORDER, topicPath, TOPICS, type Article } from '../help/articles.ts';
import { Drawn } from '../help/draw.tsx';
import { keepTyped, lastTyped, markRead, readOnes } from '../help/read.ts';
import { search } from '../help/search.ts';
import { WORDS, type Word } from '../help/words.ts';
import { Link } from '../router.tsx';

const HOME = { label: 'Help and glossary', to: '/help' };
const GLOSSARY = 'words';

const Tick = ({ on }: { on: boolean }) => (on ? <span className="c-mint" role="img" aria-label="Read"><Icon name="check" size={18} weight={2.6} /></span> : null);
const Row = ({ a, sub, read }: { a: Article; sub?: string; read: ReadonlySet<string> }) => (
  <Link className="mrow" to={articlePath(a.id)}><span className="row-main"><b>{a.title}</b>{sub && <span className="sub">{sub}</span>}</span><Tick on={read.has(a.id)} /><Chevron /></Link>
);
const Meaning = ({ w }: { w: Word }) => (
  <div><dt>{w.word}{w.also && <span className="muted">{` · ${w.also}`}</span>}</dt><dd>{w.means}{w.more && find(w.more) && <> <Link className="c-lime" to={articlePath(w.more)}>More</Link></>}</dd></div>
);

const Results = ({ typed, read }: { typed: string; read: ReadonlySet<string> }) => {
  const { articles, words } = search(typed);
  if (!articles.length && !words.length) return <p className="plain" role="status">Nothing found. Try a single word, such as “stop” or “passkey”.</p>;
  return (
    <>
      {words.length > 0 && <dl className="card help-dl">{words.map(w => <Meaning key={w.word} w={w} />)}</dl>}
      {articles.length > 0 && <div className="card help-list">{articles.map(([t, a]) => <Row key={a.id} a={a} sub={t.title} read={read} />)}</div>}
    </>
  );
};

/** Screen 50 (APP-250): the way from the first sign-in to the hard parts, and a search. It asks the Worker nothing. */
export const Help = () => {
  const [typed, set] = useState(lastTyped), [read] = useState(readOnes);
  const type = (v: string): void => { keepTyped(v); set(v); };
  const next = ORDER.find(([, a]) => !read.has(a.id))?.[1], done = ORDER.filter(([, a]) => read.has(a.id)).length;
  return (
    <OwnScreen id="50-help" back={{ label: 'Menu', to: '/menu' }} title={HOME.label}>
      <div className="field"><Icon name="search" size={20} /><input type="search" aria-label="Search the help" placeholder="Search the help" autoComplete="off" enterKeyHint="search" maxLength={60} value={typed} onChange={e => type(e.target.value)} onKeyDown={onEnter()} /></div>
      {typed.trim() ? <Results typed={typed} read={read} /> : (
        <>
          {next && (
            <Link className="card cta help-next" to={articlePath(next.id)}>
              <div className="cta-text"><div className="cta-sub">{done ? 'Read on' : 'Start here'}</div><div className="cta-title">{next.title}</div></div>
              <span className="arrow-btn"><Icon name="arrow-right" size={18} weight={2.4} /></span>
            </Link>
          )}
          <Heading right={done > 0 && <span className="muted">{`${done} of ${ORDER.length} read`}</span>}>Step by step</Heading>
          <ol className="card help-list">
            {TOPICS.map((t, k) => {
              const n = t.articles.filter(a => read.has(a.id)).length;
              return <li key={t.id}><Link className="mrow" to={topicPath(t.id)}><i className="help-no" aria-hidden="true">{k + 1}</i><b>{t.title}</b>{n === t.articles.length ? <Tick on /> : <span className="muted help-count">{n ? `${n} of ${t.articles.length}` : t.articles.length}</span>}<Chevron /></Link></li>;
            })}
          </ol>
          <LinkRow to={topicPath(GLOSSARY)} icon="file-text" label="Glossary" />
        </>
      )}
    </OwnScreen>
  );
};

const Glossary = () => {
  const letters = [...new Set(WORDS.map(w => w.word[0]!.toUpperCase()))].sort();
  return (
    <OwnScreen id="51-help-topic" back={HOME} title="Glossary">
      {letters.map(l => <section key={l}><h2 className="help-letter">{/\d/.test(l) ? '0–9' : l}</h2><dl className="card help-dl">{WORDS.filter(w => w.word[0]!.toUpperCase() === l).map(w => <Meaning key={w.word} w={w} />)}</dl></section>)}
    </OwnScreen>
  );
};
const None = ({ id }: { id: string }) => <OwnScreen id={id} back={HOME} title="Help"><p className="plain" role="alert">There is no such page in the help.</p></OwnScreen>;

export const HelpTopic = ({ id }: { id: string }) => {
  const at = TOPICS.findIndex(t => t.id === id), topic = TOPICS[at], [read] = useState(readOnes);
  if (id === GLOSSARY) return <Glossary />;
  if (!topic) return <None id="51-help-topic" />;
  return (
    <OwnScreen id="51-help-topic" back={HOME} title={topic.title}>
      <p className="plain">{topic.sum}</p>
      <div className="card help-list">{topic.articles.map(a => <Row key={a.id} a={a} read={read} />)}</div>
    </OwnScreen>
  );
};

/** It counts as read once its end has been on the screen. */
function useRead(id: string): (e: HTMLElement | null) => void {
  const watching = useRef<IntersectionObserver | null>(null);
  useEffect(() => () => watching.current?.disconnect(), []);
  return e => {
    watching.current?.disconnect();
    if (!e) return;
    if (!('IntersectionObserver' in window)) { markRead(id); return; }
    watching.current = new IntersectionObserver(seen => { if (seen.some(s => s.isIntersecting)) markRead(id); });
    watching.current.observe(e);
  };
}

export const HelpArticle = ({ topic: of, id }: { topic: string; id: string }) => {
  const at = ORDER.findIndex(([t, a]) => t.id === of && a.id === id), end = useRead(id);
  if (at < 0) return <None id="52-help-article" />;
  const [topic, article] = ORDER[at]!, next = ORDER[at + 1];
  return (
    <OwnScreen id="52-help-article" back={{ label: topic.title, to: topicPath(topic.id) }} title={article.title}>
      <p className="help-sum">{article.sum}</p>
      <Drawn text={article.text} />
      <i ref={end} className="help-end" />
      {article.open && <Link className="btn outline block left" to={article.open[1]}>{`Open ${article.open[0]}`}<Chevron /></Link>}
      {next && <Link className="card cta help-next" to={articlePath(next[1].id)}><div className="cta-text"><div className="cta-sub">Next</div><div className="cta-title">{next[1].title}</div></div><span className="arrow-btn"><Icon name="arrow-right" size={18} weight={2.4} /></span></Link>}
    </OwnScreen>
  );
};
