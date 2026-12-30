import type { Activity as Data, ActivityFilter } from '@pentad/shared/schemas';
import { ActivityRow } from '../components/activity-row.tsx';
import { DayList } from '../components/day-list.tsx';
import { Chips } from '../components/parts.tsx';
import { Screen, Skeleton } from '../components/screen.tsx';
import { oneOf, useKept } from '../router.tsx';

const FILTERS = { All: 'all', Orders: 'orders', Research: 'research', Alerts: 'alerts', System: 'system' } as const satisfies Record<string, ActivityFilter>;
type Filter = keyof typeof FILTERS;
const EMPTY: Record<Filter, string> = {
  All: 'Nothing has happened yet.', Orders: 'No orders yet.', Research: 'No run has finished yet.', Alerts: 'No price alert has gone off yet.', System: 'Nothing about the system itself yet.',
};
const address = (filter: Filter, before?: string): string => `/api/activity?filter=${FILTERS[filter]}${before === undefined ? '' : `&before=${encodeURIComponent(before)}`}`;

/** Screen 21 (APP-125). Looking at it marks nothing as read. */
export const Activity = () => {
  const [filter, choose] = useKept<Filter>('filter', 'All', oneOf(Object.keys(FILTERS)));
  return (
    <Screen<Data> id="21-activity" path={address(filter)} back={{ label: 'Today', to: '/' }} title={{ text: 'Activity' }} chooses={<Chips label="Show" chips={Object.keys(FILTERS) as Filter[]} value={filter} onChange={choose} />} loading={<Skeleton blocks={[[187, 14, 'wide'], [135, 14, 'wide'], [137, 14, 'wide']]} />}>
      {(data, offline) => <DayList key={filter} first={data} older={before => address(filter, before)} offline={offline} empty={EMPTY[filter]} row={i => <ActivityRow i={i} />} />}
    </Screen>
  );
};
