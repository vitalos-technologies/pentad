// The screens and their addresses (docs/10-product-spec.md sections 2 and 4b).
export type Tab = 'today' | 'news' | 'proposals' | 'scorecard' | 'agents';
export interface Route { id: string; name: string; path: string; tab: Tab }

export const ROUTES: readonly Route[] = [
  { id: '01-today', name: 'Today', path: '/', tab: 'today' },
  { id: '02-menu', name: 'Menu', path: '/menu', tab: 'today' },
  { id: '03-portfolio', name: 'Portfolio', path: '/portfolio', tab: 'today' },
  { id: '04-position', name: 'Position', path: '/portfolio/:symbol', tab: 'today' },
  { id: '05-discover', name: 'Discover', path: '/discover', tab: 'today' },
  { id: '06-watchlist', name: 'Watchlist', path: '/watchlist', tab: 'today' },
  { id: '07-market-news', name: 'Market news', path: '/news', tab: 'news' },
  { id: '08-calendar', name: 'Calendar', path: '/calendar', tab: 'news' },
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
  { id: '24-cash-ledger', name: 'Cash ledger', path: '/cash', tab: 'today' },
  // 25
  { id: '25-allocation', name: 'Allocation', path: '/allocation', tab: 'today' },
  // 26
  { id: '26-profit-loss', name: 'Profit and loss', path: '/profit-loss', tab: 'today' },
  // 27
  { id: '27-portfolio-history', name: 'Portfolio history', path: '/portfolio-history', tab: 'today' },
  // 28
  { id: '28-lists', name: 'Saved watchlists', path: '/lists', tab: 'today' },
  // 29
  { id: '29-market-movers', name: 'Market movers', path: '/movers', tab: 'today' },
  // 30
  { id: '30-trades', name: 'Trade ledger', path: '/trades', tab: 'today' },
  // 31
  { id: '31-closed-positions', name: 'Closed positions', path: '/closed-positions', tab: 'today' },
  // 32
  { id: '32-research-centre', name: 'Research centre', path: '/research', tab: 'agents' },
  // 33
  { id: '33-agent-report', name: 'Agent report', path: '/research/:run/:symbol', tab: 'agents' },
  // 34
  { id: '34-decision-journal', name: 'Decision journal', path: '/decisions', tab: 'agents' },
  // 35
  { id: '35-research-schedule', name: 'Research schedule', path: '/schedule', tab: 'agents' },
  // 36
  // 37
  { id: '37-risk-dashboard', name: 'Risk dashboard', path: '/risk', tab: 'agents' },
  // 38
  { id: '38-position-protection', name: 'Position protection', path: '/protection', tab: 'agents' },
  // 39
  { id: '39-reconciliation', name: 'Reconciliation', path: '/reconciliation', tab: 'agents' },
  // 40
  { id: '40-incident', name: 'Incident', path: '/incidents/:id', tab: 'agents' },
  // 41
  { id: '41-alert-centre', name: 'Alert centre', path: '/alerts', tab: 'today' },
  // 42
  { id: '42-notification-preferences', name: 'Notification preferences', path: '/notification-settings', tab: 'today' },
  // 43
  { id: '43-analytics', name: 'Performance breakdown', path: '/analytics', tab: 'scorecard' },
  // 44
  { id: '44-broker-and-account', name: 'Broker and account', path: '/account', tab: 'agents' },
  // 45
  { id: '45-security', name: 'Security', path: '/security', tab: 'agents' },
  // 46
  { id: '46-display', name: 'Display and privacy', path: '/preferences', tab: 'today' },
  // 47
  { id: '47-system', name: 'System health', path: '/system', tab: 'agents' },
  // 48
  { id: '48-ai-usage', name: 'AI usage and costs', path: '/costs', tab: 'agents' },
  // 49
  { id: '49-audit', name: 'Audit trail', path: '/audit', tab: 'agents' },
  // 50
  { id: '50-help', name: 'Help and glossary', path: '/help', tab: 'today' },
  { id: '51-help-topic', name: 'Help topic', path: '/help/:topic', tab: 'today' },
  { id: '52-help-article', name: 'Help article', path: '/help/:topic/:article', tab: 'today' },
  // 53
  { id: '53-start', name: 'Get started', path: '/start', tab: 'today' },
  { id: '63-settings', name: 'Settings', path: '/settings', tab: 'today' },
  { id: '64-order', name: 'Buy or sell', path: '/asset/:symbol/order', tab: 'today' },
  { id: '65-risk-limits', name: 'Risk limits', path: '/settings/limits', tab: 'today' },
  { id: '66-learn', name: 'Learn', path: '/learn', tab: 'today' },
  { id: '67-lesson', name: 'Lesson', path: '/learn/:lesson', tab: 'today' },
  { id: '68-intelligence', name: 'Intelligence', path: '/intelligence', tab: 'today' },
  { id: '70-intel-sectors', name: 'Sectors', path: '/intelligence/sectors', tab: 'today' },
  { id: '71-intel-crypto', name: 'Crypto', path: '/intelligence/crypto', tab: 'today' },
  { id: '72-intel-findings', name: 'Risks and opportunities', path: '/intelligence/findings', tab: 'today' },
  { id: '73-intel-sources', name: 'Sources', path: '/intelligence/sources', tab: 'today' },
  { id: '74-intel-scorecard', name: 'Intelligence scorecard', path: '/intelligence/scorecard', tab: 'today' },
  { id: '75-intel-report', name: 'Intelligence report', path: '/intelligence/reports/:id', tab: 'today' },
  // After those that have an address of their own: the first that fits is taken.
  { id: '69-name-intelligence', name: 'Stock intelligence', path: '/intelligence/:symbol', tab: 'today' },
  { id: '77-article', name: 'Article', path: '/news/:id', tab: 'news' },
];

// A coin's name has a slash ("BTC/USD"), and so has the id of a proposal about one. A slash inside an address is a new part, and
// even encoded it does not live through a reload: Cloudflare's file server writes it out again. So a page's address has `~` for
// it, which no name and no id has. These two are the only place that writes and reads it.
const inPage = (name: string): string => encodeURIComponent(name).replace(/%2F/g, '~');
/** The name or id in a page's address, or with `at` 3 the one after it. Null if it cannot be read. */
export const partOf = (pathname: string, at: 2 | 3 = 2): string | null => { try { return decodeURIComponent(whole(pathname).split('/')[at] ?? '').replace(/~/g, '/'); } catch { return null; } };
/** An address from before, or one that the file server wrote out: `/asset/BTC/USD/chart`. Names are in capitals, the parts after them are not. */
const whole = (pathname: string): string => pathname.replace(/^(\/(?:asset|portfolio|intelligence)\/[A-Z0-9.]+)\/([A-Z0-9.]+)(?=\/|$)/, '$1~$2').replace(/^(\/proposals\/[^/]+)\/([^/]+:proposal)(?=\/)/, '$1~$2');

export const routeFor = (pathname: string): Route | undefined =>
  ROUTES.find(r => new RegExp(`^${r.path.replace(/:\w+/g, '[^/]+')}/?$`).test(whole(pathname)));

export const assetPath = (symbol: string, more = ''): string => `/asset/${inPage(symbol)}${more}`;
export const positionPath = (symbol: string): string => `/portfolio/${inPage(symbol)}`;
/** What the Intelligence Engine has on a name, and one of its earlier reports. */
export const intelPath = (symbol: string): string => `/intelligence/${inPage(symbol)}`;
export const intelReportPath = (id: string): string => `/intelligence/reports/${inPage(id)}`;
export const namePath = (n: { symbol: string; held: boolean }): string => (n.held ? positionPath(n.symbol) : assetPath(n.symbol));
export const proposalPath = (id: string, screen: 'risk' | 'review'): string => `/proposals/${inPage(id)}/${screen}`;
export const orderPath = (id: string): string => `/orders/${inPage(id)}`;
export const incidentPath = (id: string): string => `/incidents/${inPage(id)}`;
export const runPath = (id: string): string => `/runs/${inPage(id)}`;
/** What an evening found on every name, and on one of them. `latest` is the newest evening that finished (for one name: that looked at it). */
export const researchPath = (run: string): string => (run === 'latest' ? '/research' : `/research?run=${encodeURIComponent(run)}`);
/** `part`: the check, or the manager, whose part of the report is brought into view. */
export const reportPath = (run: string, symbol: string, part?: 'fundamentals' | 'sentiment' | 'technicals' | 'manager'): string => `/research/${inPage(run)}/${inPage(symbol)}${part ? `#${part}` : ''}`;
/** The Worker's address for one thing: `/api/proposals/<id>`. The Worker reads an encoded slash as part of the id. */
export const apiPath = (kind: string, id: string, more = ''): string => `/api/${kind}/${encodeURIComponent(id)}${more}`;
