import { Icon, type IconName } from '../components/icon.tsx';
import { Heading, LinkRow } from '../components/parts.tsx';
import { OwnScreen } from '../components/screen.tsx';
import { useDisplay } from '../display.ts';
import { HIDDEN, useHidden } from '../hidden.ts';

const Choice = ({ id, icon, label, note, on, turn }: { id: string; icon: IconName; label: string; note: string; on: boolean; turn: () => void }) => (
  <div className="choice">
    <div className="set-row"><Icon name={icon} size={22} /><b id={id}>{label}</b><button type="button" className="toggle" role="switch" aria-checked={on} aria-labelledby={id} aria-describedby={`${id}-note`} onClick={turn}><i /></button></div>
    <p id={`${id}-note`} className="sub">{note}</p>
  </div>
);

/** What this device remembers for the eye alone. Nothing of it is sent anywhere (APP-246). */
export const Display = () => {
  const [hidden, hide] = useHidden(), [larger, enlarge] = useDisplay('larger-rows'), [still, calm] = useDisplay('less-motion');
  const installed = window.matchMedia('(display-mode: standalone)').matches;
  return (
    <OwnScreen id="46-display" back={{ label: 'Menu', to: '/menu' }} title="Display and privacy">
      <p className="plain">These choices stay on this device. Another phone or computer has its own.</p>
      <div className="card settings">
        <Choice id="hide" icon="eye" label="Hide amounts" note={`Your own money shows as ${HIDDEN}, until you turn this off. Percentages, the prices of shares and coins, and what an order costs always show.`} on={hidden} turn={hide} />
        <Choice id="rows" icon="settings-2" label="Larger rows" note="More room to tap in every list." on={larger} turn={enlarge} />
        <Choice id="motion" icon="menu" label="Less motion" note="The menu opens at once and does not slide in." on={still} turn={calm} />
      </div>
      <p className="plain">For larger text, use the setting of your phone.</p>
      <Heading right={installed && <span className="c-mint">Installed</span>}>Home screen</Heading>
      <div className="card settings"><p className="sub">{installed ? 'Pentad is open as an app of its own on this device.' : 'On an iPhone: Share, then Add to Home Screen. On Android: the browser menu, then Install app.'}</p></div>
      <LinkRow to="/help" icon="info" label="Help and glossary" />
    </OwnScreen>
  );
};
