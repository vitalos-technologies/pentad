import { usePath } from './router.tsx';
import { routeFor } from './routes.ts';
import { Later } from './screens/later.tsx';
import { Today } from './screens/today.tsx';

export function App() {
  const route = routeFor(usePath());
  return route?.id === '01-today' ? <Today /> : <Later route={route} />;
}
