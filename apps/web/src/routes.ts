// The 20 screens and their addresses (docs/10-product-spec.md section 2).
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
];

export const routeFor = (pathname: string): Route | undefined =>
  ROUTES.find(r => new RegExp(`^${r.path.replace(/:\w+/g, '[^/]+')}/?$`).test(pathname));

/** A coin's name has a slash ("BTC/USD"), so a name is encoded wherever it goes into an address, and decoded where it is read. */
export const assetPath = (symbol: string, more = ''): string => `/asset/${encodeURIComponent(symbol)}${more}`;
export const positionPath = (symbol: string): string => `/portfolio/${encodeURIComponent(symbol)}`;
export const namePath = (n: { symbol: string; held: boolean }): string => (n.held ? positionPath(n.symbol) : assetPath(n.symbol));
