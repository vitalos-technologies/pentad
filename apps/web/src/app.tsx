import { useEffect, type ReactNode } from 'react';
import type { Passkeys } from '@pentad/shared/schemas';
import { useApi } from './api.ts';
import { PasskeysRead } from './components/passkeys.tsx';
import { usePath } from './router.tsx';
import { routeFor } from './routes.ts';
import { dismiss, undo, useSkip } from './skip.ts';
import { showCode } from './recovery.ts';
import { Agents } from './screens/agents.tsx';
import { AdvancedChart } from './screens/advanced-chart.tsx';
import { Asset } from './screens/asset.tsx';
import { Calendar } from './screens/calendar.tsx';
import { DailyRun } from './screens/daily-run.tsx';
import { Discover } from './screens/discover.tsx';
import { Menu } from './screens/menu.tsx';
import { MarketNews } from './screens/market-news.tsx';
import { NotFound } from './screens/not-found.tsx';
import { Notifications } from './screens/notifications.tsx';
import { OrderHistory } from './screens/order-history.tsx';
import { OrderStatus } from './screens/order-status.tsx';
import { Portfolio } from './screens/portfolio.tsx';
import { Position } from './screens/position.tsx';
import { Proposals } from './screens/proposals.tsx';
import { ReviewOrder } from './screens/review-order.tsx';
import { RiskReview } from './screens/risk-review.tsx';
import { PriceAlert } from './screens/price-alert.tsx';
import { Scorecard } from './screens/scorecard.tsx';
import { Today } from './screens/today.tsx';
import { Watchlist } from './screens/watchlist.tsx';

/** The 20 screens. `part` is the second part of the address: the name or the id the screen is about. */
/** The name in an address: null if it cannot be read, and then there is no such screen. */
const named = (draw: (symbol: string) => ReactNode) => (part: string): ReactNode => { try { return draw(decodeURIComponent(part)); } catch { return null; } };

const SCREENS: Record<string, (part: string) => ReactNode> = {
  '01-today': () => <Today />,
  '02-menu': () => <Menu />,
  '03-portfolio': () => <Portfolio />,
  '04-position': named(symbol => <Position key={symbol} symbol={symbol} />),
  '05-discover': () => <Discover />,
  '06-watchlist': () => <Watchlist />,
  '07-market-news': () => <MarketNews />,
  '08-calendar': () => <Calendar />,
  '09-asset': named(symbol => <Asset key={symbol} symbol={symbol} />),
  '10-advanced-chart': named(symbol => <AdvancedChart key={symbol} symbol={symbol} />),
  '11-price-alert': named(symbol => <PriceAlert key={symbol} symbol={symbol} />),
  '12-notifications': () => <Notifications />,
  '13-agents': () => <Agents />,
  '14-daily-run': id => <DailyRun key={id} id={id} />,
  '15-proposals': () => <Proposals />,
  '16-risk-review': id => <RiskReview key={id} id={id} />,
  '17-review-order': id => <ReviewOrder key={id} id={id} />,
  '18-order-status': id => <OrderStatus key={id} id={id} />,
  '19-order-history': () => <OrderHistory />,
  '20-scorecard': () => <Scorecard />,
};

const UNREAD = { state: 'error', message: null } as const;

/** A skip that can still be undone, over whichever screen is open. */
function SkipNotice() {
  const now = useSkip();
  if (!now) return null;
  return (
    <div className="toast" role="status">
      {now.state === 'waiting' ? <><span>{`Skipping ${now.symbol}.`}</span><button type="button" onClick={undo}>Undo</button></>
        : <><span>{now.state === 'refused' ? `${now.symbol} was not skipped. Try again from Proposals.` : `We couldn't confirm that ${now.symbol} was skipped. Look at Proposals.`}</span><button type="button" onClick={dismiss}>Close</button></>}
    </div>
  );
}

export function App() {
  const path = usePath();
  const route = routeFor(path);
  // A new recovery code goes when its screen is left.
  useEffect(() => { if (path !== '/agents') showCode(null); }, [path]);
  // Asked again at every screen: a passkey that somebody else added must not wait for the app to be opened anew.
  const [passkeys] = useApi<Passkeys>('/api/passkeys', path);
  // An answer kept by an older version may not fit, and nothing here may take the whole app down.
  const fits = passkeys.state !== 'ready' || (Array.isArray(passkeys.data.notices) && Array.isArray(passkeys.data.passkeys));
  return <PasskeysRead value={fits ? passkeys : UNREAD}>{(route && SCREENS[route.id]?.(path.split('/')[2] ?? '')) ?? <NotFound />}<SkipNotice /></PasskeysRead>;
}
