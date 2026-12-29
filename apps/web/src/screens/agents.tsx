import { useCallback, useState } from 'react';
import type { Agents as Data, PushState, Switched } from '@pentad/shared/schemas';
import { money, plainPct, ukWhen } from '@pentad/core/format';
import { refresh } from '../api.ts';
import { useChange, useSwitch } from '../change.ts';
import { Action, Confirm, Reason } from '../components/action.tsx';
import { Icon } from '../components/icon.tsx';
import { AgentIcon, AGENTS, Heading, KeyValues, type Agent } from '../components/parts.tsx';
import { Screen, Skeleton } from '../components/screen.tsx';
import { Link } from '../router.tsx';

const LIST: readonly (readonly [agent: Agent, note: (d: Data) => string, kind: 'AI' | 'Code', to: (d: Data) => string])[] = [
  ['fundamentals', () => 'Earnings, analyst changes and news', 'AI', () => '/news'],
  ['sentiment', d => (d.x_on ? 'X posts, bull and bear cases' : 'News, bull and bear cases'), 'AI', () => '/runs/latest'],
  ['technicals', () => 'Price vs rising 200-day average', 'Code', d => (d.chart_symbol ? `/asset/${d.chart_symbol}/chart` : '/discover')],
  ['manager', () => 'Buy, hold or sell with position size', 'AI', () => '/proposals'],
  ['risk', () => 'Caps, stops and kill switch', 'Code', d => (d.blocked_id ? `/proposals/${d.blocked_id}/risk` : '/proposals')],
];

const CAUSES: Record<NonNullable<Data['switch']['cause']>, string> = {
  owner: 'You stopped it', daily_loss: 'Daily loss limit reached', reconciliation: 'A position did not match Alpaca', broker: 'Alpaca rejected two orders in a row', overspend: 'An order cost more than its maximum', no_stop: 'A position had no working stop-loss',
};
const STOP = { title: 'Stop all trading?', body: 'Open orders are cancelled and nothing new is sent. Stop-losses stay in place. Nothing is sold.', yes: 'Stop trading', no: 'Keep trading', danger: true };
const resume = (paper: boolean): { title: string; body: string; yes: string; no: string } => ({ title: 'Resume trading?', body: `Pentad can propose and send ${paper ? 'paper ' : ''}orders again.`, yes: 'Resume', no: 'Stay stopped' });

const Ready = ({ data, offline }: { data: Data; offline: boolean }) => {
  // What a change answered holds until a newer answer from the Worker comes.
  const [turned, setTurned] = useState<{ since: string; to: Data['switch'] } | null>(null);
  const now = turned?.since === data.as_of ? turned.to : data.switch;
  const [asking, ask] = useState(false);
  const [stored, setStored] = useState<{ since: string; on: boolean } | null>(null);
  const alerts = stored?.since === data.as_of ? stored.on : data.device.proposal_alerts;
  const [how, showHow] = useState(false);
  const trading = useSwitch(useCallback((r: Switched) => { setTurned({ since: data.as_of, to: r.switch }); refresh(); }, [data.as_of]), refresh);
  const push = useChange(useCallback((r: PushState) => setStored({ since: data.as_of, on: r.proposal_alerts }), [data.as_of]));
  const close = useCallback(() => ask(false), []);
  const paper = data.mode === 'paper';
  const installed = data.device.installed ?? window.matchMedia('(display-mode: standalone)').matches;
  return (
    <>
      {now.on && (
        <section className="card stopped" role="status">
          <h2>Trading is stopped</h2>
          <p className="sub">{[now.cause && CAUSES[now.cause], now.at && ukWhen(now.at, data.as_of).replace('Today, ', 'at ')].filter(Boolean).join(' ')}</p>
          <Action look="primary" busy={false} offline={offline} problem={trading.problem} onClick={() => ask(true)}>Resume trading</Action><Sending busy={trading.busy} />
        </section>
      )}
      <div className="card aglist">
        {LIST.map(([agent, note, kind, to]) => (
          <Link key={agent} className="ag-row" to={to(data)}><AgentIcon agent={agent} size={28} /><div className="row-main"><div className="ag-title">{AGENTS[agent].name}</div><div className="sub">{note(data)}</div></div><span className={`kind ${kind.toLowerCase()}`}>{kind}</span></Link>
        ))}
      </div>
      <Heading>Broker</Heading>
      <div className="card broker">
        <Link className="broker-top" to="/portfolio"><span className="logo alpaca"><Icon name="alpaca" size={24} /></span><div className="row-main"><div className="ag-title">Alpaca</div><div className="sub">{data.broker.connected ? 'US stocks & crypto' : data.broker.reason}</div></div>{data.broker.connected ? <span className="c-mint conn"><Icon name="circle-check" /><b>Connected</b></span> : <span className="c-coral conn"><Icon name="circle-x" /><b>Not connected</b></span>}</Link>
        {!data.broker.connected && <button type="button" className="btn outline block" onClick={refresh}>Try again</button>}
        <div className="seg2 flat"><span className={paper ? 'on' : ''}>Paper</span><span className={paper ? '' : 'on'}>{data.live_locked && <Icon name="lock" size={16} />}{data.live_locked ? 'Live locked' : 'Live'}</span></div>
        {data.live_locked && <p className="cta-sub">Live trading needs your approval after the paper trial.</p>}
      </div>
      <Heading>Risk limits</Heading>
      <KeyValues rows={[
        ['Maximum position', plainPct(BigInt(data.limits.max_position_bps))], ['Daily loss limit', plainPct(BigInt(data.limits.daily_loss_bps))],
        [data.x_on ? 'X data budget' : 'AI budget', `${money(BigInt(data.limits.daily_budget_cents)).replace(/\.00$/, '')}/day`],
      ]} />
      <div className="card settings">
        <div className="set-row"><Icon name="smartphone" size={22} /><b>Home screen</b>{installed ? <span className="set-val c-mint"><Icon name="check" size={18} weight={2.6} />Installed</span> : <button type="button" className="set-val c-lime" aria-expanded={how} onClick={() => showHow(!how)}>How to install</button>}</div>
        {how && <p className="sub how">On an iPhone: Share, then Add to Home Screen. On Android: the browser menu, then Install app.</p>}
        <div className="set-row"><Icon name="bell" size={22} /><b id="alerts">Proposal alerts</b><button type="button" className="toggle" role="switch" aria-checked={alerts} aria-labelledby="alerts" disabled={push.busy || offline} onClick={() => void push.change('/api/push/subscribe', { method: alerts ? 'DELETE' : 'POST' })}><i /></button></div>
      </div>
      <Reason offline={false} problem={push.problem} />
      {now.on ? <button type="button" className="btn danger block" disabled><Icon name="octagon" size={22} />Trading is stopped</button>
        : <><Action look="danger" busy={false} offline={offline} problem={trading.problem} onClick={() => ask(true)}><Icon name="octagon" size={22} />Stop all trading</Action><Sending busy={trading.busy} /></>}
      {asking && <Confirm ask={now.on ? resume(paper) : STOP} onNo={close} onYes={() => { close(); void trading.change('/api/switch', { body: { state: now.on ? 'off' : 'on' } }); }} />}
    </>
  );
};

const nothing = (): void => { /* this screen's own read has failed: there is nothing to look at again */ };
/** Under the switch's button while its answer is on the way. The button itself always works. */
const Sending = ({ busy }: { busy: boolean }) => busy && <p className="foot" role="status">Sending. You can tap again.</p>;

/** The way to stop trading when this screen's own answer did not come, which is when it may be needed most. The state is not known here, so it never offers to resume. */
const StopWithout = () => {
  const [asking, ask] = useState(false);
  const [stopped, setStopped] = useState(false);
  const { change, busy, problem } = useSwitch(useCallback((r: Switched) => setStopped(r.switch.on), []), nothing);
  const close = useCallback(() => ask(false), []);
  if (stopped) return <p className="strongline" role="status">Trading is stopped</p>;
  return (
    <>
      <Action look="danger" busy={false} offline={false} problem={problem} onClick={() => ask(true)}><Icon name="octagon" size={22} />Stop all trading</Action><Sending busy={busy} />
      {asking && <Confirm ask={STOP} onNo={close} onYes={() => { close(); void change('/api/switch', { body: { state: 'on' } }); }} />}
    </>
  );
};

export const Agents = () => (
  <Screen<Data> id="13-agents" path="/api/agents" without={<StopWithout />} title={{ text: 'Agents', look: 'tab', sub: d => `Daily at ${d.run_time} UK · After US close` }} loading={<Skeleton blocks={[[230, 11], [24, 9], [109, 6], [24, 9], [81, 6], [67, 11], [42, 15]]} />}>
    {(data, offline) => <Ready data={data} offline={offline} />}
  </Screen>
);
