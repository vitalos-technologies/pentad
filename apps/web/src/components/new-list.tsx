import { useCallback, useEffect, useState } from 'react';
import type { WaitingList } from '@pentad/shared/schemas';
import { ukDay } from '@pentad/core/format';
import { refresh, useApi } from '../api.ts';
import { useChange } from '../change.ts';
import { Action, Confirm, Reason } from './action.tsx';
import { Icon } from './icon.tsx';

type Waiting = NonNullable<WaitingList['waiting']>;
const plural = (n: number, one: string, more = `${one}s`): string => `${n} ${n === 1 ? one : more}`;
const symbols = (names: readonly { symbol: string }[]): string => names.map(n => n.symbol).join(', ');
const total = ({ counts: { us, global, crypto } }: Waiting): number => us + global + crypto;
const changes = (w: Waiting): string => (w.first ? '' : `${plural(w.comes_in.length, 'name comes', 'names come')} in, ${plural(w.goes_out.length, 'name goes', 'names go')} out.`);
/** What the Owner most needs to know before he says yes. */
const heldLine = (w: Waiting): string | null => {
  const held = w.goes_out.filter(n => n.held), one = held.length === 1;
  return held.length === 0 ? null : `You hold ${symbols(held)}, which ${one ? 'goes' : 'go'} out. ${one ? 'It stays' : 'They stay'} in your portfolio with ${one ? 'its stop-loss' : 'their stop-losses'} and can still be sold. Pentad buys no more of ${one ? 'it' : 'them'}.`;
};

/** On Agents while a list of names waits for the Owner's word (ENG-006). Nothing here places an order. */
export function NewListCard() {
  const [read] = useApi<WaitingList>('/api/universe/waiting');
  /** The list the question is about. A newer one that arrives meanwhile is not what he says yes to. */
  const [asking, ask] = useState<Waiting | null>(null);
  const [more, showMore] = useState(false);
  const [used, setUsed] = useState(false);
  const [doubt, setDoubt] = useState(false);
  const close = useCallback(() => ask(null), []);
  const use = useChange(useCallback((a: WaitingList) => { if (a.waiting === null) setUsed(true); else setDoubt(true); refresh(); }, []));
  const build = useChange(useCallback(() => refresh(), []));
  // Any refusal means that this card no longer shows how things stand.
  const refused = use.code ?? build.code;
  useEffect(() => { if (refused) refresh(); }, [refused]);
  if (read.state === 'error') return <p className="plain">Whether a new list of names waits for you could not be read.</p>;
  if (read.state !== 'ready') return null;
  const w = read.data.waiting, offline = read.saved !== null;
  if (!w) return used ? <section className="card newlist" role="status"><p className="sub">The new list is in force.</p></section> : null;
  const held = heldLine(w), busy = use.busy || build.busy, { us, global, crypto } = w.counts;
  return (
    <section className="card newlist" aria-label="A list of names is ready">
      <h2>A list of names is ready</h2>
      <p className="sub">{`${plural(total(w), 'name')}: ${us} from the US, ${global} from other countries, ${plural(crypto, 'coin')}. Built on ${ukDay(`${w.built_on}T12:00:00Z`, read.data.as_of)}.`}</p>
      {!w.first && <p className="strong">{changes(w)}</p>}
      {held && <p className="sub c-amber">{held}</p>}
      {!w.first && w.goes_out.length > 0 && <p className="sub">{`Out: ${symbols(w.goes_out)}`}</p>}
      {!w.first && w.comes_in.length > 0 && <p className="sub">{`In: ${symbols(w.comes_in)}`}</p>}
      {(w.first ? w.comes_in.length : w.left_out.length) > 0 && <button type="button" className="hit c-lime" aria-expanded={more} onClick={() => showMore(!more)}>{w.first ? 'All names, and who was left out' : 'Who was left out, and why'}<Icon name="chevron-down" size={16} /></button>}
      {more && <div className="opened">{w.first && <p className="sub">{symbols(w.comes_in)}</p>}{w.left_out.map(l => <p key={l.reason} className="sub"><b>{`${l.reason.charAt(0).toUpperCase()}${l.reason.slice(1)}:`}</b>{` ${l.symbols.join(', ')}`}</p>)}</div>}
      <p className="sub">{w.building ? 'A new list is being built. It shows here when it is ready.' : !w.can_use ? 'This list has waited more than three days, so it is too old to use. Build it again.' : w.first ? 'Until you use it, Pentad has no names to research.' : 'Until you use it, the old list stays in force.'}</p>
      {w.building ? <button type="button" className="btn outline block" onClick={refresh}>Look again</button> : (
        <>
          {w.can_use && <Action look="primary" busy={busy} offline={offline} problem={use.problem ?? (doubt ? 'Pentad could not confirm that. Look at it again.' : null)} onClick={() => { setDoubt(false); ask(w); }}>Use this list</Action>}
          {w.builds_left > 0 ? <><button type="button" className="btn outline block" disabled={busy || offline} onClick={() => void build.change('/api/universe/build')}>Build it again</button><Reason offline={offline && !w.can_use} problem={build.problem} /></> : <p className="foot">All three builds of today are used.</p>}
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
