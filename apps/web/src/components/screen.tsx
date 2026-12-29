import type { ReactNode } from 'react';
import { lastMode, useApi, type Mode } from '../api.ts';
import { ROUTES } from '../routes.ts';
import { BackHeader, Frame, TabHeader } from './shell.tsx';

interface Answer { mode: Mode; sample: boolean }
interface Props<T> {
  id: string;
  /** Where the screen's answer comes from. */
  path: string;
  /** The parent the back link names. A tab's own screen has none. */
  back?: { label: string; to: string };
  /** Left out on Today, which has no title. */
  title?: { text: string; look?: string };
  loading: ReactNode;
  /** What still works when the answer did not come. */
  without?: ReactNode;
  missing?: string;
  children: (data: T, offline: boolean) => ReactNode;
}

const reload = (): void => window.location.reload();

/** One screen in every state it can be in (APP-007): loading, ready, offline, failed, not there and signed out. */
export function Screen<T extends Answer>({ id, path, back, title, loading, without, missing = 'There is nothing at this address.', children }: Props<T>) {
  const [loaded, retry] = useApi<T>(path);
  const data = loaded.state === 'ready' ? loaded.data : null;
  const mode = data?.mode ?? lastMode() ?? (loaded.state === 'loading' ? null : 'unknown');
  return (
    <Frame screen={id.slice(3)} tab={ROUTES.find(r => r.id === id)!.tab}>
      {back ? <BackHeader {...back} mode={mode} /> : <TabHeader mode={mode} />}
      {title && <div className={`title ${title.look ?? ''}`}><h1>{title.text}</h1>{data?.sample && <span className="sample">Sample data</span>}</div>}
      {loaded.state === 'loading' && loading}
      {loaded.state === 'ready' && (
        <>
          {loaded.saved && <p className="notice" role="status">{`Offline. Saved ${loaded.saved.replace('Today', 'today')}.`}</p>}
          {children(loaded.data, loaded.saved !== null)}
        </>
      )}
      {loaded.state === 'error' && <><Failed retry={retry} />{without}</>}
      {loaded.state === 'missing' && <p className="plain" role="alert">{missing}</p>}
      {loaded.state === 'signed-out' && <div className="notice" role="alert"><p>You are signed out.</p><button type="button" className="btn primary" onClick={reload}>Sign in</button></div>}
    </Frame>
  );
}

export const Failed = ({ retry }: { retry: () => void }) => (
  <div className="notice" role="alert"><p>Could not load. Try again.</p><button type="button" className="btn outline" onClick={retry}>Try again</button></div>
);

/** The blocks to come, as `[height, gap above, look]`, so nothing moves when the data arrives. */
export const Skeleton = ({ blocks }: { blocks: readonly (readonly [height: number, above: number, look?: 'wide'])[] }) => (
  <div aria-busy="true" aria-label="Loading">{blocks.map(([height, marginTop, look = ''], k) => <i key={k} className={`sk ${look}`} style={{ height, marginTop }} />)}</div>
);
