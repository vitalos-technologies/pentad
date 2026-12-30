import { useState, type ReactNode } from 'react';
import { ukDay } from '@pentad/core/format';
import { read, refresh, type Mode } from '../api.ts';
import { Action } from './action.tsx';
import { Changed } from './screen.tsx';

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
    if (got.state !== 'ready') { setProblem('Could not load. Try again.'); return; }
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
