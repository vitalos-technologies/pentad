import type { Audit as Data, AuditFilter, AuditRow } from '@pentad/shared/schemas';
import { price, ukClock } from '@pentad/core/format';
import { DayList, ListRow } from '../components/day-list.tsx';
import type { IconName } from '../components/icon.tsx';
import { Chips, Tile } from '../components/parts.tsx';
import { Screen, Skeleton } from '../components/screen.tsx';
import { useKept, oneOf } from '../router.tsx';
import { assetPath, orderPath } from '../routes.ts';
import { SIDES } from '../words.ts';

const FILTERS = { All: 'all', Trading: 'trading', Security: 'security', Settings: 'settings', 'By Pentad': 'system' } as const satisfies Record<string, AuditFilter | 'all'>;
const CAUSES: Record<NonNullable<AuditRow['cause']>, string> = {
  reconciliation: 'the account did not match Alpaca', broker: 'Alpaca rejected two orders in a row', overspend: 'an order cost more than its maximum', no_stop: 'a position had no working stop-loss', journal: 'its records did not add up',
};
const about = (r: AuditRow): string => (r.name ? `: ${r.side ? `${SIDES[r.side]} ` : ''}${r.name.symbol}` : '');
const named = (r: AuditRow): string => (r.device ? `: ${r.device}` : '');
type Say = readonly [icon: IconName, text: string | ((r: AuditRow) => string), to: string | ((r: AuditRow) => string | null)];
const order = (r: AuditRow): string | null => (r.order_id ? orderPath(r.order_id) : null), alert = (r: AuditRow): string | null => (r.name ? assetPath(r.name.symbol, '/alert') : null);
/** The one sentence each kind has (APP-255), and where it leads. */
const KINDS: Record<AuditRow['kind'], Say> = {
  approve: ['square-check', r => `You approved a proposal${about(r)}`, order], skip: ['circle-x', r => `You skipped a proposal${about(r)}`, order], confirm: ['circle-check', r => `You sent an order${about(r)}`, order],
  cancel: ['circle-x', r => `You cancelled an order${about(r)}`, order], switch_on: ['octagon', 'You stopped all trading', '/agents'], switch_off: ['circle-check', 'You resumed trading', '/agents'],
  accept_account: ['circle-check', "You accepted Alpaca's figures", '/agents'], outside_mine: ['circle-check', r => `You said it was you, in Alpaca's own app${about(r)}`, '/orders'], outside_not_mine: ['octagon', r => `You said it was not you, in Alpaca's own app${about(r)}`, '/orders'],
  sell_by_hand: ['square-check', r => `You asked to sell${r.name ? ` ${r.name.symbol}` : ''} yourself`, '/orders'], buy_by_hand: ['square-check', r => `You asked to buy${r.name ? ` ${r.name.symbol}` : ''} yourself`, '/orders'],
  passkey_added: ['lock', r => `A passkey was added${named(r)}`, '/security'], passkey_removed: ['lock', r => `A passkey was removed${named(r)}`, '/security'], code_made: ['lock', 'A recovery code was made', '/security'], code_kept: ['lock', 'The recovery code was typed back and counts', '/security'],
  wrong_code: ['octagon', 'A wrong recovery code was typed', '/security'], reset_begun: ['octagon', 'A reset of the passkeys was started', '/security'], reset_ended: ['circle-check', 'The reset of the passkeys was stopped', '/security'],
  device_added: ['smartphone', r => `A device was added for notifications${named(r)}`, '/notifications'], device_removed: ['smartphone', r => `A device was removed${named(r)}`, '/notifications'],
  list_made: ['star', 'You made a list of names', '/lists'], list_changed: ['star', 'You changed a list of names', '/lists'], list_removed: ['star', 'You removed a list of names', '/lists'],
  pin: ['star', 'You changed the first five of your watchlist', '/watchlist'], follow: ['star', 'You changed your watchlist', '/watchlist'],
  alert_added: ['bell-plus', r => `You set a price alert${about(r)}${r.alert ? ` ${r.alert.direction} ${price(r.alert.target)}` : ''}`, alert], alert_removed: ['bell-plus', r => `You removed a price alert${about(r)}`, alert],
  reminder_set: ['calendar-days', 'You set a reminder', '/calendar'], reminder_removed: ['calendar-days', 'You removed a reminder', '/calendar'], news_saved: ['bookmark', 'You saved a story', '/news'], news_unsaved: ['bookmark', 'You took a story off the saved ones', '/news'],
  all_read: ['bell', 'You marked all notifications as read', '/notifications'], alerts_on: ['bell', 'You turned on "Proposal alerts"', '/agents'], alerts_off: ['bell', 'You turned off "Proposal alerts"', '/agents'],
  intel_alerts: ['bell', 'You changed the alerts of the Intelligence Engine', () => null], limits_changed: ['shield-check', 'You changed your limits', '/settings/limits'], notices_set: ['bell', 'You changed which messages reach your phone', '/notification-settings'],
  universe_build: ['file-text', 'You asked for a new list of names', '/agents'], universe_let_in: ['file-text', r => `You let in a new list of names${r.names ? `: ${r.names.in} in, ${r.names.out} out` : ''}`, '/agents'],
  stopped: ['octagon', r => `Pentad stopped trading${r.cause ? `: ${CAUSES[r.cause]}` : ''}`, '/agents'], buys_stopped: ['octagon', 'Pentad stopped buying: the daily loss limit was reached', '/agents'], trial_began: ['trending-up', 'A new part of the trial began', '/scorecard'],
  other: ['info', 'Another event', () => null],
};

const Row = ({ r }: { r: AuditRow }) => {
  const [icon, text, to] = KINDS[r.kind];
  return <ListRow mark={<Tile icon={icon} size={33} />} text={typeof text === 'string' ? text : text(r)} sub={`${ukClock(r.at)} UK`} to={typeof to === 'string' ? to : to(r)} />;
};

export const Audit = () => {
  const [filter, show] = useKept<keyof typeof FILTERS>('filter', 'All', oneOf(Object.keys(FILTERS)));
  const path = `/api/audit?filter=${FILTERS[filter]}`;
  return (
    <Screen<Data> id="49-audit" path={path} back={{ label: 'Menu', to: '/menu' }} title={{ text: 'Audit trail' }}
      chooses={<Chips label="Kind" chips={Object.keys(FILTERS) as (keyof typeof FILTERS)[]} value={filter} onChange={show} />} loading={<Skeleton blocks={[[133, 14, 'wide'], [133, 14, 'wide'], [133, 14, 'wide']]} />}>
      {(data, offline) => <DayList key={filter} first={data} older={next => `${path}&before=${encodeURIComponent(next)}`} offline={offline} empty={filter === 'All' ? 'Nothing yet.' : 'Nothing of this kind yet.'} row={r => <Row r={r} />} />}
    </Screen>
  );
};
