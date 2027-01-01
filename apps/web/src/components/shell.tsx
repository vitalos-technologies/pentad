import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Mode } from '../api.ts';
import { useTimer } from '../now.ts';
import { Link, back, go } from '../router.tsx';
import type { Tab } from '../routes.ts';
import { MenuButton } from './drawer.tsx';
import { Icon, type IconName } from './icon.tsx';
import { PasskeyNews } from './passkeys.tsx';
import { WaitingNotice } from './pop.tsx';
import { SafetyLine } from './safety.tsx';

/** `null` while the first answer is on its way; `unknown` when none came. */
export type ShownMode = Mode | 'unknown' | null;
const MODES = { paper: 'Paper mode', live: 'Live', unknown: 'Mode unknown' } as const;
export const ModePill = ({ mode }: { mode: ShownMode }) => (
  <Link className={`paper ${mode ?? 'waiting'}`} to="/agents" {...(!mode && { 'aria-label': 'Agents' })}><i />{mode && MODES[mode]}</Link>
);

/** On Today itself it goes to the top. */
const home = (to: string): void => { if (window.location.pathname === to) window.scrollTo(0, 0); else go(to); };
const Bell = () => {
  const unread = useTimer().now?.unread ?? 0;
  return <Link className="bell" to="/notifications" aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'}><Icon name="bell" size={24} />{unread > 0 && <i />}</Link>;
};

/** The bar at the top stays while the rest scrolls (APP-022), with a line under it once something is behind it. The mark before it stays where the bar began. */
const Bar = ({ kind, screen, children }: { kind: 'tab' | 'sub'; screen: string; children: ReactNode }) => {
  const began = useRef<HTMLElement>(null), [over, set] = useState(false);
  useEffect(() => {
    const look = (): void => { const mark = began.current; if (mark) set(mark.nextElementSibling!.getBoundingClientRect().top - mark.getBoundingClientRect().top >= 1); };
    look();
    window.addEventListener('scroll', look, { passive: true });
    window.addEventListener('resize', look);
    return () => { window.removeEventListener('scroll', look); window.removeEventListener('resize', look); };
  }, []);
  return <><i ref={began} className="began" /><div className={`topbar${over ? ' over' : ''}`}><header className={`hdr ${kind}`}>{children}</header><SafetyLine screen={screen} /></div><i className="below-bar" /></>;
};

export const TabHeader = ({ screen, mode }: { screen: string; mode: ShownMode }) => (
  <Bar kind="tab" screen={screen}>
    <MenuButton />
    <Link className="brand" to="/" by={home} aria-label="Pentad: Today"><Icon name="logo" size={30} /><span className="wordmark">Pentad</span></Link>
    <ModePill mode={mode} />
    <Bell />
  </Bar>
);

/** `right` stands in the pill's place on the one screen whose mockup has none there. */
export const BackHeader = ({ screen, label, to, by = back, mode, right }: { screen: string; label: string; to: string; by?: ((to: string) => void) | undefined; mode: ShownMode; right?: ((pill: ReactNode) => ReactNode) | undefined }) => (
  <Bar kind="sub" screen={screen}>
    <Link className="back" to={to} by={by}><Icon name="chevron-left" weight={2.4} /><span>{label}</span></Link>
    {right ? right(<ModePill mode={mode} />) : <ModePill mode={mode} />}
  </Bar>
);

const TABS: readonly [Tab, string, IconName, string][] = [
  ['today', 'Today', 'home', '/'], ['portfolio', 'Portfolio', 'wallet', '/portfolio'], ['proposals', 'Proposals', 'square-check', '/proposals'],
  ['news', 'News', 'newspaper', '/news'], ['scorecard', 'Scorecard', 'trending-up', '/scorecard'], ['agents', 'Agents', 'agents', '/agents'],
];

/** One screen: its content over the bottom bar. */
export const Frame = ({ screen, tab, children }: { screen: string; tab: Tab; children: ReactNode }) => (
  <div className="frame" data-screen={screen}>
    <main className="content"><PasskeyNews /><WaitingNotice />{children}</main>
    <nav className="nav" aria-label="Main">
      {TABS.map(([key, label, icon, to]) => (
        <Link key={key} to={to} {...(key === tab && { className: 'on', 'aria-current': 'page' as const })}><Icon name={icon} size={26} weight={1.9} /><span>{label}</span></Link>
      ))}
    </nav>
  </div>
);
