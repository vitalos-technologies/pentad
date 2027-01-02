import { useEffect, useRef, useState, useSyncExternalStore, type MouseEvent, type RefObject, type SyntheticEvent } from 'react';
import type { Menu } from '@pentad/shared/schemas';
import { useApi } from '../api.ts';
import { free, onStroke } from '../swipe.ts';
import { entry, fromMenu, Link, openMenu, stepBack as shut, subscribe } from '../router.tsx';
import { onEnter } from './action.tsx';
import { Icon } from './icon.tsx';
import { usePinned } from '../shortcuts.ts';
import { LEAVING, SignOutRow } from './leave.tsx';
import { finds, PlaceState, search, SHORT, STOPPING, type Place } from './places.tsx';

/** The button in front of the wordmark, and the menu it opens over the screen (APP-016). */
export function MenuButton() {
  const open = useSyncExternalStore(subscribe, () => entry().menu === true);
  const button = useRef<HTMLButtonElement>(null), finger = useRef(false);
  // Closed again: whoever uses a keyboard is back where they were, and nothing scrolls.
  useEffect(() => (open ? () => button.current?.focus({ preventScroll: true }) : undefined), [open]);
  // A finger from the left half to the middle draws it in. Not one that reads a chart or moves a row (swipe.ts).
  useEffect(() => (open ? undefined : onStroke(document, 1, (x, from) => x < window.innerWidth / 2 && free(from) && !document.querySelector('dialog[open]'), () => { finger.current = true; openMenu(); })), [open]);
  return (
    <>
      <button ref={button} type="button" className="menubtn" aria-label="Menu" aria-haspopup="dialog" aria-expanded={open} onClick={() => { finger.current = false; openMenu(); }}><Icon name="menu" size={24} /></button>
      {open && <Drawer drawn={finger} />}
    </>
  );
}

/** `drawn`: by a finger. Then the whole menu has the focus and no button in it stands in a frame, as if it had been chosen. */
function Drawer({ drawn }: { drawn: RefObject<boolean> }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [typed, type] = useState('');
  // The links work without an answer; it brings only what stands at their right.
  const [loaded] = useApi<Menu>('/api/menu'), data = loaded.state === 'ready' ? loaded.data : null;
  useEffect(() => { ref.current?.showModal(); if (drawn.current) ref.current?.focus({ preventScroll: true }); }, [drawn]);
  // And the way back: a finger to the left.
  useEffect(() => onStroke(ref.current!, -1, (_, from) => from !== null && !from.closest('input'), shut), []);
  const row = (p: Place) => <Link key={p.id} className="mrow" to={p.to} by={fromMenu}><span className={p.colour}><Icon name={p.icon} size={22} /></span><b>{p.label}</b><PlaceState of={p} data={data} /></Link>;
  const pinned = usePinned(), found = typed.trim() ? search(typed) : null, leaves = !found || finds(typed, LEAVING);
  const outside = (e: MouseEvent): void => { if (e.target === e.currentTarget) shut(); };
  const cancel = (e: SyntheticEvent): void => { e.preventDefault(); shut(); };
  return (
    <dialog ref={ref} className="drawer" tabIndex={-1} aria-label="Menu" onClick={outside} onCancel={cancel}>
      <div className="drawer-in">
        <div className="drawer-top"><h2>Menu</h2><div><button type="button" className="menubtn" aria-label="Close menu" onClick={shut}><Icon name="x" size={24} /></button><Link className="menubtn" to="/settings" by={fromMenu} aria-label="Settings"><Icon name="settings-2" size={23} /></Link></div></div>
        <div className="field"><Icon name="search" size={20} /><input type="search" aria-label="Search the menu" placeholder="Search the menu" autoComplete="off" enterKeyHint="search" maxLength={40} value={typed} onChange={e => type(e.target.value)} onKeyDown={onEnter()} /></div>
        <nav aria-label="Menu">
          {found ? (found.length ? <div className="drawer-list">{found.map(row)}</div> : !leaves && <p className="plain" role="status">Nothing in the menu by that name.</p>)
            : <>
              {pinned.length > 0 && <section><h3>Shortcuts</h3><div className="drawer-list">{pinned.map(row)}</div></section>}
              {SHORT.map(([name, places]) => <section key={name}><h3>{name}</h3><div className="drawer-list">{places.map(row)}</div></section>)}
              <Link className="mrow drawer-page" to="/menu" by={fromMenu}><b>Open as a page</b><Icon name="chevron-right" weight={2.4} /></Link>
            </>}
        </nav>
        {found ? leaves && <SignOutRow /> : (
          <div className="drawer-foot">
            <Link className="mrow c-coral" to={STOPPING.to} by={fromMenu}><Icon name={STOPPING.icon} size={20} /><b>{STOPPING.label}</b></Link>
            <SignOutRow />
          </div>
        )}
      </div>
    </dialog>
  );
}
