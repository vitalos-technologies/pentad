import type { Reconciliation as Data } from '@pentad/shared/schemas';
import { ukWhen } from '@pentad/core/format';
import { line, orderLine } from '../components/differences.tsx';
import { Icon } from '../components/icon.tsx';
import { Chevron, Heading, KeyValues, LinkRow } from '../components/parts.tsx';
import { Screen, Skeleton } from '../components/screen.tsx';
import { More, Short } from '../components/short.tsx';
import { useAmount } from '../hidden.ts';
import { Link } from '../router.tsx';

/** The first line and what stands behind its "i". A match counts only for the moment it was made, so a try that failed since comes first. */
function headline({ connected, state, failed_at, rounds }: Data): [string, string] {
  if (state === 'apart') return ['The account does not match', rounds < 2 ? 'Alpaca and Pentad\u2019s own records don\u2019t say the same. That was found once. If the next comparison finds it again, trading stops.' : `Alpaca and Pentad\u2019s own records don\u2019t say the same. That was found ${rounds} times in a row.`];
  if (state === 'accepted') return ['You accepted Alpaca\u2019s figures', 'The next comparison shows whether everything matches.'];
  if (state === 'never') return connected ? ['Nothing was compared yet', failed_at === null ? 'The first comparison is still to come.' : 'The first comparison did not finish. Pentad tries again every minute.'] : ['Alpaca is not connected', 'The first comparison comes once it is.'];
  return failed_at === null ? ['Everything matches', 'Cash, holdings and open orders are the same at Alpaca and in Pentad\u2019s records.'] : ['The last comparison did not finish', 'The one before it matched. What has changed since is not known.'];
}

const Ready = ({ data }: { data: Data }) => {
  const amount = useAmount(), { differences, orders, questions, compared_at, failed_at, as_of } = data, [first, second] = headline(data);
  return (
    <>
      <Short look={`loud ${data.state === 'apart' ? 'c-coral' : failed_at !== null ? 'c-amber' : ''}`} role="status" line={first} more={<p>{second}</p>} />
      {data.switch_on && <Short look="c-coral" line="Trading is stopped" />}
      {differences.length + orders.length > 0 && (
        <><Heading>What does not match</Heading>
          <div className="card aglist">{[...differences.map(d => [d.kind === 'cash' ? 'cash' : d.symbol, line(d, cents => amount(Number(cents)))]), ...orders.map(o => [o.id, orderLine(o)])].map(([key, text]) => <div key={key} className="ag-row"><span className="ag-ic c-coral"><Icon name="circle-x" size={24} /></span><div className="row-main why">{text}</div></div>)}</div></>
      )}
      {questions.length > 0 && (
        <><Heading>Waits for your answer</Heading>
          <div className="card aglist">{questions.map(q => <Link key={q.id} className="ag-row" to="/orders"><div className="row-main why">{q.text}<div className="sub">{`${ukWhen(q.at, as_of)} UK`}</div></div><Chevron /></Link>)}</div></>
      )}
      <Heading beside={<More about="how often"><p>Pentad checks that its own records and Alpaca say the same. It does so after every change to an order, every 15 minutes while New York is open, and every hour while you hold a coin.</p><p>This page only shows what was found.</p></More>}>Comparison</Heading>
      <KeyValues rows={[
        ['Last finished', compared_at === null ? 'Never' : `${ukWhen(compared_at, as_of)} UK`],
        ...(failed_at === null ? [] : [['Last try', `Failed, ${ukWhen(failed_at, as_of).replace('Today', 'today')} UK`, 'c-coral'] as const]),
      ]} />
      <LinkRow to="/agents" icon="agents" label="Go to Agents" look="wide" />
    </>
  );
};

export const Reconciliation = () => (
  <Screen<Data> id="39-reconciliation" path="/api/reconciliation" back={{ label: 'Risk dashboard', to: '/risk' }} title={{ text: 'Reconciliation' }} loading={<Skeleton blocks={[[20, 13], [24, 16], [31, 9], [51, 24, 'wide']]} />}>
    {data => <Ready data={data} />}
  </Screen>
);
