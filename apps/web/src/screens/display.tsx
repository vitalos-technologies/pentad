import { Icon, type IconName } from '../components/icon.tsx';
import { Heading, LinkRow } from '../components/parts.tsx';
import { OwnScreen } from '../components/screen.tsx';
import { More, Short } from '../components/short.tsx';
import { useDisplay } from '../display.ts';
import { HIDDEN, useHidden } from '../hidden.ts';

const Choice = ({ id, icon, label, note, on, turn }: { id: string; icon: IconName; label: string; note: string; on: boolean; turn: () => void }) => (
  <div className="choice">
    <div className="set-row"><Icon name={icon} size={22} /><b id={id}>{label}</b><button type="button" className="toggle" role="switch" aria-checked={on} aria-labelledby={id} onClick={turn}><i /></button><More about={label}><p>{note}</p></More></div>
  </div>
);

/** What this device remembers for the eye alone. Nothing of it is sent anywhere (APP-246). */
export const Display = () => {
  const [hidden, hide] = useHidden(), [larger, enlarge] = useDisplay('larger-rows'), [still, calm] = useDisplay('less-motion');
  const installed = window.matchMedia('(display-mode: standalone)').matches;
  return (
    <OwnScreen id="46-display" back={{ label: 'Menu', to: '/menu' }} title="Display and privacy">
      <Short line="Kept on this device" more={<><p>These choices are for this phone or computer alone. When you sign out, “Larger rows” and “Less motion” are switched off again. Hidden amounts stay hidden.</p><p>To make the text larger, use your phone’s own settings.</p></>} />
      <div className="card settings">
        <Choice id="hide" icon="eye" label="Hide amounts" note={`For when somebody can see your screen. Your own money shows as ${HIDDEN} until you turn this off. Percentages, the prices of shares and coins, and what an order costs always show.`} on={hidden} turn={hide} />
        <Choice id="rows" icon="settings-2" label="Larger rows" note="Every row in a list gets taller, so it is easier to tap." on={larger} turn={enlarge} />
        <Choice id="motion" icon="circle-minus" label="Less motion" note="Nothing on the screen slides or turns any more." on={still} turn={calm} />
      </div>
      <Heading right={<span className={installed ? 'c-mint' : 'muted'}>{installed ? 'Installed' : 'Not installed'}</span>}>Home screen</Heading>
      {!installed && <LinkRow to="/help/start/install" icon="smartphone" label="How to install Pentad" />}
    </OwnScreen>
  );
};
