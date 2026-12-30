// Where the menu leads: the drawer (APP-016) and the Menu screen (APP-103) both draw this list.
import type { Menu } from '@pentad/shared/schemas';
import { assetPath } from '../routes.ts';
import { Icon, type IconName } from './icon.tsx';

/** `words`: what else it is found by. */
export interface Place { id: string; label: string; to: string; icon: IconName; colour?: string; words: string }

export const MARKETS: readonly Place[] = [
  { id: 'discover', label: 'Discover', to: '/discover', icon: 'compass', colour: 'c-lime', words: 'find names stocks shares coins crypto sectors movers prices' },
  { id: 'watchlist', label: 'Watchlist', to: '/watchlist', icon: 'star', colour: 'c-purple', words: 'pinned pins favourites names slots' },
  { id: 'news', label: 'Market news', to: '/news', icon: 'newspaper', colour: 'c-amber', words: 'stories headlines saved' },
  { id: 'calendar', label: 'Calendar', to: '/calendar', icon: 'calendar-days', colour: 'c-cyan', words: 'events earnings dates week reminders' },
];
export const ACTIVITY: readonly Place[] = [
  { id: 'notifications', label: 'Notifications', to: '/notifications', icon: 'bell', words: 'messages unread notices' },
  { id: 'alerts', label: 'Price alerts', to: '/discover', icon: 'bell-plus', words: 'target notify above below' },
  { id: 'orders', label: 'Order history', to: '/orders', icon: 'clock', words: 'trades fills bought sold past export csv' },
  { id: 'run', label: 'Daily run', to: '/runs/latest', icon: 'agents', words: 'research evening timeline agents' },
];
/** What has no mockup: on Menu it stands below the drawn rows (APP-202). */
export const MORE: readonly Place[] = [
  { id: 'research', label: 'Research centre', to: '/research', icon: 'file-text', words: 'verdicts reports names changed missing agents evening' },
  { id: 'decisions', label: 'Decision journal', to: '/decisions', icon: 'square-check', words: 'calls reasons manager buy hold sell blocked skipped grades why' },
  { id: 'costs', label: 'AI usage and costs', to: '/costs', icon: 'briefcase', words: 'money spent budget limit claude anthropic bill model' },
];
export const PORTFOLIO: Place = { id: 'portfolio', label: 'Portfolio', to: '/portfolio', icon: 'wallet', words: 'cash money value holdings positions invested account mix' };
export const RISK: Place = { id: 'risk', label: 'Risk controls', to: '/agents', icon: 'shield-check', colour: 'c-mint', words: 'stop limits safety security passkeys recovery code broker alpaca settings' };
/** Leads to the button. It stops nothing by itself. */
export const STOPPING: Place = { id: 'stop', label: 'Go to \u201cStop all trading\u201d', to: '/agents#stop', icon: 'octagon', colour: 'c-coral', words: 'kill switch halt pause emergency' };
/** On the bottom bar already, so only the search shows them. */
export const TABS: readonly Place[] = [
  { id: 'today', label: 'Today', to: '/', icon: 'home', words: 'home start' }, { id: 'proposals', label: 'Proposals', to: '/proposals', icon: 'square-check', words: 'approve review ideas trades buy sell' },
  { id: 'scorecard', label: 'Scorecard', to: '/scorecard', icon: 'trending-up', words: 'results performance return calls correct history' }, { id: 'agents', label: 'Agents', to: '/agents', icon: 'agents', words: 'research fundamentals sentiment technicals manager' },
];
export const GROUPS: readonly (readonly [string, readonly Place[]])[] = [['Portfolio', [PORTFOLIO]], ['Markets', MARKETS], ['Activity', [...MORE, ...ACTIVITY]], ['Safety', [RISK, STOPPING]]];

/** Every word that was typed begins a word of the name or of what else it is found by. */
export function search(typed: string): Place[] {
  const asked = typed.toLowerCase().split(/\s+/).filter(Boolean);
  return [...GROUPS.flatMap(([, places]) => places), ...TABS].filter(p => { const words = `${p.label} ${p.words}`.toLowerCase().split(/[^a-z]+/); return asked.every(a => words.some(w => w.startsWith(a))); });
}

export const placePath = (p: Place, data: Menu | null): string => (p.id === 'alerts' && data?.alerts_symbol ? assetPath(data.alerts_symbol, '/alert') : p.to);

const RUN: Record<NonNullable<Menu['run_status']>, readonly [text: string, tone: string, icon?: IconName]> = {
  scheduled: ['Scheduled', 'muted'], running: ['Running', 'c-lime'], complete: ['Complete', 'c-mint', 'check'], degraded: ['Incomplete', 'c-amber'], failed: ['Failed', 'c-coral'],
};
/** What stands at the right of its row, once the answer is here. */
export function PlaceState({ of: { id }, data }: { of: Place; data: Menu | null }) {
  if (!data) return null;
  if (id === 'notifications') return data.unread > 0 && <span className="badge">{data.unread}</span>;
  if (id === 'risk') return data.live_locked && <span className="muted mright"><Icon name="lock" size={17} />Live locked</span>;
  if (id !== 'run') return null;
  const [text, tone, icon] = RUN[data.run_status ?? 'scheduled'];
  return <span className={`mright ${tone}`}>{icon && <Icon name={icon} size={18} weight={2.6} />}{text}</span>;
}
