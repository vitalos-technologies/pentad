import { useCallback, useEffect, useState } from 'react';
import type { WaitingList } from '@pentad/shared/schemas';
import { ukDay } from '@pentad/core/format';
import { refresh, useApi } from '../api.ts';
import { useChange } from '../change.ts';
import { Action, Confirm, Reason } from './action.tsx';
import { Icon } from './icon.tsx';
import { Logo } from './parts.tsx';
import { Changed } from './screen.tsx';
import { Short } from './short.tsx';

type Waiting = NonNullable<WaitingList['waiting']>;
const plural = (n: number, one: string, more = `${one}s`): string => `${n} ${n === 1 ? one : more}`;
const symbols = (names: readonly { symbol: string }[]): string => names.map(n => n.symbol).join(', ');
const total = ({ counts: { us, global, crypto } }: Waiting): number => us + global + crypto;
const changes = (w: Waiting): string => (w.first ? '' : `${plural(w.comes_in.length, 'stock comes', 'stocks come')} in, ${plural(w.goes_out.length, 'goes', 'go')} out.`);
/** What the Owner most needs to know before saying yes. */
const heldLine = (w: Waiting): string | null => {
  const held = w.goes_out.filter(n => n.held), one = held.length === 1;
  return held.length === 0 ? null : `You hold ${symbols(held)}, which ${one ? 'goes' : 'go'} out. ${one ? 'It stays' : 'They stay'} in your portfolio with ${one ? 'its stop-loss' : 'their stop-losses'} and can still be sold. Pentad buys no more of ${one ? 'it' : 'them'}.`;
};

/** How things stand beside the list that waits. An answer saved before the Worker told this has none of it, and then the card says nothing of it. */
type Answer = Omit<WaitingList, 'in_force' | 'building' | 'progress' | 'builds_left' | 'failed'> & Partial<Pick<WaitingList, 'in_force' | 'building' | 'progress' | 'builds_left' | 'failed'>>;
const BUILDING = 'It shows here when it is ready. That takes a few minutes: you can leave this screen.';
/** While a list is built the card asks again by itself this often, in milliseconds. */
const LOOK = 5000;
const NONE_LEFT = 'All three builds of today are used.';
/** Without a tap: that he holds a name which goes. What that means is with the names. */
const heldShort = (w: Waiting): string | null => { const held = w.goes_out.filter(n => n.held); return held.length === 0 ? null : `You hold ${symbols(held)}, which ${held.length === 1 ? 'goes' : 'go'} out.`; };

/** One group of names, closed until it is tapped: how many, and then one line for each. */
const Group = ({ title, names }: { title: string; names: readonly { symbol: string; name: string }[] }) => {
  const [open, turn] = useState(false);
  return (
    <div className="names">
      <button type="button" className="names-top" aria-expanded={open} onClick={() => turn(!open)}><b>{title}</b><span>{names.length}</span><Icon name="chevron-down" size={18} /></button>
      {open && <ul>{names.map(n => <li key={n.symbol}><Logo symbol={n.symbol} mark={null} size={26} /><b className="tk">{n.symbol}</b>{n.name !== n.symbol && <span className="ident-name">{n.name}</span>}</li>)}</ul>}
    </div>
  );
};
/** How far a build is: the companies read so far. */
const Progress = ({ at }: { at: NonNullable<WaitingList['progress']> }) => (
  <div className="built">
    <div className="bar" role="progressbar" aria-label="Companies read" aria-valuemin={0} aria-valuemax={at.of} aria-valuenow={at.read}><i style={{ width: `${at.read / at.of * 100}%` }} /></div>
    <p className="sub"><i className="ring" />{`${at.read} of ${at.of} companies read`}</p>
  </div>
);

/**
 * The list in force when a build was asked for here: one that changes few names comes into force by itself (ENG-006), and that is said
 * once. A build outlasts a visit to the screen, so this is kept until its outcome has been shown.
 */
type Asked = { version: string | null; at: string } | null;
let kept: Asked = null;

/** What "Use this list" is about. While one is built there is no such button, and the next answer is drawn as it comes. */
const list = ({ waiting: w, building }: Answer): unknown => (w && !building ? [w.name, w.can_use] : null);
/** On Agents while a list of names waits for the Owner's word (ENG-006). Nothing here places an order. */
export function NewListCard() {
  const [turn, next] = useState(0);
  const [read, , changed] = useApi<Answer>('/api/universe/waiting', { about: list, along: String(turn) });
  /** The list the question is about. A newer one that arrives meanwhile is not what they say yes to. */
  const [asking, ask] = useState<Waiting | null>(null);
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
  const runs = now?.building === true;
  useEffect(() => {
    if (!runs) return undefined;
    const every = setInterval(() => { if (document.visibilityState === 'visible') next(n => n + 1); }, LOOK);
    return () => clearInterval(every);
  }, [runs]);
  if (read.state === 'error') return <p className="plain">The list of stocks could not be read.</p>;
  if (read.state !== 'ready' || !now) return null;
  const { waiting: w, in_force: force, building = false, progress = null, builds_left: left = 0, failed = null } = now, offline = read.saved !== null, busy = use.busy || build.busy;
  const bar = progress && <Progress at={progress} />;
  if (!w) {
    // Nothing in force: `undefined` is an answer that does not say, and then no first list is offered.
    if (force === null) return (
      <section className="card newlist" aria-label="No list of stocks yet">
        <Short as="h2" line={building ? 'The first list is being built' : 'There is no list of stocks yet'} more={<p>{building ? BUILDING : 'Pentad only looks at the stocks and coins on its list. Until there is one, it can\u2019t start its evening work.'}</p>} />
        {!building && failed && <p className="sub c-amber">{failed}</p>}
        {building ? bar : left > 0 ? <Action look="primary" busy={build.busy} off={use.busy} offline={offline} problem={build.problem} onClick={() => void build.change('/api/universe/build')}>{failed ? 'Build it again' : 'Build the first list'}</Action> : <p className="foot">{NONE_LEFT}</p>}
      </section>
    );
    if (building && asked) return <section className="card newlist"><Short role="status" line="A new list is being built" more={<p>{BUILDING}</p>} />{bar}</section>;
    if (failed && over) return <section className="card newlist"><Short role="status" look="c-amber" line={failed} more={<p>Nothing has changed: Pentad goes on with the list it has.</p>} /></section>;
    return used || (force && asked && over && asked.version !== force.version) ? <section className="card newlist"><Short role="status" line="The new list is in force" more={force && <p>{`New on it: ${force.comes_in}. No longer on it: ${force.goes_out}.`}</p>} /></section> : null;
  }
  const held = heldLine(w), { us, global, crypto } = w.counts, of = (group: string): Waiting['comes_in'] => w.comes_in.filter(n => n.group === group);
  const about = (
    <>
      <p>{`${us} from the US, ${global} from other countries, ${plural(crypto, 'coin')}. Built on ${ukDay(`${w.built_on}T12:00:00Z`, now.as_of)}.`}</p>
      {!w.first && <p>{changes(w)}</p>}
      {held && <p className="c-amber">{held.replace(`${heldShort(w)!} `, '')}</p>}
      <p>{w.first ? 'Until you use it, Pentad has nothing to research.' : 'Until you use it, Pentad goes on with the old list.'}</p>
    </>
  );
  return (
    <section className="card newlist" aria-label="A list of stocks is ready">
      <Short as="h2" line={`A list of ${plural(total(w), 'stock')} is ready`} more={about} />
      {changed && <Changed load={changed} />}
      {heldShort(w) && <p className="sub c-amber">{heldShort(w)}</p>}
      {building ? <Short role="status" line="A new list is being built" more={<p>{BUILDING}</p>} /> : <>{failed && <p className="sub c-amber">{failed}</p>}{!w.can_use && <Short line="It is too old to use" more={<p>It has waited more than three days, so what it says may no longer be right.</p>} />}</>}
      {(w.first ? [['US', of('us')], ['Other countries', of('global')], ['Coins', of('crypto')]] as const : [['Comes in', w.comes_in], ['Goes out', w.goes_out]] as const).map(([title, names]) => names.length > 0 && <Group key={title} title={title} names={names} />)}
      {w.left_out.length > 0 && <Group title="Left out" names={w.left_out.flatMap(l => l.symbols.map(symbol => ({ symbol, name: l.reason })))} />}
      {building ? bar : (
        <>
          <div className="btn-row">
            {w.can_use && <button type="button" className="btn primary" disabled={busy || offline} aria-busy={use.busy || undefined} onClick={() => { setDoubt(false); ask(w); }}>Use this list</button>}
            {left > 0 && <button type="button" className="btn outline" disabled={busy || offline} aria-busy={build.busy || undefined} onClick={() => void build.change('/api/universe/build')}>Build it again</button>}
          </div>
          <Reason offline={offline} problem={use.problem ?? build.problem ?? (doubt ? 'Pentad could not confirm that. Look at it again.' : null)} />
          {left === 0 && <p className="foot">{NONE_LEFT}</p>}
        </>
      )}
      {asking && (
        <Confirm
          ask={{ title: 'Use this list?', body: [`${plural(total(asking), 'stock')}.`, changes(asking), heldLine(asking)].filter(Boolean).join(' '), yes: 'Use this list', no: 'Not now' }}
          onNo={close} onYes={() => { close(); void use.change('/api/universe/let-in', { body: { name: asking.name } }); }}
        />
      )}
    </section>
  );
}
