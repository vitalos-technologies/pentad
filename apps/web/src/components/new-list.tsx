import { useCallback, useEffect, useState } from 'react';
import type { WaitingList } from '@pentad/shared/schemas';
import { ukDay } from '@pentad/core/format';
import { refresh, useApi } from '../api.ts';
import { useChange } from '../change.ts';
import { Action, Confirm, Reason } from './action.tsx';
import { Icon } from './icon.tsx';
import { Changed } from './screen.tsx';

type Waiting = NonNullable<WaitingList['waiting']>;
const plural = (n: number, one: string, more = `${one}s`): string => `${n} ${n === 1 ? one : more}`;
const symbols = (names: readonly { symbol: string }[]): string => names.map(n => n.symbol).join(', ');
const total = ({ counts: { us, global, crypto } }: Waiting): number => us + global + crypto;
const changes = (w: Waiting): string => (w.first ? '' : `${plural(w.comes_in.length, 'name comes', 'names come')} in, ${plural(w.goes_out.length, 'name goes', 'names go')} out.`);
/** What the Owner most needs to know before saying yes. */
const heldLine = (w: Waiting): string | null => {
  const held = w.goes_out.filter(n => n.held), one = held.length === 1;
  return held.length === 0 ? null : `You hold ${symbols(held)}, which ${one ? 'goes' : 'go'} out. ${one ? 'It stays' : 'They stay'} in your portfolio with ${one ? 'its stop-loss' : 'their stop-losses'} and can still be sold. Pentad buys no more of ${one ? 'it' : 'them'}.`;
};

/** How things stand beside the list that waits. An answer saved before the Worker told this has none of it, and then the card says nothing of it. */
type Answer = Omit<WaitingList, 'in_force' | 'building' | 'builds_left' | 'failed'> & Partial<Pick<WaitingList, 'in_force' | 'building' | 'builds_left' | 'failed'>>;
const BUILDING = 'It shows here when it is ready. That can take a while: you can leave this screen.';
const NONE_LEFT = 'All three builds of today are used.';

/**
 * The list in force when a build was asked for here: one that changes few names comes into force by itself (ENG-006), and that is said
 * once. A build outlasts a visit to the screen, so this is kept until its outcome has been shown.
 */
type Asked = { version: string | null; at: string } | null;
let kept: Asked = null;

/** What "Use this list" is about. */
const list = ({ waiting: w }: Answer): unknown => (w ? [w.name, w.can_use] : null);
/** On Agents while a list of names waits for the Owner's word (ENG-006). Nothing here places an order. */
export function NewListCard() {
  const [read, , changed] = useApi<Answer>('/api/universe/waiting', { about: list });
  /** The list the question is about. A newer one that arrives meanwhile is not what they say yes to. */
  const [asking, ask] = useState<Waiting | null>(null);
  const [more, showMore] = useState(false);
  const [used, setUsed] = useState(false);
  const [asked, setAsked] = useState<Asked>(kept);
  const [doubt, setDoubt] = useState(false);
  /** What a tap was answered. It has everything that a read has, and is drawn until a read that is newer: on a slow phone the old card would stand there with its buttons. */
  const [told, setTold] = useState<Answer | null>(null);
  const close = useCallback(() => ask(null), []);
  const use = useChange(useCallback((a: WaitingList) => { setTold(a); if (a.waiting === null) setUsed(true); else setDoubt(true); refresh(); }, []));
  const build = useChange(useCallback((a: Answer) => { setTold(a); setUsed(false); kept = { version: a.in_force?.version ?? null, at: a.as_of }; setAsked(kept); refresh(); }, []));
  // Any refusal means that this card no longer shows how things stand.
  const refused = use.code ?? build.code;
  useEffect(() => { if (refused) refresh(); }, [refused]);
  // An answer newer than the tap, with no build running, is the outcome. It is on the screen now, and the next visit says no more of it.
  const now = read.state !== 'ready' ? null : told && told.as_of > read.data.as_of ? told : read.data, over = now !== null && asked !== null && !now.building && now.as_of > asked.at;
  useEffect(() => { if (over) kept = null; }, [over]);
  if (read.state === 'error') return <p className="plain">Whether a new list of names waits for you could not be read.</p>;
  if (read.state !== 'ready' || !now) return null;
  const { waiting: w, in_force: force, building = false, builds_left: left = 0, failed = null } = now, offline = read.saved !== null, busy = use.busy || build.busy;
  const again = <button type="button" className="btn outline block" onClick={refresh}>Look again</button>;
  if (!w) {
    // Nothing in force: `undefined` is an answer that does not say, and then no first list is offered.
    if (force === null) return (
      <section className="card newlist" aria-label="No list of names yet">
        <h2>There is no list of names yet</h2>
        <p className="sub">{building ? `The first list is being built. ${BUILDING}` : 'Pentad researches the names on its list. Until there is one, no evening run starts.'}</p>
        {!building && failed && <p className="sub c-amber">{failed}</p>}
        {building ? again : left > 0 ? <Action look="primary" busy={busy} offline={offline} problem={build.problem} onClick={() => void build.change('/api/universe/build')}>{failed ? 'Build it again' : 'Build the first list'}</Action> : <p className="foot">{NONE_LEFT}</p>}
      </section>
    );
    if (building && asked) return <section className="card newlist" role="status"><p className="sub">{`A new list is being built. ${BUILDING}`}</p>{again}</section>;
    if (failed && over) return <section className="card newlist" role="status"><p className="sub c-amber">{failed}</p><p className="sub">The list in force stays.</p></section>;
    return used || (force && asked && over && asked.version !== force.version) ? <section className="card newlist" role="status"><p className="sub">{`The new list is in force.${force ? ` ${force.comes_in} in, ${force.goes_out} out.` : ''}`}</p></section> : null;
  }
  const held = heldLine(w), { us, global, crypto } = w.counts;
  return (
    <section className="card newlist" aria-label="A list of names is ready">
      <h2>A list of names is ready</h2>
      {changed && <Changed load={changed} />}
      <p className="sub">{`${plural(total(w), 'name')}: ${us} from the US, ${global} from other countries, ${plural(crypto, 'coin')}. Built on ${ukDay(`${w.built_on}T12:00:00Z`, now.as_of)}.`}</p>
      {!w.first && <p className="strong">{changes(w)}</p>}
      {held && <p className="sub c-amber">{held}</p>}
      {!w.first && w.goes_out.length > 0 && <p className="sub">{`Out: ${symbols(w.goes_out)}`}</p>}
      {!w.first && w.comes_in.length > 0 && <p className="sub">{`In: ${symbols(w.comes_in)}`}</p>}
      {(w.first ? w.comes_in.length : w.left_out.length) > 0 && <button type="button" className="hit c-lime" aria-expanded={more} onClick={() => showMore(!more)}>{w.first ? 'All names, and who was left out' : 'Who was left out, and why'}<Icon name="chevron-down" size={16} /></button>}
      {more && <div className="opened">{w.first && <p className="sub">{symbols(w.comes_in)}</p>}{w.left_out.map(l => <p key={l.reason} className="sub"><b>{`${l.reason.charAt(0).toUpperCase()}${l.reason.slice(1)}:`}</b>{` ${l.symbols.join(', ')}`}</p>)}</div>}
      <p className="sub">{building ? `A new list is being built. ${BUILDING}` : !w.can_use ? 'This list has waited more than three days, so it is too old to use. Build it again.' : w.first ? 'Until you use it, Pentad has no names to research.' : 'Until you use it, the old list stays in force.'}</p>
      {!building && failed && <p className="sub c-amber">{failed}</p>}
      {building ? again : (
        <>
          {w.can_use && <Action look="primary" busy={busy} offline={offline} problem={use.problem ?? (doubt ? 'Pentad could not confirm that. Look at it again.' : null)} onClick={() => { setDoubt(false); ask(w); }}>Use this list</Action>}
          {left > 0 ? <><button type="button" className="btn outline block" disabled={busy || offline} onClick={() => void build.change('/api/universe/build')}>Build it again</button><Reason offline={offline && !w.can_use} problem={build.problem} /></> : <p className="foot">{NONE_LEFT}</p>}
        </>
      )}
      {asking && (
        <Confirm
          ask={{ title: 'Use this list?', body: [`${plural(total(asking), 'name')}.`, changes(asking), heldLine(asking)].filter(Boolean).join(' '), yes: 'Use this list', no: 'Not now' }}
          onNo={close} onYes={() => { close(); void use.change('/api/universe/let-in', { body: { name: asking.name } }); }}
        />
      )}
    </section>
  );
}
