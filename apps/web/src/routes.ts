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
  // 22
  // 23
  // 24
  // 25
  { id: '25-allocation', name: 'Allocation', path: '/allocation', tab: 'today' },
  // 26
  { id: '26-profit-loss', name: 'Profit and loss', path: '/profit-loss', tab: 'today' },
  // 27
  { id: '27-portfolio-history', name: 'Portfolio history', path: '/portfolio-history', tab: 'today' },
  // 28
  { id: '28-lists', name: 'Saved watchlists', path: '/lists', tab: 'today' },
  // 29
  // 30
  { id: '30-trades', name: 'Trade ledger', path: '/trades', tab: 'today' },
  // 31
  { id: '31-closed-positions', name: 'Closed positions', path: '/closed-positions', tab: 'today' },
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
  // 43
  { id: '43-analytics', name: 'Performance breakdown', path: '/analytics', tab: 'scorecard' },
  // 44
  // 45
  // 46
  { id: '46-display', name: 'Display and privacy', path: '/preferences', tab: 'today' },
  // 47
  { id: '47-system', name: 'System health', path: '/system', tab: 'agents' },
  // 48
  // 49
  { id: '49-audit', name: 'Audit trail', path: '/audit', tab: 'agents' },
  // 50
  { id: '50-help', name: 'Help and glossary', path: '/help', tab: 'today' },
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
