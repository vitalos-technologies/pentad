import type { Reconciliation as Data } from '@pentad/shared/schemas';
import { ukWhen } from '@pentad/core/format';
import { line, orderLine } from '../components/differences.tsx';
import { Icon } from '../components/icon.tsx';
import { Chevron, Heading, KeyValues, LinkRow } from '../components/parts.tsx';
import { Screen, Skeleton } from '../components/screen.tsx';
import { useAmount } from '../hidden.ts';
import { Link } from '../router.tsx';

/** The first line and the one under it. A match counts only for the moment it was made, so a try that failed since comes first. */
function headline({ connected, state, failed_at, rounds, switch_on }: Data): [string, string] {
  if (state === 'apart') return ['The account does not match Pentad\u2019s records', rounds < 2 ? 'Found once. If the next comparison finds it again, trading stops.' : `Found ${rounds} times in a row.${switch_on ? ' Trading is stopped.' : ''}`];
  if (state === 'accepted') return ['You accepted Alpaca\u2019s figures', 'The next comparison shows whether everything matches.'];
  if (state === 'never') return connected ? ['Nothing was compared yet', failed_at === null ? 'The first comparison is still to come.' : 'The first comparison did not finish. Pentad tries again every minute.'] : ['Alpaca is not connected', 'The first comparison comes once it is.'];
  return failed_at === null ? ['Everything matches', 'Cash, holdings and open orders are the same at Alpaca and in Pentad\u2019s records.'] : ['The last comparison did not finish', 'The one before it matched. What has changed since is not known.'];
}

const Ready = ({ data }: { data: Data }) => {
  const amount = useAmount(), { differences, orders, questions, compared_at, failed_at, as_of } = data, [first, second] = headline(data);
  return (
    <>
      <p className="strongline" role="status">{first}</p><p className="plain">{second}</p>
      {differences.length + orders.length > 0 && (
        <><Heading>What does not match</Heading>
          <div className="card aglist">{[...differences.map(d => [d.kind === 'cash' ? 'cash' : d.symbol, line(d, cents => amount(Number(cents)))]), ...orders.map(o => [o.id, orderLine(o)])].map(([key, text]) => <div key={key} className="ag-row"><span className="ag-ic c-coral"><Icon name="circle-x" size={24} /></span><div className="row-main why">{text}</div></div>)}</div></>
      )}
      {questions.length > 0 && (
        <><Heading>Waits for your answer</Heading>
          <div className="card aglist">{questions.map(q => <Link key={q.id} className="ag-row" to="/orders"><div className="row-main why">{q.text}<div className="sub">{`${ukWhen(q.at, as_of)} UK`}</div></div><Chevron /></Link>)}</div></>
      )}
      <Heading>Comparison</Heading>
      <KeyValues rows={[
        ['Last finished', compared_at === null ? 'Never' : `${ukWhen(compared_at, as_of)} UK`],
        ...(failed_at === null ? [] : [['Last try', `Failed, ${ukWhen(failed_at, as_of).replace('Today', 'today')} UK`, 'c-coral'] as const]),
        ['All trading', data.switch_on ? 'Stopped' : 'Not stopped'],
      ]} />
      <p className="plain">Pentad compares after every change to an order, and every 15 minutes while New York is open. This page only shows what was found.</p>
      <LinkRow to="/agents" icon="agents" label="Go to Agents" look="wide" />
    </>
  );
};

export const Reconciliation = () => (
  <Screen<Data> id="39-reconciliation" path="/api/reconciliation" back={{ label: 'Risk dashboard', to: '/risk' }} title={{ text: 'Reconciliation' }} loading={<Skeleton blocks={[[34, 13], [36, 12], [24, 16], [62, 9], [51, 24, 'wide']]} />}>
    {data => <Ready data={data} />}
  </Screen>
);
