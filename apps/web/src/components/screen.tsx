import { Component, useState, type ReactNode } from 'react';
import { ukWhen } from '@pentad/core/format';
import { lastMode, useApi, type Mode } from '../api.ts';
import { useTimer } from '../now.ts';
import { Link } from '../router.tsx';
import { ROUTES } from '../routes.ts';
import { Icon } from './icon.tsx';
import { letGo, StopAll, StopIfSlow, useHold, useStopping } from './stop.tsx';
import { More, Short } from './short.tsx';
import { BackHeader, Frame, TabHeader } from './shell.tsx';

interface Answer { mode: Mode; sample: boolean; as_of: string; no_newer_prices?: true | undefined }
interface Props<T> {
  id: string;
  /** Where the screen's answer comes from. */
  path: string;
  /** The parent the back link names. A tab's own screen has none. `by`: what the tap does when the parent is another view of this same screen. */
  back?: { label: string; to: string; by?: () => void };
  /** Another parent, where the answer says so. */
  backOf?: (data: T) => { label: string; to: string } | null;
  /** Left out on Today, which has no title. */
  title?: { text: string; look?: string; sub?: (data: T) => string; /** Where a tap on `sub` leads. */ subTo?: string; /** Behind the "i" beside it. */ more?: (data: T) => ReactNode };
  /** What stands at the right of the header, given the mode pill. `offline`: the answer is a saved one, and no button may send. */
  right?: (data: T | null, pill: ReactNode, offline: boolean) => ReactNode;
  /** Whose prices of now it shows: the timer reads it again where they move. */
  prices?: (data: T) => string[];
  /** Whose come by themselves, the first on the screen first (APP-311). */
  live?: (data: T) => readonly string[];
  /** When something on it lapses by itself. */
  until?: (data: T) => string | null;
  /** What the screen's buttons are about, null while there is none. The timer never puts another in its place (APP-019). */
  about?: (data: T) => unknown;
  /** What chooses the list, such as its filter: it stands in every state, and a new choice begins with the blocks. */
  chooses?: ReactNode;
  loading: ReactNode;
  /** What still works when the answer did not come. */
  without?: ReactNode;
  missing?: string;
  children: (data: T, offline: boolean) => ReactNode;
}

const attempt = <T,>(f: (data: T) => string, data: T): string | null => { try { return f(data); } catch { return null; } };
/** As the menu and the headers call it. */
export const nameOf = (id: string): string => ROUTES.find(r => r.id === id)!.name;
const reload = (): void => window.location.reload();

/** Over an answer that the phone kept: that it is one, and of when. */
export const SavedAt = ({ of }: { of: { saved: string | null; silent?: boolean } }) => of.saved !== null && <p className="notice" role="status">{`${of.silent ? 'No answer from Pentad.' : 'Offline.'} Saved ${of.saved.replace('Today', 'today')}.`}</p>;

/** One screen in every state it can be in (APP-007): loading, ready, offline, failed, not there and signed out. */
export function Screen<T extends Answer>({ id, path, back, backOf, title, right, chooses, loading, without, missing = 'There is nothing at this address.', prices, live, until, about, children }: Props<T>) {
  const [got, retry, changed] = useApi<T>(path, { entered: true, anew: chooses !== undefined, ...(prices && { prices }), ...(live && { live }), ...(until && { until }), ...(about && { about }) });
  // A stop asked for on this screen before it had its answer is seen through first: until then it stays as it was.
  const stopping = useStopping(got.state === 'ready' && got.saved === null ? got.data.as_of : null);
  const saysSo = useHold() === 'signed-out';
  const [kept, keep] = useState(got);
  if (!stopping && kept !== got) keep(got);
  const loaded = stopping ? kept : got;
  const data = loaded.state === 'ready' ? loaded.data : null;
  const mode = data?.mode ?? (loaded.state === 'no-data' ? loaded.mode : null) ?? lastMode() ?? (loaded.state === 'loading' ? null : 'unknown');
  return (
    <Frame screen={id.slice(3)} tab={ROUTES.find(r => r.id === id)!.tab}>
      {back ? <BackHeader screen={id} {...back} {...(data && backOf?.(data))} mode={mode} right={right && (pill => right(data, pill, loaded.state !== 'ready' || loaded.saved !== null))} /> : <TabHeader screen={id} mode={mode} />}
      {title && <div className={`title ${title.look ?? ''}`}><div>{title.more && data ? <div className="h1row"><h1>{title.text}</h1><More about={title.text}>{title.more(data)}</More></div> : <h1>{title.text}</h1>}{title.sub && <p className="title-sub">{title.subTo && data ? <Link to={title.subTo}>{attempt(title.sub, data)}</Link> : (data && attempt(title.sub, data)) ?? '\u00a0'}</p>}</div>{data?.sample && <span className="sample">Sample data</span>}</div>}
      {chooses}
      {loaded.state === 'loading' && <>{id === '13-agents' && <StopIfSlow />}{loading}</>}
      {loaded.state === 'ready' && (
        <>
          <SavedAt of={loaded} />
          {!loaded.saved && <Still asOf={loaded.data.as_of} />}
          {loaded.data.no_newer_prices && <Short role="status" line="No newer prices for now" more={<p>Pentad may ask Alpaca for prices only so often, and that is used up for the moment. The prices you see are the last ones it got.</p>} />}
          {changed && <Changed load={changed} fixed />}
          <Guard of={loaded.data} retry={retry} what={nameOf(id)}><Draw draw={() => children(loaded.data, loaded.saved !== null)} /></Guard>
        </>
      )}
      {loaded.state === 'error' && <><Failed retry={retry} what={nameOf(id)} text={loaded.message ?? undefined} />{loaded.message && id !== '13-agents' && <StopAll />}{without}</>}
      {loaded.state === 'no-data' && <><p className="plain" role="status">There is no real data here yet.</p>{without}</>}
      {loaded.state === 'offline' && <><Failed retry={retry} text="Offline. Nothing saved in the last day." />{without}</>}
      {loaded.state === 'missing' && <p className="plain" role="alert">{missing}</p>}
      {got.state === 'signed-out' && !saysSo && <div className="notice" role="alert"><p>You are signed out.</p><button type="button" className="btn primary" onClick={reload}>Sign in</button></div>}
    </Frame>
  );
}

/** A screen of what only this phone keeps: it asks the Worker nothing, so it is there without a connection too. Its title can be for a screen reader alone, where a mark says it already. Its header has the mode of the last answer that any screen had. */
export function OwnScreen({ id, back, title, unseen, children }: { id: string; back: { label: string; to: string }; title: string; unseen?: boolean; children: ReactNode }) {
  const { works, now } = useTimer(); // its first answer brings the mode, on a phone that never had one
  return (
    <Frame screen={id.slice(3)} tab={ROUTES.find(r => r.id === id)!.tab}>
      <BackHeader screen={id} {...back} mode={lastMode() ?? (works && !now ? null : 'unknown')} />
      <div className={unseen ? 'unseen' : 'title'}><div><h1>{title}</h1></div></div>
      {children}
    </Frame>
  );
}

/** While the app does not read by itself, for whatever reason, the screen says so and since when (APP-018). */
function Still({ asOf }: { asOf: string }) {
  const { works, since } = useTimer();
  if (works) return null;
  const last = since !== null && since > asOf ? since : asOf;
  return <p className="notice" role="status">{`Not updating since ${ukWhen(last, new Date().toISOString()).replace('Today', 'today')} UK.`}</p>;
}

/** A newer answer waits: what a button is about never changes under the finger (APP-019). `fixed` stands over the screen, wherever it is scrolled to. */
export const Changed = ({ load, fixed = false }: { load: () => void; fixed?: boolean }) => (
  <div className={fixed ? 'toast' : 'notice'} role="status"><span>This has changed.</span><button type="button" {...(!fixed && { className: 'btn outline' })} onClick={load}>Load it</button></div>
);

/** Drawn inside Guard, so that an answer it cannot draw is caught there. */
const Draw = ({ draw }: { draw: () => ReactNode }) => draw();
/** An answer saved by an older version of the app may no longer fit this one: that is a failed block, not a blank screen. */
class Guard extends Component<{ of: object; retry: () => void; what: string; children: ReactNode }, { broken: boolean }> {
  override state = { broken: false };
  static getDerivedStateFromError = (): { broken: boolean } => ({ broken: true });
  /** Another answer gets another try. The screen itself is never rebuilt: it may be holding a tap that has had no answer. */
  override componentDidUpdate(before: { of: object }): void { if (this.state.broken && before.of !== this.props.of) this.setState({ broken: false }); }
  override render(): ReactNode {
    return this.state.broken ? <Failed retry={this.props.retry} what={this.props.what} /> : this.props.children;
  }
}

/** What is missing by its name, and behind the "i" what holds all the same: never "nothing was changed", for an order may have gone just before (design/states.md). `text` is another reason, in its own words. */
export const Failed = ({ retry, what = 'This part', text }: { retry: () => void; what?: string; text?: string | undefined }) => (
  <div className="notice" role="alert">{text ? <p>{text}</p> : <Short line={`${what} could not load`} more={<p>Only this did not load. An order that already waits at Alpaca, such as a stop-loss, stays in place there.</p>} />}<button type="button" className="btn outline" onClick={() => { letGo(); retry(); }}>Try again</button></div>
);

/** The app's own mark, turning: something is on its way. It comes after a moment only, so that a quick answer does not make it flash. */
export const Turning = () => <span className="turning"><Icon name="logo" size={38} /></span>;

/** The blocks to come, as `[height, gap above, look]`, so nothing moves when the data arrives. */
export const Skeleton = ({ blocks }: { blocks: readonly (readonly [height: number, above: number, look?: 'wide'])[] }) => (
  <div aria-busy="true" aria-label="Loading">{blocks.map(([height, marginTop, look = ''], k) => <i key={k} className={`sk ${look}`} style={{ height, marginTop }} />)}<Turning /></div>
);
