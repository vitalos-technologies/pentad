import type { ReactNode } from 'react';
import { usePath } from './router.tsx';
import { routeFor } from './routes.ts';
import { dismiss, undo, useSkip } from './skip.ts';
import { Agents } from './screens/agents.tsx';
import { AdvancedChart } from './screens/advanced-chart.tsx';
import { Asset } from './screens/asset.tsx';
import { Discover } from './screens/discover.tsx';
import { Later } from './screens/later.tsx';
import { Menu } from './screens/menu.tsx';
import { OrderHistory } from './screens/order-history.tsx';
import { OrderStatus } from './screens/order-status.tsx';
import { Portfolio } from './screens/portfolio.tsx';
import { Position } from './screens/position.tsx';
import { Proposals } from './screens/proposals.tsx';
import { ReviewOrder } from './screens/review-order.tsx';
import { RiskReview } from './screens/risk-review.tsx';
import { PriceAlert } from './screens/price-alert.tsx';
import { Today } from './screens/today.tsx';
import { Watchlist } from './screens/watchlist.tsx';

/** Each screen built so far. `part` is the second part of the address: the name or the id the screen is about. */
const SCREENS: Record<string, (part: string) => ReactNode> = {
  '01-today': () => <Today />,
  '02-menu': () => <Menu />,
  '03-portfolio': () => <Portfolio />,
  '04-position': symbol => <Position key={symbol} symbol={symbol} />,
  '05-discover': () => <Discover />,
  '06-watchlist': () => <Watchlist />,
  '09-asset': symbol => <Asset key={symbol} symbol={symbol} />,
  '10-advanced-chart': symbol => <AdvancedChart key={symbol} symbol={symbol} />,
  '11-price-alert': symbol => <PriceAlert key={symbol} symbol={symbol} />,
  '13-agents': () => <Agents />,
  '15-proposals': () => <Proposals />,
  '16-risk-review': id => <RiskReview key={id} id={id} />,
  '17-review-order': id => <ReviewOrder key={id} id={id} />,
  '18-order-status': id => <OrderStatus key={id} id={id} />,
  '19-order-history': () => <OrderHistory />,
};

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
  return <>{(route && SCREENS[route.id]?.(path.split('/')[2] ?? '')) ?? <Later route={route} />}<SkipNotice /></>;
}
