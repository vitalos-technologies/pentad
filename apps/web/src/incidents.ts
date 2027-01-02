// What an incident is called, on its own screen and on the ones that lead to it.
import type { Incident } from '@pentad/shared/schemas';

const TITLES: Record<Incident['kind'], (name: string) => string> = {
  stopped: () => 'All trading stopped', loss_day: () => 'The daily loss limit was reached', no_stop: name => `${name} had no working stop-loss`, stops_unread: () => 'The stop-losses could not be read', unwatched: () => 'Pentad was not watching your orders', other: () => 'Another safety event',
};
export const incidentTitle = ({ kind, name }: Pick<Incident, 'kind' | 'name'>): string => TITLES[kind](name?.symbol ?? 'A holding');
