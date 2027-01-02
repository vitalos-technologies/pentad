import { useState } from 'react';
import { Icon } from '../components/icon.tsx';
import { Heading } from '../components/parts.tsx';
import { GROUPS, type Place } from '../components/places.tsx';
import { OwnScreen } from '../components/screen.tsx';
import { Short } from '../components/short.tsx';
import { MOST, pin, PINNABLE, usePinned } from '../shortcuts.ts';

const Name = ({ p }: { p: Place }) => <><span className={p.colour}><Icon name={p.icon} size={22} /></span><b>{p.label}</b></>;

/** Screen 23 (APP-223). It works without a connection: what it changes is on this phone only, and at once. */
export const Shortcuts = () => {
  const pinned = usePinned();
  /** The one that waits for a place, when all are taken. */
  const [sixth, ask] = useState<Place | null>(null);
  const add = (p: Place): void => { if (pinned.length < MOST) pin([...pinned, p]); else { ask(p); window.scrollTo(0, 0); } };
  const up = (k: number): void => { const next = [...pinned]; next.splice(k - 1, 0, ...next.splice(k, 1)); pin(next); };
  const swap = (k: number): void => { pin(pinned.map((p, n) => (n === k ? sixth! : p))); ask(null); };
  return (
    <OwnScreen id="23-shortcuts" back={{ label: 'Menu', to: '/menu' }} title="Manage shortcuts">
      <Short line="On this phone only" more={<p>Pinned screens stand at the top of the menu.</p>} />
      {sixth && <p className="notice" role="status"><span>{`Which one does ${sixth.label} replace?`}</span><button type="button" className="btn outline" onClick={() => ask(null)}>Cancel</button></p>}
      <Heading right={<span className="muted">{`${pinned.length} of ${MOST}`}</span>}>Pinned</Heading>
      {pinned.length === 0 ? <p className="plain">Nothing pinned yet.</p> : (
        <ul className="card mlist pins">
          {pinned.map((p, k) => (
            <li key={p.id} className="mrow"><Name p={p} />
              {sixth ? <button type="button" className="swap-btn" aria-label={`Swap ${p.label} for ${sixth.label}`} onClick={() => swap(k)}>Swap</button> : (
                <span className="moves">
                  <button type="button" className="swap-btn" aria-label={`${p.label} up`} disabled={k === 0} onClick={() => up(k)}><Icon name="chevron-down" size={16} weight={2.4} /></button>
                  <button type="button" className="swap-btn" aria-label={`${p.label} down`} disabled={k === pinned.length - 1} onClick={() => up(k + 1)}><Icon name="chevron-down" size={16} weight={2.4} /></button>
                  <button type="button" className="swap-btn" aria-label={`Unpin ${p.label}`} onClick={() => pin(pinned.filter(x => x !== p))}><Icon name="x" size={16} weight={2.4} /></button>
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {!sixth && GROUPS.map(([name, places]) => {
        const free = places.filter(p => PINNABLE.includes(p) && !pinned.includes(p));
        return free.length > 0 && (
          <section key={name}><Heading>{name}</Heading>
            <ul className="card mlist pins">{free.map(p => <li key={p.id} className="mrow"><Name p={p} /><button type="button" className="swap-btn" aria-label={`Pin ${p.label}`} onClick={() => add(p)}>Pin</button></li>)}</ul>
          </section>
        );
      })}
    </OwnScreen>
  );
};
