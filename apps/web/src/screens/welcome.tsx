import { useEffect, useRef, useState, type ReactNode, type SyntheticEvent } from 'react';
import { Icon } from '../components/icon.tsx';
import { AgentIcon, AGENTS, type Agent } from '../components/parts.tsx';
import { ON } from '../help/facts.ts';
import { go } from '../router.tsx';

/** Three cards, each with one thought: who does the work, who decides, and how to stop it. */
const CARDS: readonly { title: string; text: string; picture: ReactNode }[] = [
  { title: 'Five agents do the research', text: 'Every evening they check the stocks and coins on your list, and say why.', picture: <div className="wel-ring">{(Object.keys(AGENTS) as Agent[]).map(a => <span key={a}><AgentIcon agent={a} size={34} /></span>)}<b><Icon name="logo" size={44} /></b></div> },
  { title: 'You decide', text: 'They propose a trade. Nothing is bought until you approve it.', picture: <div className="card wel-card"><div className="sigs">{(ON.news ? ['F+', 'S+', 'T+'] : ['F+', 'T+']).map(s => <span key={s}>{s}</span>)}</div><i className="wel-yes"><Icon name="check" size={20} weight={2.6} />Approve</i></div> },
  { title: 'You can stop it at any time', text: 'One button ends all trading. It needs no passkey.', picture: <div className="wel-stop"><Icon name="octagon" size={84} weight={1.6} /></div> },
];

/** The welcome (APP-256), over whatever is open. It says what Pentad is and changes nothing. */
export function Welcome({ close }: { close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null), [at, to] = useState(0), last = at === CARDS.length - 1, { title, text, picture } = CARDS[at]!;
  // The card itself has the focus, not "Skip": nobody has chosen anything yet.
  useEffect(() => { ref.current?.showModal(); ref.current?.focus(); }, []);
  const next = (): void => { if (!last) { to(at + 1); return; } close(); if (window.location.pathname !== '/start') go('/start'); };
  return (
    <dialog ref={ref} tabIndex={-1} className="welcome" aria-label="Welcome to Pentad" onCancel={(e: SyntheticEvent) => { e.preventDefault(); close(); }}>
      <div className="wel-in">
        <button type="button" className="wel-skip" onClick={close}>Skip</button>
        <div className="wel-pic" key={at} aria-hidden="true">{picture}</div>
        <div className="wel-say" aria-live="polite"><h2>{title}</h2><p>{text}</p></div>
        <div className="wel-dots" role="img" aria-label={`${at + 1} of ${CARDS.length}`}>{CARDS.map((c, k) => <i key={c.title} className={k === at ? 'on' : ''} />)}</div>
        <button type="button" className="btn primary block" onClick={next}>{last ? 'Get started' : 'Next'}</button>
      </div>
    </dialog>
  );
}
