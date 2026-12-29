import type { ReactNode } from 'react';
import { usePath } from './router.tsx';
import { routeFor } from './routes.ts';
import { Later } from './screens/later.tsx';
import { Menu } from './screens/menu.tsx';
import { Portfolio } from './screens/portfolio.tsx';
import { Position } from './screens/position.tsx';
import { Today } from './screens/today.tsx';

/** Each screen built so far. `part` is the second part of the address: the name or the id the screen is about. */
const SCREENS: Record<string, (part: string) => ReactNode> = {
  '01-today': () => <Today />,
  '02-menu': () => <Menu />,
  '03-portfolio': () => <Portfolio />,
  '04-position': symbol => <Position key={symbol} symbol={symbol} />,
};

export function App() {
  const path = usePath();
  const route = routeFor(path);
  return (route && SCREENS[route.id]?.(path.split('/')[2] ?? '')) ?? <Later route={route} />;
}
