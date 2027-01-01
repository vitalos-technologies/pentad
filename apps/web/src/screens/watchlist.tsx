import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import type { Watchlist as Data } from '@pentad/shared/schemas';
import { behindTheFive } from '@pentad/shared/watched';
import { useChange } from '../change.ts';
import { Action } from '../components/action.tsx';
import { Icon } from '../components/icon.tsx';
import { Chevron, Heading, LinkRow, Logo, Tile } from '../components/parts.tsx';
import { Screen, Skeleton } from '../components/screen.tsx';
import { More } from '../components/short.tsx';
import { Star } from '../components/star.tsx';
import { keepPins, unsavedPins, type Edits } from '../pins.ts';
import { go, Link } from '../router.tsx';
import { namePath } from '../routes.ts';

type Pin = Data['items'][number];
const names = (items: readonly Pin[]): string[] => items.map(i => i.symbol);

/** The changes on top of the newest saved list: a name taken off or added elsewhere since, on Discover or another device, is off or on here too. */
const shown = (edits: Edits | null, data: Data): Pin[] => {
  if (!edits) return data.items;
  const saved = new Set(names(data.items)), before = new Set(edits.base);
  const kept = edits.items.filter(i => saved.has(i.symbol) || !before.has(i.symbol));
  return [...kept, ...data.items.filter(i => !before.has(i.symbol) && !kept.some(k => k.symbol === i.symbol))].slice(0, data.slots);
};
/** Changes that change nothing are none. */
const edited = (items: Pin[], data: Data): Edits | null => (names(items).join() === names(data.items).join() ? null : { items, base: names(data.items) });

const COUNTS = ['none', 'one', 'two', 'three', 'four', 'five'];

/** What the address asks for: `?swap=NOVA&add=LUMA` puts LUMA in NOVA's place, `?add=LUMA` takes a free slot if there is one. */
function start(data: Data): { items: Pin[]; adding: Pin | null } {
  const items = shown(unsavedPins(), data);
  const { adding } = data;
  if (!adding || items.some(i => i.symbol === adding.symbol)) return { items, adding: null };
  const swap = new URLSearchParams(window.location.search).get('swap');
  if (swap && items.some(i => i.symbol === swap)) return { items: items.map(i => (i.symbol === swap ? adding : i)), adding: null };
  return items.length < data.slots ? { items: [...items, adding], adding: null } : { items, adding };
}

const Ready = ({ data, offline }: { data: Data; offline: boolean }) => {
  const [first] = useState(() => start(data));
  const [edits, setEdits] = useState(() => edited(first.items, data));
  useEffect(() => { keepPins(edits); }, [edits]);
  const items = shown(edits, data);
  const [adding, setAdding] = useState(first.adding);
  const [reorder, setReorder] = useState(false);
  const list = useRef<HTMLUListElement>(null);
  const dragged = useRef<string | null>(null);
  const { change, busy, problem } = useChange(useCallback(() => { keepPins(null); go('/'); }, []));
  const set = (next: Pin[]): void => setEdits(edited(next, data));
  const move = (from: number, to: number): void => {
    if (to < 0 || to >= items.length || from === to) return;
    const next = [...items];
    next.splice(to, 0, ...next.splice(from, 1));
    set(next);
  };
  const drag = (e: PointerEvent): void => {
    if (!dragged.current || !list.current) return;
    const { top, height } = list.current.getBoundingClientRect();
    const rows = Math.max(data.slots, items.length);
    move(items.findIndex(i => i.symbol === dragged.current), Math.min(items.length - 1, Math.max(0, Math.floor(((e.clientY - top) / height) * rows))));
  };
  const byKey = (e: KeyboardEvent, k: number): void => { if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); move(k, k + (e.key === 'ArrowUp' ? -1 : 1)); } };
  const swap = (k: number): void => { if (adding) { set(items.map((i, n) => (n === k ? adding : i))); setAdding(null); } else go(`/discover?swap=${encodeURIComponent(items[k]!.symbol)}`); };
  const changed = edited(items, data) !== null;
  const free = Math.max(0, data.slots - items.length), saved = new Set(names(data.items));
  // As it will be once it is saved: who leaves the five stands behind them.
  const { more, off } = behindTheFive({ five: names(data.items), more: names(data.more) }, names(items), data.most), every = new Map([...data.items, ...data.more, ...items].map(i => [i.symbol, i]));
  const full = adding !== null && !data.more.some(i => i.symbol === adding.symbol) && data.items.length + data.more.length >= data.most;
  return (
    <>
      <div className="card daily"><Tile icon="star" size={46} /><div className="daily-main"><div className="daily-top"><b>Daily research</b><More about="daily research"><p>{`Every evening at ${data.run_time} UK Pentad looks at all the stocks and coins it covers. The first five here get one thing more: they always go on to the AI manager, which decides what to propose.`}</p><p>A change counts from the next evening. Taking one off the list sells nothing.</p></More><b>{`${items.length} of ${data.slots}`}</b></div><div className="segs" aria-hidden="true">{Array.from({ length: data.slots }, (_, k) => <i key={k} className={k < items.length ? 'on' : ''} />)}</div></div></div>
      {adding && <p className="notice" role="status"><span>{`What does ${adding.symbol} replace?${full ? ` Your list is full at ${data.most}, so what you choose goes off it.` : ''}`}</span><button type="button" className="btn outline" onClick={() => setAdding(null)}>Cancel</button></p>}
      <Heading right={<button type="button" className="hit words muted dd" aria-pressed={reorder} onClick={() => setReorder(!reorder)}>{reorder ? 'Done' : 'Reorder'}<Icon name="arrow-up-down" size={18} weight={2.2} /></button>}>{data.slots > 5 ? 'Your watchlist' : `Your ${COUNTS[data.slots]!}`}</Heading>
      <ul className="card list" ref={list}>
        {items.map((it, k) => (
          <li key={it.symbol} className="row swap">
            <button type="button" className="grip" aria-label={`Move ${it.symbol}, ${k + 1} of ${items.length}`} onKeyDown={e => byKey(e, k)} onPointerDown={e => { dragged.current = it.symbol; e.currentTarget.setPointerCapture(e.pointerId); }} onPointerMove={drag} onPointerUp={() => { dragged.current = null; }} onPointerCancel={() => { dragged.current = null; }}><Icon name="grip-vertical" /></button>
            <Logo symbol={it.symbol} mark={it.logo} size={33} />
            <Link className="row-main" to={namePath(it)}><div className="tk">{it.symbol}</div><div className="sub">{it.sub}</div></Link>
            {reorder ? <span className="moves"><button type="button" className="swap-btn" aria-label={`${it.symbol} up`} disabled={k === 0} onClick={() => move(k, k - 1)}><Icon name="chevron-down" size={16} weight={2.4} /></button><button type="button" className="swap-btn" aria-label={`${it.symbol} down`} disabled={k === items.length - 1} onClick={() => move(k, k + 1)}><Icon name="chevron-down" size={16} weight={2.4} /></button>{saved.has(it.symbol) && <Star symbol={it.symbol} on offline={offline} size={20} />}</span>
              : <button type="button" className="swap-btn" aria-label={adding ? `Swap ${it.symbol} for ${adding.symbol}` : `Swap ${it.symbol}`} onClick={() => swap(k)}><Icon name="arrow-left-right" size={16} weight={2.2} />Swap</button>}
          </li>
        ))}
        {Array.from({ length: free }, (_, k) => <li key={k}><Link className="row swap free" to="/discover?pick" aria-label="Add a stock or coin">{k === 0 ? 'Add a stock or coin' : 'Add'}</Link></li>)}
      </ul>
      {more.length > 0 && <>
        <Heading>More you follow</Heading>
        <ul className="card list">
          {more.map(s => every.get(s)!).map(it => <li key={it.symbol} className="row follow"><Logo symbol={it.symbol} mark={it.logo} size={33} /><Link className="row-main" to={namePath(it)}><div className="tk">{it.symbol}</div><div className="sub">{it.sub}</div></Link><Star symbol={it.symbol} on offline={offline} size={22} /></li>)}
        </ul>
      </>}
      <Link className="card linkrow" to="/discover?pick"><Tile icon="circle-plus" size={36} /><b>Add stocks and coins</b><Chevron /></Link>
      <LinkRow to="/lists" icon="bookmark" label="Saved watchlists" />
      {changed && <><p className="note"><Icon name="info" /><span>Swaps apply at the next run. Your open positions stay in your portfolio.</span></p><p className="foot" role="status">Not saved yet.</p></>}
      {off.length > 0 && <p className="notice" role="status"><span>{`Your list is full at ${data.most}: ${off.join(', ')} ${off.length === 1 ? 'goes' : 'go'} off it when you save.`}</span></p>}
      <Action look="primary" busy={busy} offline={offline} problem={problem} onClick={() => void change('/api/watchlist', { method: 'PUT', body: { symbols: names(items) } })}>Save watchlist</Action>
    </>
  );
};

export const Watchlist = () => {
  const add = new URLSearchParams(window.location.search).get('add');
  return (
    <Screen<Data> id="06-watchlist" about={d => d.items.map(i => i.symbol)} path={`/api/watchlist${add ? `?add=${encodeURIComponent(add)}` : ''}`} back={{ label: 'Today', to: '/' }} title={{ text: 'Watchlist' }} loading={<Skeleton blocks={[[66, 13], [25, 15], [245, 9], [46, 12], [36, 12], [44, 14], [44, 12]]} />}>
      {(data, offline) => <Ready data={data} offline={offline} />}
    </Screen>
  );
};
