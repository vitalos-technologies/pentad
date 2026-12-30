import type { ReactNode } from 'react';
import type { Mode } from '../api.ts';
import { Link, back } from '../router.tsx';
import type { Tab } from '../routes.ts';
import { Icon, type IconName } from './icon.tsx';
import { PasskeyNews } from './passkeys.tsx';

/** `null` while the first answer is on its way; `unknown` when none came. */
export type ShownMode = Mode | 'unknown' | null;
const MODES = { paper: 'Paper mode', live: 'Live', unknown: 'Mode unknown' } as const;
export const ModePill = ({ mode }: { mode: ShownMode }) => (
  <Link className={`paper ${mode ?? 'waiting'}`} to="/agents" {...(!mode && { 'aria-label': 'Agents' })}><i />{mode && MODES[mode]}</Link>
);

export const TabHeader = ({ mode }: { mode: ShownMode }) => (
  <header className="hdr tab">
    <Link className="brand" to="/menu" aria-label="Pentad: open menu"><Icon name="logo" size={30} /><span className="wordmark">Pentad</span></Link>
    <ModePill mode={mode} />
    <Link className="bell" to="/notifications" aria-label="Notifications"><Icon name="bell" size={24} /></Link>
  </header>
);

/** `right` stands in the pill's place on the one screen whose mockup has none there. */
export const BackHeader = ({ label, to, mode, right }: { label: string; to: string; mode: ShownMode; right?: ((pill: ReactNode) => ReactNode) | undefined }) => (
  <header className="hdr sub">
    <Link className="back" to={to} by={back}><Icon name="chevron-left" weight={2.4} /><span>{label}</span></Link>
    {right ? right(<ModePill mode={mode} />) : <ModePill mode={mode} />}
  </header>
);

const TABS: readonly [Tab, string, IconName, string][] = [
  ['today', 'Today', 'home', '/'], ['proposals', 'Proposals', 'square-check', '/proposals'],
  ['scorecard', 'Scorecard', 'trending-up', '/scorecard'], ['agents', 'Agents', 'agents', '/agents'],
];

/** One screen: its content over the bottom bar. */
export const Frame = ({ screen, tab, children }: { screen: string; tab: Tab; children: ReactNode }) => (
  <div className="frame" data-screen={screen}>
    <main className="content"><PasskeyNews />{children}</main>
    <nav className="nav" aria-label="Main">
      {TABS.map(([key, label, icon, to]) => (
        <Link key={key} to={to} {...(key === tab && { className: 'on', 'aria-current': 'page' as const })}><Icon name={icon} size={26} weight={1.9} /><span>{label}</span></Link>
      ))}
    </nav>
  </div>
);
