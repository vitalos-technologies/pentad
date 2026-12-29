import type { ReactNode } from 'react';
import { Link } from '../router.tsx';
import type { Tab } from '../routes.ts';
import { Icon, type IconName } from './icon.tsx';

const PaperPill = () => <Link className="paper" to="/agents"><i />Paper mode</Link>;

export const TabHeader = () => (
  <header className="hdr tab">
    <Link className="brand" to="/menu" aria-label="Open menu"><Icon name="logo" size={30} /><span className="wordmark">Pentad</span></Link>
    <PaperPill />
    <Link className="bell" to="/notifications" aria-label="Notifications"><Icon name="bell" size={24} /></Link>
  </header>
);

export const BackHeader = ({ label, to }: { label: string; to: string }) => (
  <header className="hdr sub">
    <Link className="back" to={to}><Icon name="chevron-left" weight={2.4} /><span>{label}</span></Link>
    <PaperPill />
  </header>
);

const TABS: readonly [Tab, string, IconName, string][] = [
  ['today', 'Today', 'home', '/'], ['proposals', 'Proposals', 'square-check', '/proposals'],
  ['scorecard', 'Scorecard', 'trending-up', '/scorecard'], ['agents', 'Agents', 'agents', '/agents'],
];

/** One screen: its content over the bottom bar. */
export const Frame = ({ screen, tab, children }: { screen: string; tab: Tab; children: ReactNode }) => (
  <div className="frame" data-screen={screen}>
    <main className="content">{children}</main>
    <nav className="nav" aria-label="Main">
      {TABS.map(([key, label, icon, to]) => (
        <Link key={key} to={to} {...(key === tab && { className: 'on', 'aria-current': 'page' as const })}><Icon name={icon} size={26} weight={1.9} /><span>{label}</span></Link>
      ))}
    </nav>
  </div>
);
