import { useCallback, useEffect, useState } from 'react';
import { LIST_NAME, LIST_NAMES, type SavedList, type SavedLists as Data } from '@pentad/shared/schemas';
import { refresh } from '../api.ts';
import { useChange } from '../change.ts';
import { Action, Confirm, onEnter } from '../components/action.tsx';
import { ListRow, ListSearch } from '../components/day-list.tsx';
import { Icon } from '../components/icon.tsx';
import { Heading, Logo, Tile } from '../components/parts.tsx';
import { Screen, Skeleton } from '../components/screen.tsx';
import { Short } from '../components/short.tsx';
import { keepPins } from '../pins.ts';
import { go, isText, useKept } from '../router.tsx';
import { namePath } from '../routes.ts';

type Name = SavedList['names'][number];
const symbols = (names: readonly Name[]): string[] => names.map(n => n.symbol);
const count = (n: number): string => (n === 0 ? 'Empty' : `${n} ${n === 1 ? 'stock or coin' : 'stocks and coins'}`);
const NEW = 'new';

/** One list, or a new one. What is typed goes along in the body of the change and never in an address. */
const One = ({ list, data, offline, close }: { list: SavedList | null; data: Data; offline: boolean; close: () => void }) => {
  // As it was when it was opened: the Worker refuses a change of a version that is no longer the newest.
  const [was] = useState(list), [name, call] = useState(was?.name ?? ''), [names, setNames] = useState<readonly Name[]>(was?.names ?? []), [asking, ask] = useState(false);
  const { change, busy, problem } = useChange(useCallback(() => { refresh(); close(); }, [close]));
  const changed = !was || name.trim() !== was.name || symbols(names).join() !== symbols(was.names).join(), path = was ? `/api/lists/${encodeURIComponent(was.id)}` : '/api/lists';
  const add = (symbol: string): void => { if (symbol && names.length < LIST_NAMES && !symbols(names).includes(symbol)) setNames([...names, { symbol, sub: 'Added now', logo: null, held: false }]); };
  const save = (): void => void change(path, { method: was ? 'PUT' : 'POST', body: { ...(was && { version: was.version }), name: name.trim(), symbols: symbols(names) } });
  return (
    <>
      <div className="field slim"><Icon name="pencil" size={20} /><input type="text" value={name} onChange={e => call(e.target.value)} onKeyDown={onEnter()} enterKeyHint="done" placeholder="Name of the list" aria-label="Name of the list" autoComplete="off" maxLength={LIST_NAME} /></div>
      <Heading right={<span className="muted">{count(names.length)}</span>}>Names</Heading>
      {names.length > 0 && (
        <ul className="card list">
          {names.map(n => <li key={n.symbol} className="row swap"><ListRow mark={<Logo symbol={n.symbol} mark={n.logo} size={33} />} text={n.symbol} sub={n.held ? `${n.sub} · held` : n.sub} to={changed ? null : namePath(n)} /><button type="button" className="swap-btn" aria-label={`Take ${n.symbol} off`} onClick={() => setNames(names.filter(x => x !== n))}><Icon name="circle-x" size={18} /></button></li>)}
        </ul>
      )}
      {names.length < LIST_NAMES ? <ListSearch key={names.length} label="Add a stock or coin" value="" onChange={add} /> : <p className="plain">{`A list has ${LIST_NAMES} stocks and coins at most.`}</p>}
      {changed ? <><p className="foot" role="status">Not saved yet.</p><Action look="primary" busy={busy} off={name.trim() === ''} offline={offline} problem={problem} onClick={save}>Save list</Action></> : (
        <>
          {names.length > 0 && <button type="button" className="btn block primary" onClick={() => { keepPins({ items: names.slice(0, data.slots), base: data.pinned }); go('/watchlist'); }}>Take to Watchlist</button>}
          {names.length > 0 && <Short line="Nothing changes until you save there" more={<p>{`${names.length > data.slots ? `The first ${data.slots} take` : 'They take'} the place of what stands there now.`}</p>} />}
        </>
      )}
      {changed && <button type="button" className="btn block outline" onClick={close}>Go back without saving</button>}
      {was && !changed && <Action look="danger" busy={busy} offline={offline} problem={problem} onClick={() => ask(true)}>Remove list</Action>}
      {asking && was && <Confirm ask={{ title: 'Remove this list?', body: 'It goes from this screen, and its record stays. Your pins, your alerts and what you hold stay as they are.', yes: 'Remove list', no: 'Keep it', danger: true }} onNo={() => ask(false)} onYes={() => { ask(false); void change(path, { method: 'DELETE', body: { version: was.version } }); }} />}
    </>
  );
};

const Ready = ({ data, offline, open, show, close }: { data: Data; offline: boolean; open: string; show: (id: string) => void; close: () => void }) => {
  const list = data.lists.find(l => l.id === open), gone = open !== '' && open !== NEW && !list;
  // Removed elsewhere: all lists are shown then, and the way back is theirs.
  useEffect(() => { if (gone) close(); }, [gone, close]);
  if (open === NEW || list) return <One key={open} list={list ?? null} data={data} offline={offline} close={close} />;
  return (
    <>
      <Short line="Only a way of looking" more={<p>A list is only for your own overview. It doesn’t change your watchlist or your alerts, and nothing about what Pentad researches or may buy.</p>} />
      {data.lists.length === 0 ? <p className="plain">No lists yet.</p> : (
        <div className="card list">
          {data.lists.map(l => (
            <button key={l.id} type="button" className="row act listrow" onClick={() => show(l.id)}>
              <Tile icon="star" size={33} /><span className="row-main"><span className="act-text">{l.name}</span><span className="sub">{l.names.length ? `${count(l.names.length)}: ${symbols(l.names).join(', ')}` : count(0)}</span></span><Icon name="chevron-right" size={18} />
            </button>
          ))}
        </div>
      )}
      {data.lists.length < data.most ? <button type="button" className="btn block primary" onClick={() => show(NEW)}>New list</button> : <p className="plain">{`There are ${data.most} lists. Remove one to make another.`}</p>}
    </>
  );
};

export const SavedLists = () => {
  const [open, show] = useKept('list', '', isText), close = useCallback(() => { show(''); window.scrollTo(0, 0); }, [show]);
  return (
    <Screen<Data> id="28-lists" path="/api/lists" back={open === '' ? { label: 'Watchlist', to: '/watchlist' } : { label: 'Saved watchlists', to: '/lists', by: close }} title={{ text: open === NEW ? 'New list' : open === '' ? 'Saved watchlists' : 'Saved list' }} loading={<Skeleton blocks={[[35, 12], [120, 12], [48, 14]]} />}>
      {(data, offline) => <Ready data={data} offline={offline} open={open} show={show} close={close} />}
    </Screen>
  );
};
