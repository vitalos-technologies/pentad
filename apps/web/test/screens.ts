// Every screen built so far, with the answers that put it in each of its own states. The state tests and the pictures
// (pictures.mjs) both read this, so a screen that is not in both is in neither.
import * as demo from '@pentad/shared/demo';
import type { Menu, Portfolio, Position, Today } from '@pentad/shared/schemas';

export interface ScreenCase {
  id: string;
  path: string;
  api: string;
  answer: { mode: 'paper' | 'live'; sample: boolean };
  /** Words that only an answer brings: gone while loading, failed or signed out. */
  figure: string;
  /** States of this screen beyond the ones every screen has: a name, and the answer that shows it. */
  states: Record<string, object>;
}

const today: Today = demo.demoToday('paper');
const menu: Menu = demo.demoMenu('paper');
const portfolio: Portfolio = demo.demoPortfolio('paper');
const position: Position = demo.demoPosition('paper', 'MERI', 'All')!;

export const SCREENS: readonly ScreenCase[] = [
  { id: '01-today', path: '/', api: '/api/today', answer: today, figure: '$102,420', states: {
    empty: { ...today, run: null, watchlist: [], proposals: { waiting: 0, first: null }, equity: { pentad_cents: [], benchmark_cents: [] } } satisfies Today,
    running: { ...today, run: { status: 'running', done: 64, total: 150, finished_at: null } } satisfies Today,
    incomplete: { ...today, run: { status: 'degraded', done: 141, total: 150, finished_at: today.as_of } } satisfies Today,
    failed: { ...today, run: { status: 'failed', done: 0, total: 150, finished_at: null } } satisfies Today,
  } },
  { id: '02-menu', path: '/menu', api: '/api/menu', answer: menu, figure: '$102,420.00', states: {
    empty: { ...menu, unread: 0, run_status: null, alerts_symbol: null } satisfies Menu,
    failed: { ...menu, run_status: 'failed' } satisfies Menu,
  } },
  { id: '03-portfolio', path: '/portfolio', api: '/api/portfolio', answer: portfolio, figure: '$17,977.80', states: {
    empty: { ...portfolio, value_cents: 10_000_000, since_start_bps: 0, invested_cents: 0, cash_cents: 10_000_000, mix: [], holdings: [] } satisfies Portfolio,
  } },
  { id: '04-position', path: '/portfolio/MERI', api: '/api/positions/MERI?range=All', answer: position, figure: '$7,840.80', states: {
    'no-stop': { ...position, stop_loss: null } satisfies Position,
  } },
];
