import { useSyncExternalStore, type ReactNode } from 'react';
import { usePath } from './router.tsx';
import { routeFor } from './routes.ts';
import { dismiss, onSkip, skipState, undo } from './skip.ts';
import { Agents } from './screens/agents.tsx';
import { Later } from './screens/later.tsx';
import { Menu } from './screens/menu.tsx';
import { OrderHistory } from './screens/order-history.tsx';
import { OrderStatus } from './screens/order-status.tsx';
import { Portfolio } from './screens/portfolio.tsx';
import { Position } from './screens/position.tsx';
import { Proposals } from './screens/proposals.tsx';
import { ReviewOrder } from './screens/review-order.tsx';
import { RiskReview } from './screens/risk-review.tsx';
import { Today } from './screens/today.tsx';

/** Each screen built so far. `part` is the second part of the address: the name or the id the screen is about. */
const SCREENS: Record<string, (part: string) => ReactNode> = {
  '01-today': () => <Today />,
  '02-menu': () => <Menu />,
  '03-portfolio': () => <Portfolio />,
  '04-position': symbol => <Position key={symbol} symbol={symbol} />,
  '13-agents': () => <Agents />,
  '15-proposals': () => <Proposals />,
  '16-risk-review': id => <RiskReview key={id} id={id} />,
  '17-review-order': id => <ReviewOrder key={id} id={id} />,
  '18-order-status': id => <OrderStatus key={id} id={id} />,
  '19-order-history': () => <OrderHistory />,
};

/** A skip that can still be undone, over whichever screen is open. */
function SkipNotice() {
  const now = useSyncExternalStore(onSkip, skipState);
  if (!now) return null;
  return (
    <div className="toast" role="status">
      {now.state === 'waiting' ? <><span>{`Skipping ${now.symbol}.`}</span><button type="button" onClick={undo}>Undo</button></>
        : <><span>{`${now.symbol} was not skipped. Try again from Proposals.`}</span><button type="button" onClick={dismiss}>Close</button></>}
    </div>
  );
}

export function App() {
  const path = usePath();
  const route = routeFor(path);
  return <>{(route && SCREENS[route.id]?.(path.split('/')[2] ?? '')) ?? <Later route={route} />}<SkipNotice /></>;
}
