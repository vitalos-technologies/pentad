import { lastMode } from '../api.ts';
import { BackHeader, Frame } from '../components/shell.tsx';
import type { Route } from '../routes.ts';

/** Stands in for a screen that a later phase builds, and for an address that does not exist. */
export const Later = ({ route }: { route: Route | undefined }) => (
  <Frame screen={route?.id.slice(3) ?? 'none'} tab={route?.tab ?? 'today'}>
    <BackHeader label="Today" to="/" mode={lastMode() ?? 'unknown'} />
    <div className="title"><h1>{route?.name ?? 'Not found'}</h1></div>
    <p className="plain">{route ? 'This screen is not built yet.' : 'There is no screen at this address.'}</p>
  </Frame>
);
