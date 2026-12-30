import type { BrokerPage } from '@pentad/shared/schemas';
import { ukWhen } from '@pentad/core/format';
import { Heading, KeyValues, LinkRow } from '../components/parts.tsx';
import { Screen, Skeleton } from '../components/screen.tsx';
import { useAmount } from '../hidden.ts';

/** What it is and what follows from it. */
const STATES: Record<BrokerPage['state'], readonly [title: string, text: string]> = {
  ok: ['Alpaca answers', 'The account is set as Pentad needs it.'], not_set_up: ['Alpaca is not connected', 'Research goes on. No order can be placed until it is.'],
  late: ['Pentad is not watching your orders', 'Alpaca answers, but the check of every minute has not worked for 10 minutes. Stop-losses at Alpaca stay in place.'], no_answer: ['Alpaca did not answer', 'Pentad asks again by itself. Stop-losses at Alpaca stay in place.'],
  keys_refused: ['Alpaca refused the keys', 'No order goes out until there are new ones. Stop-losses at Alpaca stay in place.'], blocked: ['Alpaca has blocked the account', 'No order goes out, not even a stop-loss. Look in Alpaca\u2019s own app.'],
  wrong_kind: ['The account is of the wrong kind', 'It is not the kind that Pentad is set to trade in, so Pentad does nothing with it.'], not_safe: ['The account may sell short or borrow', 'Buying waits. Stop-losses and sales go on. Change it back in Alpaca\u2019s own app.'],
};
const COMPARED: Record<BrokerPage['compared']['state'], string> = { match: 'Everything matched', apart: 'Differences found', accepted: 'You accepted its figures', never: 'Not compared yet' };
const NOT_KNOWN = 'Not known';
const word = (allowed: boolean | null | undefined): string => (allowed == null ? NOT_KNOWN : allowed ? 'Allowed' : 'Not allowed');

const Ready = ({ data: { mode, state, answered_at, live_locked, allows, buying_power_cents: power, compared, as_of } }: { data: BrokerPage }) => {
  const amount = useAmount(), [title, text] = STATES[state], when = (at: string | null, never: string): string => (at === null ? never : `${ukWhen(at, as_of)} UK`);
  return (
    <>
      <p className="strongline" role="status">{title}</p><p className="plain">{text}</p>
      <Heading>Connection</Heading>
      <KeyValues rows={[['Account', mode === 'paper' ? 'Alpaca paper' : 'Alpaca live'], ['Last good answer', when(answered_at, 'None')], ['Live trading', live_locked ? 'Locked' : 'Not locked']]} />
      <Heading>What the account allows</Heading>
      <KeyValues rows={[['Trading', word(allows?.trading)], ['Parts of a share', word(allows?.fractions)], ['Selling short', word(allows?.shorting)], ['Borrowing', word(allows?.borrowing)]]} />
      <Heading>Buying power</Heading>
      <KeyValues rows={[['Free for buys', power === null ? NOT_KNOWN : amount(power)]]} />
      <Heading>Last comparison</Heading>
      <KeyValues rows={[['Result', COMPARED[compared.state]], ['Finished', when(compared.compared_at, 'Never')], ...(compared.failed_at === null ? [] : [['Last try', `Failed, ${ukWhen(compared.failed_at, as_of).replace('Today', 'today')} UK`, 'c-coral'] as const])]} />
      <LinkRow to="/reconciliation" icon="arrow-left-right" label="Reconciliation" look="wide" /><LinkRow to="/cash" icon="wallet" label="Cash ledger" look="wide" />
      <p className="plain">{'The account\u2019s number and its keys are never shown here. That you are signed in to Pentad says nothing about Alpaca.'}</p>
    </>
  );
};

export const BrokerAccount = () => (
  <Screen<BrokerPage> id="44-broker-and-account" path="/api/broker" back={{ label: 'Menu', to: '/menu' }} title={{ text: 'Broker and account' }} loading={<Skeleton blocks={[[22, 13], [18, 12], [24, 20], [88, 9], [24, 20], [116, 9], [24, 20], [32, 9], [24, 20], [60, 9], [44, 12, 'wide'], [44, 14, 'wide'], [54, 38]]} />}>
    {data => <Ready data={data} />}
  </Screen>
);
