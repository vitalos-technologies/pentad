import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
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

/** For a row that stays while the rest scrolls: the mark to put right before it, which stays where the row began, and whether something is behind the row by now. */
export const useStays = (): [began: RefObject<HTMLElement | null>, over: boolean] => {
  const began = useRef<HTMLElement>(null), [over, set] = useState(false);
  useEffect(() => {
    const look = (): void => { const mark = began.current; if (mark) set(mark.nextElementSibling!.getBoundingClientRect().top - mark.getBoundingClientRect().top >= 1); };
    look();
    window.addEventListener('scroll', look, { passive: true });
    window.addEventListener('resize', look);
    return () => { window.removeEventListener('scroll', look); window.removeEventListener('resize', look); };
  }, []);
  return [began, over];
};

/** The bar at the top stays while the rest scrolls (APP-022), with a line under it once something is behind it. */
const Bar = ({ kind, screen, children }: { kind: 'tab' | 'sub'; screen: string; children: ReactNode }) => {
  const [began, over] = useStays(), bar = useRef<HTMLDivElement>(null);
  // How high it is, for a row that stays right under it: one more line, or larger letters, make it higher.
  useEffect(() => {
    if (!('ResizeObserver' in window)) return undefined;
    const e = bar.current!;
    // It is called once more for a bar that has just left the page: that one has no height.
    const size = new ResizeObserver(() => { const { height } = e.getBoundingClientRect(); if (height) document.documentElement.style.setProperty('--bar', `${height}px`); });
    size.observe(e);
    return () => size.disconnect();
  }, []);
  return <><i ref={began} className="began" /><div ref={bar} className={`topbar${over ? ' over' : ''}`}><header className={`hdr ${kind}`}>{children}</header><SafetyLine screen={screen} /></div><i className="below-bar" /></>;
};

export const TabHeader = ({ screen, mode }: { screen: string; mode: ShownMode }) => (
  <Bar kind="tab" screen={screen}>
    <MenuButton />
    <Link className="brand" to="/" by={home} aria-label="Pentad: Today"><span className="wordmark">Pentad</span><Icon name="logo" size={30} /></Link>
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
  ['today', 'Today', 'home', '/'], ['proposals', 'Proposals', 'square-check', '/proposals'],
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
