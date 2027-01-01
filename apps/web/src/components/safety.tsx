import type { Now } from '@pentad/shared/schemas';
import { ukWhen } from '@pentad/core/format';
import { useTimer, type Timer } from '../now.ts';
import { Link, usePath } from '../router.tsx';
import { positionPath } from '../routes.ts';
import { CAUSES } from '../words.ts';
import { Icon } from './icon.tsx';

/** The screens that say it. Agents has the cards for it, where it is also put right. */
const SAYS = new Set(['01-today', '02-menu', '03-portfolio', '04-position', '07-market-news', '15-proposals', '20-scorecard']);

interface Said { text: string; look: 'c-coral' | 'c-amber'; to: string; /** It is the one that says that trading is stopped. */ stop?: true }
const names = ([first, ...rest]: readonly { symbol: string }[]): string => `${first!.symbol}${rest.length ? ` and ${rest.length} more` : ''}`;

/** As the Worker says it. One that does not know the field yet, in the moment of an update, has said nothing: that is not known, and breaks no header. */
export const safetyOf = (now: Timer['now']): Now['safety'] | null => (now ? (now as Partial<Now>).safety ?? { why: null, buys_stopped: false, no_stop: null } : null);

/** What stands in the way of trading or leaves a holding without protection, the worst first. */
function all(now: NonNullable<Timer['now']>): Said[] {
  const { stopped } = now, safety = safetyOf(now)!;
  const found: Said[] = [], none = safety.no_stop ?? [], missing = none.filter(h => !h.placing);
  const to = none.length === 1 ? positionPath(none[0]!.symbol) : '/portfolio';
  if (stopped) found.push({ text: `Trading is stopped${safety.why ? ` \u00b7 ${CAUSES[safety.why]}` : ''}`, look: 'c-coral', to: '/agents', stop: true });
  if (missing.length) found.push({ text: `No working stop-loss: ${names(missing)}`, look: 'c-coral', to });
  else if (none.length) found.push({ text: `Stop-loss is being placed: ${names(none)}`, look: 'c-amber', to });
  if (safety.no_stop === null) found.push({ text: 'Not known whether your stop-losses work', look: 'c-amber', to: '/agents' });
  if (safety.buys_stopped) found.push({ text: 'Buys are stopped \u00b7 Daily loss limit reached', look: 'c-amber', to: '/agents' });
  return found;
}

/** Nothing to say: trading goes on, and every holding is known to have its stop-loss. */
export const allWell = (now: NonNullable<Timer['now']>): boolean => all(now).length === 0;

/** The one line, or null when all is well. While no new answer comes it keeps the last one with its time, and with none at all it says that nobody knows. */
export function useSafety(): Said | null {
  const { works, since, now } = useTimer(), path = usePath();
  if (!now) return works ? null : { text: 'Not known whether trading is stopped', look: 'c-amber', to: '/agents' };
  const [worst, ...others] = all(now);
  if (!worst) return null;
  const old = !works && since !== null && now.refresh ? ` \u00b7 ${ukWhen(since, new Date().toISOString()).replace('Today, ', 'at ')} UK` : '';
  return { ...worst, text: `${worst.text}${others.length ? `, and ${others.length} more` : ''}${old}`, to: worst.to === path ? '/agents' : worst.to };
}

/** Directly under the top bar, and it stays there with it (APP-262). */
export function SafetyLine({ screen }: { screen: string }) {
  const said = useSafety();
  if (!said || !SAYS.has(screen)) return null;
  return <p className={`safe ${said.look}`} role="status"><Link to={said.to}><span>{said.text}</span><Icon name="chevron-right" size={18} weight={2.4} /></Link></p>;
}
