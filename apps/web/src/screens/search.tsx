import { useState, type ReactElement } from 'react';
import type { SearchIndex as Data } from '@pentad/shared/schemas';
import { ukDay, ukWhen } from '@pentad/core/format';
import { SEARCHES } from '../api.ts';
import { onEnter } from '../components/action.tsx';
import { ListRow } from '../components/day-list.tsx';
import { Icon } from '../components/icon.tsx';
import { CallPill, Heading, Logo, Tile } from '../components/parts.tsx';
import { search as places } from '../components/places.tsx';
import { Screen, Skeleton } from '../components/screen.tsx';
import { isText, useKept } from '../router.tsx';
import { namePath, orderPath, runPath } from '../routes.ts';
import { orderState, SIDES, what } from '../words.ts';

/** So many of each group stand there. More words find the others. */
const MOST = 8;
const RECENT = 5;
const recent = (): string[] => { try { const all: unknown = JSON.parse(localStorage.getItem(SEARCHES) ?? '[]'); return Array.isArray(all) ? all.filter(isText).slice(0, RECENT) as string[] : []; } catch { return []; } };
const remember = (q: string): void => { try { localStorage.setItem(SEARCHES, JSON.stringify([q, ...recent().filter(x => x.toLowerCase() !== q.toLowerCase())].slice(0, RECENT))); } catch { /* a phone that refuses storage has none */ } };

/** Every word that was typed begins a word of the text. */
const fits = (typed: string, text: string): boolean => {
  const words = (s: string): string[] => s.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean), of = words(text), asked = words(typed);
  return asked.length > 0 && asked.every(a => of.some(w => w.startsWith(a)));
};

const Found = ({ data, q }: { data: Data; q: string }) => {
  const name = new Map(data.names.map(n => [n.symbol, n])), called = (symbol: string): string => `${symbol} ${name.get(symbol)?.name ?? ''}`;
  const logo = (symbol: string) => <Logo symbol={symbol} mark={name.get(symbol)?.logo ?? null} size={33} />;
  // The ticker itself comes first, and then the names whose ticker begins so.
  const near = (symbol: string): number => { const s = symbol.toLowerCase(), t = q.toLowerCase(); return s === t ? 0 : s.startsWith(t) ? 1 : 2; };
  const groups: [string, ReactElement[]][] = [
    ['Names', data.names.filter(n => fits(q, `${n.symbol} ${n.sub}`)).sort((a, b) => near(a.symbol) - near(b.symbol) || a.symbol.localeCompare(b.symbol)).map(n => <ListRow key={n.symbol} mark={logo(n.symbol)} text={n.symbol} sub={`${n.sub}${n.held ? ' · held' : n.covered ? '' : ' · not covered now'}`} to={namePath(n)} />)],
    ['Orders', data.orders.filter(o => fits(q, `${SIDES[o.side]} ${called(o.symbol)} ${orderState(o)[0]} order`)).map(o => <ListRow key={o.id} mark={logo(o.symbol)} text={what(o)} sub={`${orderState(o)[0]} · ${ukDay(o.created_at, data.as_of)}${o.outside ? ' · Outside Pentad' : ''}`} to={o.outside ? namePath({ symbol: o.symbol, held: name.get(o.symbol)?.held === true }) : orderPath(o.id)} />)],
    ['Newest decisions', data.decisions.filter(d => fits(q, `${d.call} ${called(d.symbol)} decision`)).map(d => <ListRow key={d.symbol} mark={logo(d.symbol)} text={d.symbol} sub={`${ukWhen(d.at, data.as_of)} UK`} right={<CallPill call={d.call} />} to={runPath(d.run_id)} />)],
    ['Screens', places(q).filter(p => p.id !== 'search').map(p => <ListRow key={p.id} mark={<Tile icon={p.icon} size={33} />} text={p.label} sub="Screen" to={p.to} />)],
  ];
  const some = groups.filter(([, rows]) => rows.length > 0);
  if (!some.length) return <p className="plain" role="status">{`Nothing found for “${q}”.`}</p>;
  return <>{some.map(([title, rows]) => (
    <section key={title}><Heading right={rows.length > MOST && <span className="muted">{`${MOST} of ${rows.length}`}</span>}>{title}</Heading>
      <div className="card ordgroup wide">{rows.slice(0, MOST).map(r => <div key={r.key} className="dayrow">{r}</div>)}</div>
    </section>
  ))}{data.more_orders && some.some(([title]) => title === 'Orders') && <p className="plain">Only the newest 500 orders are searched here. Order history has all of them.</p>}</>;
};

/** Screen 22 (APP-222). The phone searches what it has; nothing that is typed is sent. */
export const Search = () => {
  const [typed, type] = useKept('q', '', isText), q = typed.trim();
  const [last, setLast] = useState(recent);
  return (
    <Screen<Data> id="22-search" path="/api/search" back={{ label: 'Menu', to: '/menu' }} title={{ text: 'Search' }} loading={<Skeleton blocks={[[20, 14]]} />} chooses={
      <div className="field"><Icon name="search" size={22} /><input type="search" value={typed} onChange={e => type(e.target.value)} onKeyDown={onEnter()} enterKeyHint="search" placeholder="Names, orders, decisions, screens" aria-label="Search Pentad" autoComplete="off" maxLength={40} /></div>
    }>
      {data => (q ? <div onClick={e => { if ((e.target as Element).closest('a')) remember(q); }}><Found data={data} q={q} /></div> : last.length > 0 ? (
        <>
          <Heading right={<button type="button" className="hit words muted" onClick={() => { try { localStorage.removeItem(SEARCHES); } catch { /* none is kept */ } setLast([]); }}>Clear</button>}>Searched last</Heading>
          <div className="chips" role="group" aria-label="Searched last">{last.map(x => <button key={x} type="button" className="chip" onClick={() => type(x)}>{x}</button>)}</div>
        </>
      ) : <p className="plain">What you type stays on this phone.</p>)}
    </Screen>
  );
};
