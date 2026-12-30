// The screens and their addresses (docs/10-product-spec.md section 2).
export type Tab = 'today' | 'proposals' | 'scorecard' | 'agents';
export interface Route { id: string; name: string; path: string; tab: Tab }

export const ROUTES: readonly Route[] = [
  { id: '01-today', name: 'Today', path: '/', tab: 'today' },
  { id: '02-menu', name: 'Menu', path: '/menu', tab: 'today' },
  { id: '03-portfolio', name: 'Portfolio', path: '/portfolio', tab: 'today' },
  { id: '04-position', name: 'Position', path: '/portfolio/:symbol', tab: 'today' },
  { id: '05-discover', name: 'Discover', path: '/discover', tab: 'today' },
  { id: '06-watchlist', name: 'Watchlist', path: '/watchlist', tab: 'today' },
  { id: '07-market-news', name: 'Market news', path: '/news', tab: 'today' },
  { id: '08-calendar', name: 'Calendar', path: '/calendar', tab: 'today' },
  { id: '09-asset', name: 'Asset detail', path: '/asset/:symbol', tab: 'today' },
  { id: '10-advanced-chart', name: 'Advanced chart', path: '/asset/:symbol/chart', tab: 'today' },
  { id: '11-price-alert', name: 'Price alert', path: '/asset/:symbol/alert', tab: 'today' },
  { id: '12-notifications', name: 'Notifications', path: '/notifications', tab: 'today' },
  { id: '13-agents', name: 'Agents', path: '/agents', tab: 'agents' },
  { id: '14-daily-run', name: 'Daily run', path: '/runs/:id', tab: 'agents' },
  { id: '15-proposals', name: 'Proposals', path: '/proposals', tab: 'proposals' },
  { id: '16-risk-review', name: 'Risk review', path: '/proposals/:id/risk', tab: 'proposals' },
  { id: '17-review-order', name: 'Review order', path: '/proposals/:id/review', tab: 'proposals' },
  { id: '18-order-status', name: 'Order status', path: '/orders/:id', tab: 'proposals' },
  { id: '19-order-history', name: 'Order history', path: '/orders', tab: 'today' },
  { id: '20-scorecard', name: 'Scorecard', path: '/scorecard', tab: 'scorecard' },
  // The later screens (ADR-026), each under its own number, so that several can be built side by side.
  // 21
  { id: '21-activity', name: 'Activity', path: '/activity', tab: 'today' },
  // 22
  { id: '22-search', name: 'Search', path: '/search', tab: 'today' },
  // 23
  { id: '23-shortcuts', name: 'Manage shortcuts', path: '/shortcuts', tab: 'today' },
  // 24
  // 25
  // 26
  // 27
  // 28
  // 29
  // 30
  // 31
  // 32
  // 33
  // 34
  // 35
  // 36
  // 37
  // 38
  // 39
  // 40
  // 41
  // 42
  { id: '42-notification-preferences', name: 'Notification preferences', path: '/notification-settings', tab: 'today' },
  // 43
  // 44
  // 45
  { id: '45-security', name: 'Security', path: '/security', tab: 'agents' },
  // 46
  // 47
  // 48
  // 49
  // 50
];

// A coin's name has a slash ("BTC/USD"), and so has the id of a proposal about one. A slash inside an address is a new part, and
// even encoded it does not live through a reload: Cloudflare's file server writes it out again. So a page's address has `~` for
// it, which no name and no id has. These two are the only place that writes and reads it.
const inPage = (name: string): string => encodeURIComponent(name).replace(/%2F/g, '~');
/** The name or id in a page's address. Null if it cannot be read. */
export const partOf = (pathname: string): string | null => { try { return decodeURIComponent(whole(pathname).split('/')[2] ?? '').replace(/~/g, '/'); } catch { return null; } };
/** An address from before, or one that the file server wrote out: `/asset/BTC/USD/chart`. Names are in capitals, the parts after them are not. */
const whole = (pathname: string): string => pathname.replace(/^(\/(?:asset|portfolio)\/[A-Z0-9.]+)\/([A-Z0-9.]+)(?=\/|$)/, '$1~$2').replace(/^(\/proposals\/[^/]+)\/([^/]+:proposal)(?=\/)/, '$1~$2');

export const routeFor = (pathname: string): Route | undefined =>
  ROUTES.find(r => new RegExp(`^${r.path.replace(/:\w+/g, '[^/]+')}/?$`).test(whole(pathname)));

export const assetPath = (symbol: string, more = ''): string => `/asset/${inPage(symbol)}${more}`;
export const positionPath = (symbol: string): string => `/portfolio/${inPage(symbol)}`;
export const namePath = (n: { symbol: string; held: boolean }): string => (n.held ? positionPath(n.symbol) : assetPath(n.symbol));
export const proposalPath = (id: string, screen: 'risk' | 'review'): string => `/proposals/${inPage(id)}/${screen}`;
export const orderPath = (id: string): string => `/orders/${inPage(id)}`;
export const runPath = (id: string): string => `/runs/${inPage(id)}`;
/** The Worker's address for one thing: `/api/proposals/<id>`. The Worker reads an encoded slash as part of the id. */
export const apiPath = (kind: string, id: string, more = ''): string => `/api/${kind}/${encodeURIComponent(id)}${more}`;
