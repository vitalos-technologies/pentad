import { lastMode } from '../api.ts';
import { BackHeader, Frame } from '../components/shell.tsx';

/** An address that belongs to no screen. */
export const NotFound = () => (
  <Frame screen="none" tab="today">
    <BackHeader screen="none" label="Today" to="/" mode={lastMode() ?? 'unknown'} />
    <div className="title"><h1>Not found</h1></div>
    <p className="plain">There is no screen at this address.</p>
  </Frame>
);
