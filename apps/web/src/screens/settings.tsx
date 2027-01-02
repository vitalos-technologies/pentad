import { useEffect, useState, type ReactNode } from 'react';
import type { Agents as Data } from '@pentad/shared/schemas';
import { money, plainPct } from '@pentad/core/format';
import { IntelAlertSettings } from '../components/intel-alerts.tsx';
import { Icon, type IconName } from '../components/icon.tsx';
import { SignOutRow } from '../components/leave.tsx';
import { Chevron, Heading } from '../components/parts.tsx';
import { Screen, Skeleton } from '../components/screen.tsx';
import { useHidden } from '../hidden.ts';
import { reminds, setReminds } from '../learn/remind.ts';
import { Link, showPart } from '../router.tsx';
import { routeFor } from '../routes.ts';

const Row = ({ to, icon, label, colour, children }: { to: string; icon: IconName; label: string; colour?: string; children?: ReactNode }) => <Link className="mrow" to={to}><span className={colour}><Icon name={icon} size={22} /></span><b>{label}</b>{children && <span className="muted mright">{children}</span>}<Chevron /></Link>;

/** Where messages are set. Which alerts of Intelligence come is asked for once its row is open, as it is from the start when an address names it. */
function Messages({ offline }: { offline: boolean }) {
  const [open, turn] = useState(window.location.hash === '#intelligence');
  useEffect(() => { if (window.location.hash === '#intelligence') showPart(); }, []);
  return (
    <>
      <Heading>Messages</Heading>
      <div className="card mlist"><Row to="/notifications" icon="bell" label="Notifications and devices" />{routeFor('/notification-settings') && <Row to="/notification-settings" icon="settings-2" label="Notification preferences" />}{routeFor('/alerts') && <Row to="/alerts" icon="bell-plus" label="Price alerts" />}<button type="button" className="mrow ia-open" id="intelligence" aria-expanded={open} onClick={() => turn(!open)}><span><Icon name="radar" size={22} /></span><b>Intelligence alerts</b><Icon name="chevron-down" weight={2.4} /></button></div>
      {open && <IntelAlertSettings offline={offline} />}
    </>
  );
}

/** One switch has one home. Hidden amounts are at home in Display and privacy; until that screen is in the app, here. */
const Ready = ({ data, offline }: { data: Data; offline: boolean }) => {
  const [hidden, turn] = useHidden(), [asks, ask] = useState(reminds), { limits: l } = data;
  return (
    <>
      <Heading>This phone</Heading>
      <div className="card mlist"><Row to="/agents#phone" icon="smartphone" label="Home screen and alerts" />{routeFor('/preferences') && <Row to="/preferences" icon="eye" label="Display and privacy" />}</div>
      {!routeFor('/preferences') && <div className="card settings"><div className="set-row"><Icon name="eye" size={22} /><b id="hide">Hide amounts</b><button type="button" className="toggle" role="switch" aria-checked={hidden} aria-labelledby="hide" onClick={turn}><i /></button></div></div>}
      <Messages offline={offline} />
      <Heading>Trading</Heading>
      <div className="card mlist">
        <Row to="/agents" icon="briefcase" label="Alpaca">{data.mode === 'paper' ? 'Paper' : 'Live'}</Row>
        <Row to="/settings/limits" icon="shield-check" colour="c-mint" label="Risk limits">{`${plainPct(BigInt(l.max_position_bps))} · ${plainPct(BigInt(l.daily_loss_bps))} · ${money(BigInt(l.daily_budget_cents)).replace(/\.00$/, '')}`}</Row>
        <Row to="/agents#stop" icon="octagon" colour="c-coral" label="Go to “Stop all trading”" />
      </div>
      <Heading>Security</Heading>
      <div className="card mlist"><Row to="/agents#passkeys" icon="lock" label="Passkeys and recovery code" />{routeFor('/security') && <Row to="/security" icon="shield-check" label="Security" />}</div>
      <Heading>Help and Learn</Heading>
      <div className="card mlist"><Row to="/start" icon="square-check" label="Get started" /><Row to="/help" icon="info" label="Help and glossary" /><Row to="/learn" icon="book-open" label="Learn" /></div>
      <div className="card settings"><div className="set-row"><Icon name="book-open" size={22} /><b id="asks">Learn reminders</b><button type="button" className="toggle" role="switch" aria-checked={asks} aria-labelledby="asks" onClick={() => { setReminds(!asks); ask(!asks); }}><i /></button></div></div>
      <div className="card mlist leaving"><SignOutRow /></div>
    </>
  );
};

export const Settings = () => (
  <Screen<Data> id="63-settings" path="/api/agents" back={{ label: 'Menu', to: '/menu' }} title={{ text: 'Settings' }} loading={<Skeleton blocks={[[25, 20], [39, 9], [45, 11], [25, 20], [112, 9], [25, 20], [112, 9], [25, 20], [39, 9], [25, 20], [112, 9], [45, 11], [46, 22]]} />}>
    {(data, offline) => <Ready data={data} offline={offline} />}
  </Screen>
);
