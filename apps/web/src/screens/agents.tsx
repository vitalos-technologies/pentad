import { useCallback, useEffect, useState } from 'react';
import type { Agents as Data, PushState, SwitchChange, Switched } from '@pentad/shared/schemas';
import { money, plainPct, ukDay, ukWhen } from '@pentad/core/format';
import { refresh } from '../api.ts';
import { useChange, useSwitch } from '../change.ts';
import { Action, Confirm, Reason } from '../components/action.tsx';
import { Icon } from '../components/icon.tsx';
import { DifferenceCard } from '../components/differences.tsx';
import { NewListCard } from '../components/new-list.tsx';
import { PasskeyCard } from '../components/passkeys.tsx';
import { Sending, STOP, StopAll } from '../components/stop.tsx';
import { AgentIcon, AGENTS, Heading, KeyValues, type Agent } from '../components/parts.tsx';
import { Screen, Skeleton } from '../components/screen.tsx';
import { More, Short } from '../components/short.tsx';
import { useResume } from '../passkey.ts';
import { usePhone } from '../push.ts';
import { Link, showPart } from '../router.tsx';
import { assetPath, proposalPath } from '../routes.ts';

const LIST: readonly (readonly [agent: Agent, note: (d: Data) => string, kind: 'AI' | 'Code', to: (d: Data) => string])[] = [
  ['fundamentals', d => (d.filings_only ? 'Earnings and company filings' : 'Earnings, analyst changes and news'), 'AI', () => '/news'],
  ['sentiment', d => (d.x_on ? 'X posts, bull and bear cases' : d.news_on ? 'News, bull and bear cases' : 'Not in use: no news source on your list'), 'AI', () => '/runs/latest'],
  ['technicals', () => 'Price vs rising 200-day average', 'Code', d => (d.chart_symbol ? assetPath(d.chart_symbol, '/chart') : '/discover')],
  ['manager', () => 'Buy, hold or sell with position size', 'AI', () => '/proposals'],
  ['risk', () => 'Caps, stops and kill switch', 'Code', d => (d.blocked_id ? proposalPath(d.blocked_id, 'risk') : '/proposals')],
];

const CAUSES: Record<NonNullable<Data['switch']['cause']>, string> = {
  owner: 'You stopped it', reconciliation: 'The account did not match Alpaca', broker: 'Alpaca rejected two orders in a row', overspend: 'An order cost more than its maximum', no_stop: 'A position had no working stop-loss', journal: "Pentad's records did not add up",
};
/** What is watched, in words that fit after "Not normal: " (OPS-002). */
const PARTS: Record<Data['not_normal'][number], string> = {
  run: 'the daily run', quality: 'prices were missing in the last run', orders: 'an order without an answer', round: 'the check of your orders', stops: 'a stop-loss', reconciliation: 'the comparison with Alpaca',
  providers: 'a data provider', spend: 'what the AI cost on the last evening', journal: "Pentad's records", backups: 'the daily copy of the database', live_version: 'the check of the app from outside', money: 'the amounts on the screens', watchdog: 'Pentad is not watching itself',
};
/** The worst first: that one is said without a tap. */
const WORST: readonly Data['not_normal'][number][] = ['stops', 'reconciliation', 'orders', 'money', 'journal', 'round', 'run', 'quality', 'watchdog', 'live_version', 'providers', 'backups', 'spend'];
const resume = (paper: boolean): { title: string; body: string; yes: string; no: string } => ({ title: 'Resume trading?', body: `Pentad can propose and send ${paper ? 'paper ' : ''}orders again.`, yes: 'Resume', no: 'Stay stopped' });

const Ready = ({ data, offline }: { data: Data; offline: boolean }) => {
  useEffect(() => showPart(), []); // "/agents#stop" from the menu, and what "Get started" leads to
  // What a change answered holds until a newer answer from the Worker comes.
  const [turned, setTurned] = useState<{ since: string; to: Data['switch'] } | null>(null);
  const [late, setLate] = useState(false);
  const now = turned?.since === data.as_of ? turned.to : data.switch;
  /** The question is the one that was tapped for. A stop that comes while it is open must not turn "Stop" into "Resume" under the finger. */
  const [asking, ask] = useState<'stop' | 'resume' | null>(null);
  const [stored, setStored] = useState<{ since: string; on: boolean } | null>(null);
  const alerts = stored?.since === data.as_of ? stored.on : data.device.proposal_alerts;
  const [how, showHow] = useState(false);
  const trading = useSwitch(useCallback((r: Switched) => { setLate(!r.done); setTurned({ since: data.as_of, to: r.switch }); refresh(); }, [data.as_of]), refresh);
  const { change: turn, clear } = trading;
  const odd = [...data.not_normal].sort((a, b) => WORST.indexOf(a) - WORST.indexOf(b));
  const resuming = useResume(data.sample, useCallback(body => turn('/api/switch', { body }), [turn]));
  const push = useChange(useCallback((r: PushState) => { setStored({ since: data.as_of, on: r.proposal_alerts }); refresh(); }, [data.as_of]));
  const phone = usePhone(data.sample);
  const [asked, setAsked] = useState<{ busy: boolean; problem: string | null }>({ busy: false, problem: null });
  const alertsOn = async (): Promise<void> => {
    setAsked({ busy: true, problem: null });
    const got = await phone.join();
    setAsked({ busy: false, problem: typeof got === 'string' ? got : null });
    if (typeof got === 'string') return;
    const sent = await push.change('/api/push/subscribe', got ? { body: got } : {});
    if (got) phone.settle(got, sent.ok);
  };
  const alertsOff = (): void => { setAsked({ busy: false, problem: null }); void push.change('/api/push/subscribe', { method: 'DELETE' }); };
  const alertsBusy = push.busy || asked.busy || offline;
  const close = useCallback(() => ask(null), []);
  const paper = data.mode === 'paper';
  // With nothing to watch Alpaca is not asked every minute. Then "Connected" alone would say more than is known.
  const { connected, answered_at: last } = data.broker;
  const answered = last !== null && (!connected || Date.parse(data.as_of) - Date.parse(last) > 10 * 60_000) ? `Last answered ${ukWhen(last, data.as_of).replace('Today', 'today')} UK` : null;
  const installed = data.device.installed ?? window.matchMedia('(display-mode: standalone)').matches;
  return (
    <>
      {now.on && (
        <section className="card stopped" role="status">
          <h2>Trading is stopped</h2>
          <p className="sub">{[now.cause && CAUSES[now.cause], now.at && ukWhen(now.at, data.as_of).replace('Today, ', 'at ')].filter(Boolean).join(' ')}</p>
          <Action look="primary" busy={resuming.busy} offline={offline} problem={resuming.problem ?? trading.problem ?? (late ? 'There is a newer stop, so trading is still stopped.' : null)} onClick={() => ask('resume')}>Resume trading</Action><Sending busy={trading.busy} />
          {resuming.touching && <p className="foot" role="status">Use your passkey.</p>}
        </section>
      )}
      {now.on && now.cause === 'reconciliation' && !data.sample && <DifferenceCard />}
      {data.buys_stopped && (
        <section className="card stopped">
          <Short as="h2" line="Buys are stopped" more={<p>{`The ${plainPct(BigInt(data.limits.daily_loss_bps))} daily loss limit was reached. You can still sell. Buying starts again when ${ukDay(`${data.buys_stopped}T12:00:00Z`) === ukDay(data.as_of) ? "tomorrow's" : "tonight's"} evening run has finished.`}</p>} />
          <p className="sub" role="status">Daily loss limit reached</p>
        </section>
      )}
      {!data.sample && <NewListCard />}
      {odd.length > 0 && <Short look="c-amber" role="status" line={`Not normal: ${PARTS[odd[0]!]}${odd.length > 1 ? `, and ${odd.length - 1} more` : ''}`} more={odd.length > 1 && <ul>{odd.map(n => <li key={n}>{`${PARTS[n].charAt(0).toUpperCase()}${PARTS[n].slice(1)}`}</li>)}</ul>} />}
      <div className="card aglist">
        {LIST.map(([agent, , kind, to]) => (
          <Link key={agent} className="ag-row" to={to(data)}><AgentIcon agent={agent} size={28} /><div className="row-main"><div className="ag-title">{AGENTS[agent].name}</div>{agent === 'sentiment' && !data.x_on && !data.news_on && <div className="sub">Not in use</div>}</div><span className={`kind ${kind.toLowerCase()}`}>{kind}</span></Link>
        ))}
      </div>
      <Heading beside={<More about="the broker"><p>{`US stocks and crypto.${answered ? ` ${answered}.` : ''}${data.live_locked ? ' Live trading needs your approval after the paper trial.' : ''}`}</p></More>}>Broker</Heading>
      <div className="card broker">
        <Link className="broker-top" to="/portfolio"><span className="logo alpaca"><Icon name="alpaca" size={24} /></span><div className="row-main"><div className="ag-title">Alpaca</div>{(!data.broker.connected || answered) && <div className="sub">{data.broker.connected ? answered : data.broker.reason}</div>}</div>{data.broker.connected ? <span className="c-mint conn"><Icon name="circle-check" /><b>Connected</b></span> : <span className="c-coral conn"><Icon name="circle-x" /><b>Not connected</b></span>}</Link>
        {data.broker.set_up && !data.broker.connected && <button type="button" className="btn outline block" onClick={refresh}>Try again</button>}
        <div className="seg2 flat"><span className={paper ? 'on' : ''}>Paper</span><span className={paper ? '' : 'on'}>{data.live_locked && <Icon name="lock" size={16} />}{data.live_locked ? 'Live locked' : 'Live'}</span></div>
      </div>
      <Heading>Risk limits</Heading>
      <KeyValues rows={[
        ['Maximum position', plainPct(BigInt(data.limits.max_position_bps))], ['Daily loss limit', plainPct(BigInt(data.limits.daily_loss_bps))],
        [data.x_on ? 'X data budget' : 'AI budget', `${money(BigInt(data.limits.daily_budget_cents)).replace(/\.00$/, '')}/day`],
      ]} />
      <div className="card settings">
        <div className="set-row"><Icon name="smartphone" size={22} /><b>Home screen</b>{installed ? <span className="set-val c-mint"><Icon name="check" size={18} weight={2.6} />Installed</span> : <button type="button" className="set-val c-lime" aria-expanded={how} onClick={() => showHow(!how)}>How to install</button>}</div>
        {how && <p className="sub how">On an iPhone: Share, then Add to Home Screen. On Android: the browser menu, then Install app.</p>}
        <div className="set-row"><Icon name="bell" size={22} /><b id="alerts">Proposal alerts</b><button type="button" className="toggle" role="switch" aria-checked={alerts} aria-labelledby="alerts" disabled={alertsBusy || (!alerts && !phone.ready)} aria-busy={push.busy || asked.busy || undefined} onClick={() => { if (alerts) alertsOff(); else void alertsOn(); }}><i /></button></div>
        {alerts && phone.here === false && <div className="set-row"><span className="sub">Not on this phone</span><button type="button" className="set-val c-lime" disabled={alertsBusy} aria-busy={push.busy || asked.busy || undefined} onClick={() => void alertsOn()}>Turn on here</button></div>}
      </div>
      <Reason offline={false} problem={asked.problem ?? push.problem} />
      <i id="stop" />
      {now.on ? <button type="button" className="btn danger block" disabled><Icon name="octagon" size={22} />Trading is stopped</button>
        : <><Action look="danger" busy={false} offline={offline} problem={trading.problem} onClick={() => ask('stop')}><Icon name="octagon" size={22} />Stop all trading</Action><Sending busy={trading.busy} /></>}
      <i id="passkeys" />
      <PasskeyCard />
      {asking && <Confirm ask={asking === 'resume' ? resume(paper) : STOP} onNo={close} onYes={() => { close(); if (asking === 'resume') { if (!now.event) { refresh(); return; } clear(); setLate(false); void resuming.resume(now.event); } else void turn('/api/switch', { body: { state: 'on' } satisfies SwitchChange }); }} />}
    </>
  );
};

/** What is overdue turns "not normal" by the clock alone, and the watchdog looks every five minutes. */
const OVERDUE_MS = 5 * 60_000;
export const Agents = () => (
  <Screen<Data> id="13-agents" until={d => new Date(Date.parse(d.as_of) + OVERDUE_MS).toISOString()} about={d => (d.switch.on ? d.switch.event : null)} path="/api/agents" without={<><StopAll /><PasskeyCard /></>} title={{ text: 'Agents', look: 'tab', more: d => <ul>{LIST.map(([agent, note]) => <li key={agent}><b>{AGENTS[agent].name}</b>{` ${note(d)}`}</li>)}</ul>, sub: d => `Daily at ${d.run_time} UK · After US close`, subTo: '/runs/latest' }} loading={<Skeleton blocks={[[230, 11], [24, 9], [109, 6], [24, 9], [81, 6], [67, 11], [42, 15]]} />}>
    {(data, offline) => <Ready data={data} offline={offline} />}
  </Screen>
);
