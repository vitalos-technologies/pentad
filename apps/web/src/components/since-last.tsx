import { useState } from 'react';
import type { Activity } from '@pentad/shared/schemas';
import { useApi } from '../api.ts';
import { Link } from '../router.tsx';
import { useSince } from '../visit.ts';
import { ActivityRow } from './activity-row.tsx';
import { Heading } from './parts.tsx';

const MOST = 3;

/** On Today: what is new since the last visit, three lines at most. Absent when nothing is, and on the first visit (APP-126). */
export const SinceLast = () => {
  const since = useSince();
  return since === null ? null : <Lines key={since} since={since} />;
};

function Lines({ since }: { since: string }) {
  const [loaded] = useApi<Activity>('/api/activity?filter=all');
  // The first answer stays for the visit, so that nothing below it moves later on.
  const [first, keep] = useState<Activity | null>(null);
  if (first === null && loaded.state === 'ready' && Array.isArray(loaded.data.items)) keep(loaded.data);
  const fresh = first?.items.filter(i => i.at > since) ?? [];
  if (!fresh.length) return null;
  return (
    <section aria-label="Since your last visit">
      <Heading right={<Link className="c-lime" to="/activity">All activity</Link>}>Since your last visit</Heading>
      <div className="card list wide">{fresh.slice(0, MOST).map(i => <ActivityRow key={i.id} i={i} />)}</div>
    </section>
  );
}
