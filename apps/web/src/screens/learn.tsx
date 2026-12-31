import { useEffect, useRef, useState } from 'react';
import { Icon } from '../components/icon.tsx';
import { Chevron, KeyValues } from '../components/parts.tsx';
import { OwnScreen } from '../components/screen.tsx';
import { articlePath } from '../help/articles.ts';
import { doneOnes, markDone } from '../learn/done.ts';
import { Mark, Wordmark } from '../learn/mark.tsx';
import { LESSONS, PATHS, lessonPath, type Ask, type Lesson as One, type Path } from '../learn/paths.ts';
import { learning } from '../learn/remind.ts';
import { Sketch } from '../learn/sketch.tsx';
import { Link } from '../router.tsx';

const Row = ({ of, done }: { of: One; done: boolean }) => (of.cards
  ? <Link className="mrow" to={lessonPath(of.id)}><b>{of.title}</b>{done && <span className="c-mint" role="img" aria-label="Done"><Icon name="check" size={18} weight={2.6} /></span>}<Chevron /></Link>
  : <div className="mrow soon"><b>{of.title}</b><span className="muted">Soon</span></div>);

/** Screen 66 (APP-291): five paths of short lessons. It asks the Worker nothing. */
export const Learn = () => {
  const [done] = useState(doneOnes), next = LESSONS.find(([, l]) => l.cards && !done.has(l.id));
  return (
    <OwnScreen id="66-learn" back={{ label: 'Menu', to: '/menu' }} title="Learn">
      <div className="learn-top"><Mark size={148} done={done} /><p className="learn-name"><Wordmark /></p><p className="muted">Five paths. Finish one and its blade lights up.</p></div>
      {next && (
        <Link className={`card cta learn-next ${next[0].blade}`} to={lessonPath(next[1].id)}>
          <div className="cta-text"><div className="cta-sub">{done.size ? 'Next lesson' : 'Start here'}</div><div className="cta-title">{next[1].title}</div></div>
          <span className="arrow-btn"><Icon name="arrow-right" size={18} weight={2.4} /></span>
        </Link>
      )}
      <div className="learn-paths">
        {PATHS.map(p => {
          const n = p.lessons.filter(l => done.has(l.id)).length;
          return (
            <details key={p.id} className={`card ${p.blade}`} name="path">
              <summary><Mark size={34} done={done} only={p} /><span className="row-main"><b>{p.title}</b><span className="bits" role="img" aria-label={`${n} of ${p.lessons.length} done`}>{p.lessons.map(l => <i key={l.id} className={done.has(l.id) ? 'on' : ''} />)}</span></span><Icon name="chevron-down" size={20} /></summary>
              {p.lessons.map(l => <Row key={l.id} of={l} done={done.has(l.id)} />)}
            </details>
          );
        })}
      </div>
    </OwnScreen>
  );
};

const Question = ({ of, answered }: { of: Ask; answered: () => void }) => {
  const [tapped, tap] = useState<number | null>(null);
  return (
    <>
      <div className="answers">
        {of.answers.map((a, k) => {
          const look = tapped === null ? '' : k === of.right ? 'right' : k === tapped ? 'wrong' : 'rest';
          return <button key={a} type="button" className={`answer ${look}`} disabled={tapped !== null} onClick={() => { tap(k); answered(); }}>{a}{look === 'right' && <Icon name="circle-check" size={20} />}{look === 'wrong' && <Icon name="circle-x" size={20} />}</button>;
        })}
      </div>
      <p className="why" role="status">{tapped !== null && <><b>{tapped === of.right ? 'Right. ' : 'Not quite. '}</b>{of.why}</>}</p>
    </>
  );
};

const Cards = ({ path, lesson }: { path: Path; lesson: One }) => {
  const cards = lesson.cards!, [at, to] = useState(0), [open, unlock] = useState(false), ref = useRef<HTMLElement>(null), card = cards[at];
  useEffect(() => { if (at > 0) ref.current?.focus(); }, [at]);
  const next = (): void => { unlock(false); if (at === cards.length - 1) markDone(lesson.id); to(at + 1); window.scrollTo(0, 0); };
  const following = path.lessons.slice(path.lessons.indexOf(lesson) + 1).find(l => l.cards);
  return (
    <div className={`lesson ${path.blade}`}>
      <div className="steps" role="img" aria-label={card ? `Card ${at + 1} of ${cards.length}` : 'Finished'}>{cards.map((c, k) => <i key={c.title} className={k <= at ? 'on' : ''} />)}</div>
      <section ref={ref} tabIndex={-1} key={at} className="lcard">
        {card ? (
          <>
            {card.kind === 'say' && <div className="lpic">{'Own' in card.picture ? <card.picture.Own /> : 'rows' in card.picture ? <KeyValues rows={card.picture.rows} /> : <Sketch of={card.picture} />}</div>}
            <h2>{card.title}</h2>
            {card.kind !== 'ask' && <p>{card.text}</p>}
            {card.kind === 'try' && <card.Play />}
            {card.kind === 'ask' && <Question of={card} answered={() => unlock(true)} />}
          </>
        ) : (
          <div className="lend"><Mark size={148} done={doneOnes()} /><h2>Done</h2><p>{lesson.keep}</p></div>
        )}
      </section>
      {card ? <button type="button" className="btn primary block" disabled={card.kind === 'ask' && !open} onClick={next}>{card.kind === 'ask' && !open ? 'Choose one' : 'Next'}</button> : (
        <>
          <Link className="btn primary block" to={following ? lessonPath(following.id) : '/learn'}>{following ? `Next: ${following.title}` : 'Back to Learn'}</Link>
          {lesson.more && <Link className="btn block" to={articlePath(lesson.more)}>More in Help</Link>}
        </>
      )}
    </div>
  );
};

/** Screen 67 (APP-292): one lesson, a card at a time. */
export const Lesson = ({ id }: { id: string }) => {
  const found = LESSONS.find(([, l]) => l.id === id && l.cards);
  useEffect(() => { if (found) learning(); }, [found]);
  return (
    <OwnScreen id="67-lesson" back={{ label: 'Learn', to: '/learn' }} title={found?.[1].title ?? 'Learn'}>
      {found ? <Cards path={found[0]} lesson={found[1]} /> : <p className="plain" role="alert">There is no such lesson.</p>}
    </OwnScreen>
  );
};
