import type { Incident as Data, IncidentKind } from '@pentad/shared/schemas';
import { ukWhen } from '@pentad/core/format';
import { Chevron, Heading, KeyValues, LinkRow } from '../components/parts.tsx';
import { Screen, Skeleton } from '../components/screen.tsx';
import { Short } from '../components/short.tsx';
import { incidentTitle } from '../incidents.ts';
import { Link } from '../router.tsx';
import { apiPath, orderPath } from '../routes.ts';

const CAUSES: Record<NonNullable<Data['cause']>, string> = {
  owner: 'You pressed Stop', reconciliation: 'A difference with Alpaca', broker: 'Alpaca turned orders down', overspend: 'An order cost too much', no_stop: 'A missing stop-loss', journal: 'A fault in the records',
};
const SET_OFF: Record<Exclude<IncidentKind, 'stopped'>, string> = { loss_day: 'The daily loss limit', no_stop: 'A missing stop-loss', stops_unread: 'No answer from Alpaca', unwatched: 'No good check for 10 minutes', other: 'Not known' };
const TOUCHES: Record<IncidentKind, string> = { stopped: 'All trading', loss_day: 'All buying', no_stop: 'One holding', stops_unread: 'Every stop-loss', unwatched: 'Orders and stop-losses', other: 'Not known' };
const STEPS: Record<Data['steps'][number]['what'], string> = {
  told: 'You were told', trading_stopped: 'All trading was stopped', trading_resumed: 'Trading was resumed', proposals_ended: 'Waiting proposals ended', order_cancelled: 'An order was cancelled', stop_taken: 'Alpaca took a new stop-loss', stop_confirmed: 'The stop-loss was seen at rest',
};
const NEXT: Record<IncidentKind, readonly [to: string, label: string]> = {
  stopped: ['/agents', 'Go to Agents'], loss_day: ['/risk', 'Risk dashboard'], no_stop: ['/protection', 'Position protection'], stops_unread: ['/protection', 'Position protection'], unwatched: ['/reconciliation', 'Reconciliation'], other: ['/notifications', 'Notifications'],
};
const STATE: Record<Data['state'], string> = { open: 'It is not over.', over: 'It is over.', unknown: 'Its end is not known.' };

const Ready = ({ data: { kind, cause, name, seen_at, state, over_at, steps, more, as_of } }: { data: Data }) => {
  const [to, label] = NEXT[kind];
  return (
    <>
      <p className="strongline">{incidentTitle({ kind, name, state })}</p>
      <Short look={state === 'open' ? 'c-amber' : ''} role="status" line={STATE[state]} more={state === 'unknown' && <p>It happened before Pentad began to write down when such a thing ends.</p>} />
      <Heading>What happened</Heading>
      <KeyValues rows={[
        ['Set off by', kind === 'stopped' ? cause ? CAUSES[cause] : 'Not known' : SET_OFF[kind]], ['It touches', name?.symbol ?? TOUCHES[kind]],
        ['Seen', `${ukWhen(seen_at, as_of)} UK`], ['Over', over_at ? `${ukWhen(over_at, as_of)} UK` : state === 'open' ? 'Not yet' : 'Not known'],
      ]} />
      {steps.length > 0 && (
        <><Heading>What Pentad did</Heading>
          <div className="card aglist">{steps.map((s, k) => {
            const says = <div className="row-main why">{`${STEPS[s.what]}${s.what === 'order_cancelled' && s.name ? `: ${s.name.symbol}` : ''}`}<div className="sub">{`${ukWhen(s.at, as_of)} UK`}</div></div>;
            return s.order ? <Link key={k} className="ag-row" to={orderPath(s.order)}>{says}<Chevron /></Link> : <div key={k} className="ag-row">{says}</div>;
          })}</div></>
      )}
      {more && <Short line="There is more in Order history" more={<p>Pentad did more than this list can show.</p>} />}
      <LinkRow to={to} icon="shield-check" label={label} look="wide" />
    </>
  );
};

export const Incident = ({ id }: { id: string }) => (
  <Screen<Data> id="40-incident" path={apiPath('incidents', id)} back={{ label: 'Notifications', to: '/notifications' }} title={{ text: 'Incident' }} missing="There is no such incident." loading={<Skeleton blocks={[[22, 13], [18, 12], [24, 16], [116, 9], [24, 16], [165, 9], [44, 14, 'wide']]} />}>
    {data => <Ready data={data} />}
  </Screen>
);
