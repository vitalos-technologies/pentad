// Where the menu leads: the drawer (APP-016) and the Menu screen (APP-103) both draw this list.
import type { Menu } from '@pentad/shared/schemas';
import { routeFor } from '../routes.ts';
import { Icon, type IconName } from './icon.tsx';

/** `words`: what else it is found by. `under`: the screen that leads to it, so the drawer leaves it to that one. */
export interface Place { id: string; label: string; to: string; icon: IconName; colour?: string; words: string; under?: string }

export const MARKETS: readonly Place[] = [
  { id: 'discover', label: 'Discover', to: '/discover', icon: 'compass', colour: 'c-lime', words: 'find names stocks shares coins crypto sectors movers prices' },
  { id: 'watchlist', label: 'Watchlist', to: '/watchlist', icon: 'star', colour: 'c-purple', words: 'pinned pins favourites names stocks coins slots' },
  { id: 'news', label: 'Market news', to: '/news', icon: 'newspaper', colour: 'c-amber', words: 'stories headlines saved' },
  { id: 'calendar', label: 'Calendar', to: '/calendar', icon: 'calendar-days', colour: 'c-cyan', words: 'events earnings dates week reminders' },
];
export const ACTIVITY: readonly Place[] = [
  { id: 'notifications', label: 'Notifications', to: '/notifications', icon: 'bell', words: 'messages unread notices' },
  { id: 'alerts', label: 'Price alerts', to: '/alerts', icon: 'bell-plus', words: 'all alert centre new target went off notify above below' },
  { id: 'orders', label: 'Order history', to: '/orders', icon: 'clock', words: 'trades fills bought sold past export csv' },
  { id: 'run', label: 'Daily run', to: '/runs/latest', icon: 'agents', words: 'research evening timeline agents' },
];
export const PORTFOLIO: Place = { id: 'portfolio', label: 'Portfolio', to: '/portfolio', icon: 'wallet', words: 'cash money value holdings positions invested account mix' };
export const RISK: Place = { id: 'risk', label: 'Risk controls', to: '/agents', icon: 'shield-check', colour: 'c-mint', words: 'stop limits safety security passkeys recovery code broker alpaca settings' };
/** Leads to the button. It stops nothing by itself, and says so: "Go to". In the drawer it stands in the foot. */
export const STOPPING: Place = { id: 'stop', label: 'Go to \u201cStop all trading\u201d', to: '/agents#stop', icon: 'octagon', colour: 'c-coral', words: 'kill switch halt pause emergency' };
/** On the bottom bar already, so only the search shows them. */
export const TABS: readonly Place[] = [
  { id: 'today', label: 'Today', to: '/', icon: 'home', words: 'home start' }, { id: 'proposals', label: 'Proposals', to: '/proposals', icon: 'square-check', words: 'approve review ideas trades buy sell' },
  { id: 'scorecard', label: 'Scorecard', to: '/scorecard', icon: 'trending-up', words: 'results performance return calls correct history' }, { id: 'agents', label: 'Agents', to: '/agents', icon: 'agents', words: 'research fundamentals sentiment technicals manager' },
];
/**
 * The later screens (ADR-026), all of them, in the order and with the words they have in the menu. Only those that are in the app show, so
 * whoever builds one adds nothing here. Three are missing on purpose: an Agent report and an Incident are always about one thing, and "Price alerts" above leads to the Alert centre.
 */
export const LATER: Record<string, readonly Place[]> = {
  Portfolio: [
    { id: 'cash', label: 'Cash ledger', to: '/cash', under: '/portfolio', icon: 'wallet', words: 'money paid in out deposits transfers fees dividends reserved balance buying power' },
    { id: 'allocation', label: 'Allocation', to: '/allocation', under: '/portfolio', icon: 'briefcase', words: 'split weights sector how much is in cash position limit' },
    { id: 'profit-loss', label: 'Profit and loss', to: '/profit-loss', under: '/portfolio', icon: 'trending-up', words: 'gain dividends fees what i made income' },
    { id: 'portfolio-history', label: 'Portfolio history', to: '/portfolio-history', under: '/portfolio', icon: 'calendar-days', words: 'value by day what was held close past' },
    { id: 'performance', label: 'Performance breakdown', to: '/analytics', under: '/scorecard', icon: 'trending-up', words: 'analytics hit rate how often right by sector checks' },
  ],
  Markets: [
    { id: 'intelligence', label: 'Intelligence', to: '/intelligence', icon: 'radar', words: 'sentiment news insiders risks opportunities sectors sources feed brief analyst mood' },
    { id: 'movers', label: 'Market movers', to: '/movers', under: '/discover', icon: 'arrow-up-down', words: 'up down gainers losers ranking session close' },
    { id: 'lists', label: 'Saved watchlists', to: '/lists', under: '/watchlist', icon: 'bookmark', words: 'own lists names stocks coins groups' },
    { id: 'earnings', label: 'Earnings calendar', to: '/earnings', under: '/calendar', icon: 'calendar', words: 'reports results estimates dates' },
  ],
  Activity: [
    { id: 'activity', label: 'Activity', to: '/activity', icon: 'file-text', words: 'happened history log events timeline new' },
    { id: 'trades', label: 'Trade ledger', to: '/trades', under: '/orders', icon: 'arrow-left-right', words: 'fills bought sold history export csv' },
    { id: 'closed', label: 'Closed positions', to: '/closed-positions', under: '/orders', icon: 'briefcase-business', words: 'sold outcome past holdings length' },
  ],
  Research: [
    { id: 'research', label: 'Research centre', to: '/research', icon: 'file-text', words: 'verdicts reports names stocks coins changed missing agents evening' },
    { id: 'decisions', label: 'Decision journal', to: '/decisions', icon: 'square-check', words: 'calls reasons grades why history manager buy hold sell blocked skipped' },
    { id: 'schedule', label: 'Research schedule', to: '/schedule', icon: 'calendar', words: 'next runs evening holidays closed missed when' },
    { id: 'costs', label: 'AI usage and costs', to: '/costs', icon: 'wallet', words: 'money budget spent anthropic limit claude bill model' },
  ],
  Safety: [
    { id: 'risk-dashboard', label: 'Risk dashboard', to: '/risk', icon: 'shield-check', words: 'limits used daily loss stops buying largest holding cash reserved stopped why' },
    { id: 'limits', label: 'Risk limits', to: '/settings/limits', icon: 'settings-2', words: 'change set raise lower maximum position daily loss ai budget' },
    { id: 'protection', label: 'Position protection', to: '/protection', under: '/risk', icon: 'shield-check', words: 'stop loss holdings protected confirmed watched' },
    { id: 'reconciliation', label: 'Reconciliation', to: '/reconciliation', under: '/risk', icon: 'arrow-left-right', words: 'differences compare alpaca match records' },
    { id: 'account', label: 'Broker and account', to: '/account', icon: 'alpaca', words: 'connected paper live alpaca' },
    { id: 'security', label: 'Security', to: '/security', icon: 'lock', words: 'passkeys recovery code sign out phone' },
    { id: 'system', label: 'System health', to: '/system', icon: 'agents', words: 'working prices broker notifications last success status' },
    { id: 'audit', label: 'Audit trail', to: '/audit', icon: 'file-text', words: 'changes who did what log' },
  ],
  App: [
    { id: 'settings', label: 'Settings', to: '/settings', icon: 'settings-2', words: 'preferences options alerts phone limits security passkeys hide amounts' },
    { id: 'search', label: 'Search', to: '/search', icon: 'search', words: 'find names stocks coins orders decisions screens' },
    { id: 'shortcuts', label: 'Manage shortcuts', to: '/shortcuts', icon: 'bookmark', words: 'pin pinned favourites order top menu' },
    { id: 'notification-settings', label: 'Notification preferences', to: '/notification-settings', under: '/notifications', icon: 'bell', words: 'quiet hours mute devices push settings' },
    { id: 'display', label: 'Display and privacy', to: '/preferences', icon: 'eye', words: 'hide amounts motion larger rows install settings' },
    { id: 'start', label: 'Get started', to: '/start', icon: 'square-check', words: 'set up setup welcome onboarding first steps install tour' },
    { id: 'learn', label: 'Learn', to: '/learn', icon: 'book-open', words: 'lessons course school stop loss charts basics explain teach' },
    { id: 'help', label: 'Help and glossary', to: '/help', icon: 'info', words: 'explain signals meaning words how to' },
  ],
};
const DRAWN: Record<string, readonly Place[]> = { Portfolio: [PORTFOLIO], Markets: MARKETS, Activity: ACTIVITY, Safety: [RISK, STOPPING] };
type Groups = readonly (readonly [name: string, places: readonly Place[]])[];
const inApp = (all: Record<string, readonly Place[]>): Groups => Object.entries(all).map(([name, places]) => [name, places.filter(p => routeFor(p.to.split('#')[0]!))] as const).filter(([, places]) => places.length > 0);
/** What has no mockup: on Menu it stands below the drawn rows (APP-202). */
export const MORE = inApp(LATER);
export const GROUPS = inApp(Object.fromEntries(Object.keys(LATER).map(name => [name, [...(DRAWN[name] ?? []), ...LATER[name]!]])));

/** The drawer: what no other screen in the app leads to (APP-202). Its search and Menu have them all. */
export const SHORT: Groups = GROUPS.map(([name, places]) => [name, places.filter(p => p !== STOPPING && !(p.under && routeFor(p.under)))] as const).filter(([, places]) => places.length > 0);

/** Every word that was typed begins a word of the name or of what else it is found by. */
export const finds = (typed: string, p: { label: string; words: string }): boolean => {
  const words = `${p.label} ${p.words}`.toLowerCase().split(/[^a-z]+/);
  return typed.toLowerCase().split(/\s+/).filter(Boolean).every(a => words.some(w => w.startsWith(a)));
};
export const search = (typed: string): Place[] => [...GROUPS.flatMap(([, places]) => places), ...TABS].filter(p => finds(typed, p));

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
