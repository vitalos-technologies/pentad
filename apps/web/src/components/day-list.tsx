import { useRef, useState, type ReactNode } from 'react';
import type { Names } from '@pentad/shared/schemas';
import { ukDay } from '@pentad/core/format';
import { read, refresh, type Mode } from '../api.ts';
import { fits, nearest } from '../fits.ts';
import { Link, useTyped } from '../router.tsx';
import { routeFor } from '../routes.ts';
import { Action, onEnter } from './action.tsx';
import { Icon } from './icon.tsx';
import { Chevron } from './parts.tsx';
import { Changed } from './screen.tsx';

/** So many names stand there to pick from. More letters find the others. */
const PICKS = 6;
/**
 * The search of such a list, by name. What is typed stays on the phone: it finds names there, and only the ticker that is picked goes to the
 * Worker, which then looks through every page. An address with typed words in it would stand in Cloudflare's log.
 */
export function ListSearch({ label, value, onChange, focus = false, remember = false }: { label: string; value: string; onChange: (symbol: string) => void; /** It was asked for with a tap, so the keyboard comes with it. */ focus?: boolean; /** What was typed is there again after the phone's back. Without it the field begins with `value`. */ remember?: boolean }) {
  const [before, keep] = useTyped(value), [typed, set] = useState(remember ? before : value), [names, setNames] = useState<Names['names'] | null>(null), [failed, fail] = useState(false);
  const asking = useRef(false), q = typed.trim();
  const type = (text: string): void => { set(text); if (remember) keep(text); };
  // Only when the field is touched: most visits search for nothing.
  const need = async (): Promise<void> => {
    if (names || asking.current) return;
    asking.current = true;
    const got = await read<Names>('/api/names', 'act');
    asking.current = false;
    if (got.state === 'signed-out') { refresh(); return; } // the screen then says so
    if (got.state === 'ready') setNames(got.data.names);
    fail(got.state !== 'ready');
  };
  const found = q === '' || q === value || !names ? [] : names.filter(n => fits(q, `${n.symbol} ${n.sub}`)).sort(nearest(q));
  const pick = (symbol: string): void => { type(symbol); onChange(symbol); };
  return (
    <>
      <div className="field slim"><Icon name="search" size={22} /><input type="search" autoFocus={focus} value={typed} onFocus={() => void need()} onChange={e => { type(e.target.value); void need(); if (e.target.value.trim() === '' && value !== '') onChange(''); }} onKeyDown={onEnter(() => { if (found[0]) pick(found[0].symbol); })} enterKeyHint="search" placeholder={label} aria-label={label} autoComplete="off" maxLength={40} /></div>
      {found.length > 0 && <div className="chips" role="group" aria-label="Stocks and coins">{found.slice(0, PICKS).map(n => <button key={n.symbol} type="button" className="chip" aria-label={`${n.symbol}, ${n.sub}`} onClick={() => pick(n.symbol)}>{n.symbol}</button>)}</div>}
      {names && q !== '' && q !== value && found.length === 0 && <p className="plain" role="status">No stock or coin begins with that.</p>}
      {failed && q !== '' && q !== value && <p className="plain" role="status">The list could not be loaded. Type again to try.</p>}
    </>
  );
}

/** What stands under a name, in one line where there is room. Where there is none no dot and no "UK" stands alone: each stays with what it belongs to. */
export const inLine = (parts: readonly (string | false | null | undefined)[]): string => parts.filter(Boolean).join('\u00a0· ').replaceAll(' UK', '\u00a0UK').replace(/(\d) (fills?)\b/, '$1\u00a0$2');

/** One row: a logo or a tile, one line of text, what stands under it, a figure at the right, and where it leads. An address that is none of the app's screens is no link; the room of its arrow stays, so that the figures of a list stand in one column. */
export function ListRow({ mark, text, sub, right, to }: { mark: ReactNode; text: string; sub: string; right?: ReactNode; to?: string | null }) {
  const inside = to?.startsWith('/') && routeFor(to.split(/[?#]/)[0]!) !== undefined;
  const row = <>{mark}<div className="row-main"><div className="act-text">{text}</div><div className="sub">{sub}</div></div>{right !== undefined && <div className="row-num"><div className="num">{right}</div></div>}{inside ? <Chevron /> : right !== undefined && <span className="ic noway" />}</>;
  return inside ? <Link className="row ord act" to={to!}>{row}</Link> : <div className="row ord act">{row}</div>;
}

/** One page of a list, newest first. `next` is where the one after it begins, or null when there is none. */
export interface Page<R> { mode: Mode; as_of: string; items: R[]; next: string | null }

/** How far from the top still counts as the top. */
const TOP = 8;

/**
 * Rows by day, a page at a time (APP-253). `first` is the screen's own answer, `older` the address of the page that begins at a cursor. What
 * came since stands aside while somebody reads further down: a row never moves under the eye. Another filter is another list: give it a `key`.
 */
export function DayList<R extends { id: string; at: string }>({ first, older, offline, empty, row }: { first: Page<R>; older: (cursor: string) => string; offline: boolean; empty: string; row: (item: R) => ReactNode }) {
  const [shown, show] = useState({ from: first, items: first.items, next: first.next });
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const waits = first !== shown.from && JSON.stringify(first.items) !== JSON.stringify(shown.from.items);
  const load = (): void => show({ from: first, items: first.items, next: first.next });
  if (waits && window.scrollY <= TOP) load(); // nobody is further down
  const more = async (cursor: string): Promise<void> => {
    setBusy(true);
    setProblem(null);
    const got = await read<Page<R>>(older(cursor), 'act');
    setBusy(false);
    if (got.state === 'signed-out') { refresh(); return; } // the screen then says so
    // Without a connection there may be a copy from earlier. Its rows may have changed since, and nothing here would say so.
    if (got.state !== 'ready' || got.saved !== null) { setProblem('Older rows could not load. Tap again.'); return; }
    // The list may have begun anew while this was on its way.
    show(now => (now.next !== cursor ? now : { ...now, items: [...now.items, ...got.data.items.filter(i => !now.items.some(x => x.id === i.id))], next: got.data.next }));
  };

  const days = new Map<string, R[]>();
  for (const i of shown.items) { const day = ukDay(i.at, first.as_of), rows = days.get(day); if (rows) rows.push(i); else days.set(day, [i]); }
  const { next } = shown;
  return (
    <>
      {waits && <Changed fixed load={() => { load(); window.scrollTo(0, 0); }} />}
      {days.size === 0 && <p className="plain">{empty}</p>}
      {[...days].map(([day, rows]) => <section key={day} className="card ordgroup wide"><h2 className="ord-date">{day}</h2>{rows.map(i => <div key={i.id} className="dayrow">{row(i)}</div>)}</section>)}
      {next !== null && <div className="older"><Action look="outline" busy={busy} offline={offline} problem={problem} onClick={() => void more(next)}>Show older</Action></div>}
    </>
  );
}
