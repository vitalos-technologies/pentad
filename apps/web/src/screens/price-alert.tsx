import { useCallback, useId, useState } from 'react';
import type { Alert, Alerts as Data } from '@pentad/shared/schemas';
import { formatDecimal, parseDecimal } from '@pentad/core/decimal';
import { price, signedPct } from '@pentad/core/format';
import { refresh } from '../api.ts';
import { useChange } from '../change.ts';
import { Action, Reason } from '../components/action.tsx';
import { Icon } from '../components/icon.tsx';
import { OnePrice } from '../components/last-price.tsx';
import { Heading, LinkRow, Logo, Pick } from '../components/parts.tsx';
import { Screen, Skeleton } from '../components/screen.tsx';
import { More, Short } from '../components/short.tsx';
import { usePhone } from '../push.ts';
import { go, Link } from '../router.tsx';
import { apiPath, assetPath } from '../routes.ts';

type Draft = Omit<Alert, 'id' | 'symbol'>;
const FREQUENCY = { once: 'Once', daily: 'Daily', always: 'Always' } as const;
const DIRECTION = { above: 'Rises above', below: 'Falls below' } as const;

/** The nearest price the name can trade at, and never nothing. */
const onStep = (units: bigint, step: bigint): bigint => { const n = (units + step / 2n) / step; return (n < 1n ? 1n : n) * step; };
const fixed = (units: bigint): string => { const [whole, part = ''] = formatDecimal(units).split('.'); return `${whole!}.${part.padEnd(2, '0')}`; };
const typed = (text: string): bigint | null => { try { const v = parseDecimal(text.trim(), 'round'); return v > 0n ? v : null; } catch { return null; } };

/** Recent prices with the target as a dashed line. */
const Chart = ({ symbol, series, target, label }: { symbol: string; series: readonly string[]; target: number; label: string }) => {
  const id = useId();
  const W = 362, H = 87, end = W - 34, v = series.map(Number);
  const max = Math.max(...v, target), min = Math.min(...v, target), y = (p: number): number => 9 + ((max - p) / (max - min || 1)) * 53;
  const d = v.map((p, k) => `${k ? 'L' : 'M'}${((k / Math.max(1, v.length - 1)) * end).toFixed(1)} ${y(p).toFixed(1)}`).join(' ');
  return (
    <Link className="alert-chart" to={assetPath(symbol, '/chart')} aria-label="Advanced chart">
      <svg className="area" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label}>
        <defs><linearGradient id={id} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="var(--mint)" stopOpacity=".28" /><stop offset="1" stopColor="var(--mint)" stopOpacity="0" /></linearGradient></defs>
        <line x1="0" x2={W - 22} y1={y(target)} y2={y(target)} stroke="var(--amber)" strokeWidth="1.4" strokeDasharray="5 4" />
        {v.length > 1 && <><path d={`${d} L${end} ${H} L0 ${H} Z`} fill={`url(#${id})`} /><path d={d} fill="none" stroke="var(--mint)" strokeWidth="2" strokeLinejoin="round" /><circle cx={end} cy={y(v.at(-1)!)} r="3" fill="var(--bg)" stroke="var(--mint)" strokeWidth="2" /></>}
        <svg x={W - 18} y={y(target) - 8} width="16" height="16" overflow="visible" className="c-amber"><Icon name="bell" size={16} /></svg>
      </svg>
    </Link>
  );
};

const Existing = ({ alert, offline }: { alert: Alert; offline: boolean }) => {
  const { change, busy, problem } = useChange(refresh);
  return (
    <>
      <div className="set-row"><Icon name="bell" size={22} /><b>{`${DIRECTION[alert.direction]} ${price(alert.target)}`}</b><span className="muted">{FREQUENCY[alert.frequency]}</span><button type="button" className="set-val c-coral" disabled={busy || offline} aria-busy={busy || undefined} onClick={() => void change(apiPath('alerts', alert.id), { method: 'DELETE' })}>Remove</button></div>
      <Reason offline={false} problem={problem} />
    </>
  );
};

const Ident = ({ data, form }: { data: Data; form?: NonNullable<Data['form']> }) => <div className="ident alert-ident"><Logo symbol={data.symbol} mark={data.logo} size={36} /><div className="ident-main"><div className="ident-name">{data.name}</div><div className="sub">{data.symbol}</div></div>{form && <div className="row-num"><b className="alert-price">{price(form.price)}</b><OnePrice row={form} asOf={data.as_of} /></div>}</div>;
const AlertsSet = ({ data, offline }: { data: Data; offline: boolean }) => data.alerts.length > 0 && <div className="card settings wide" aria-label="Alerts set">{data.alerts.map(a => <Existing key={a.id} alert={a} offline={offline} />)}</div>;

const AllAlerts = () => <LinkRow to="/alerts" icon="bell" label="All price alerts" />;

/** What was set can be removed; a new one cannot be set. */
const Closed = ({ data, offline }: { data: Data; offline: boolean }) => (
  <>
    <Ident data={data} />
    <AlertsSet data={data} offline={offline} />
    {data.covered ? <Short line="No price now, so no new alert." /> : <Short line="No new alert: it has left the list." more={<p>Pentad no longer follows this one. The alerts you already have for it still tell you until you remove them.</p>} />}
    <AllAlerts />
  </>
);

/** Without a form no new alert can be set, and why is in the answer. One that a phone saved before it said so cannot be drawn, and claims nothing. */
const Screened = ({ data, offline }: { data: Data; offline: boolean }) => {
  if ((data as Partial<Data>).form === undefined) throw new Error('an answer from before the form stood by itself');
  return data.form ? <Ready data={data} form={data.form} offline={offline} /> : <Closed data={data} offline={offline} />;
};

const Ready = ({ data, form, offline }: { data: Data; form: NonNullable<Data['form']>; offline: boolean }) => {
  const [draft, set] = useState<Draft>(form.suggested);
  const [text, setText] = useState<string | null>(null);
  const { change, busy, problem } = useChange(useCallback(() => go('/notifications'), []));
  const { symbol } = data;
  const phone = usePhone(data.sample), device = useChange(useCallback(() => { /* the alert itself follows */ }, []));
  const [asked, setAsked] = useState<{ busy: boolean; problem: string | null }>({ busy: false, problem: null });
  /** An alert that should reach the phone first makes sure it can (ALR-002). */
  const create = async (): Promise<void> => {
    if (draft.push && !data.sample) {
      setAsked({ busy: true, problem: null });
      const got = await phone.join();
      const stored = got !== null && typeof got !== 'string' ? await device.change('/api/push/subscribe', { body: { ...got, alerts_only: true } }) : null;
      if (got !== null && typeof got !== 'string') phone.settle(got, stored?.ok === true);
      const why = typeof got === 'string' ? got : stored && !stored.ok ? stored.message : null;
      setAsked({ busy: false, problem: why && `${why} The alert was not created.` });
      if (why) return;
    }
    await change('/api/alerts', { body: { symbol, ...draft } });
  };
  const last = parseDecimal(form.price), step = parseDecimal(form.price_step), target = parseDecimal(draft.target);
  const aim = (units: bigint, more: Partial<Draft> = {}): void => set({ ...draft, ...more, target: fixed(onStep(units, step)) });
  /** Turned round, the target stays as far from the price, on the other side. */
  const turn = (direction: Draft['direction']): void => { if (direction !== draft.direction) aim(2n * last - target, { direction }); };
  const keep = (): void => { const v = text === null ? null : typed(text); if (v !== null) aim(v); setText(null); };
  const away = target - last;
  const wrong = draft.direction === 'above' ? away <= 0n : away >= 0n;
  const size = away < 0n ? -away : away, bps = (size * 10_000n + last / 2n) / last;
  return (
    <>
      <Ident data={data} form={form} />
      <AlertsSet data={data} offline={offline} />
      <div className="card alertcard wide">
        <div className="seg2" role="group" aria-label="Direction">{(['above', 'below'] as const).map(d => <button key={d} type="button" className={d === draft.direction ? 'on' : ''} aria-pressed={d === draft.direction} onClick={() => turn(d)}>{DIRECTION[d]}</button>)}</div>
        <div className="target-label">Target price</div>
        <div className="target">
          <button type="button" className="hit" aria-label="Lower" onClick={() => aim(target - step)}><Icon name="circle-minus" size={30} weight={1.6} /></button>
          {text === null ? <button type="button" className="target-price" aria-label={`Target ${price(draft.target)}. Change it`} onClick={() => setText(draft.target)}><b>{price(draft.target)}</b></button>
            : <input className="target-price" aria-label="Target price" inputMode="decimal" enterKeyHint="done" autoFocus value={text} onChange={e => setText(e.target.value)} onBlur={keep} onKeyDown={e => { if (e.key === 'Enter') keep(); if (e.key === 'Escape') setText(null); }} />}
          <button type="button" className="hit" aria-label="Higher" onClick={() => aim(target + step)}><Icon name="circle-plus" size={30} weight={1.6} /></button>
        </div>
        {wrong ? <div className="target-diff c-coral" role="alert">{`${symbol} is already ${draft.direction} ${price(draft.target)}.`}</div>
          : <div className={`target-diff ${away > 0n ? 'c-mint' : 'c-coral down'}`}><Icon name="arrow-up-right" weight={2.2} /><b>{`${signedPct(away < 0n ? -bps : bps, 2)} from last price`}</b></div>}
        <Chart symbol={symbol} series={form.series} target={Number(draft.target)} label={`${data.name}: last price ${price(form.price)}, target ${price(draft.target)}.`} />
      </div>
      <Heading beside={<More about="this alert"><p>When the price gets there, Pentad tells you. It only sends a notification. It won&rsquo;t place an order.</p></More>}>Delivery</Heading>
      <div className="card settings wide">
        <div className="set-row"><Icon name="calendar" size={22} /><b>Frequency</b><Pick label="Frequency" options={FREQUENCY} value={draft.frequency} onChange={frequency => set({ ...draft, frequency })} look="set-val" /></div>
        <div className="set-row"><Icon name="bell" size={22} /><b id="push">Push notification</b><button type="button" className="toggle" role="switch" aria-checked={draft.push} aria-labelledby="push" onClick={() => set({ ...draft, push: !draft.push })}><i /></button></div>
      </div>
      <Action look="primary" busy={busy || asked.busy} off={wrong || (draft.push && !phone.ready)} offline={offline} problem={asked.problem ?? problem} onClick={() => void create()}><Icon name="bell-plus" size={22} />Create alert</Action>
      <AllAlerts />
    </>
  );
};

export const PriceAlert = ({ symbol }: { symbol: string }) => (
  <Screen<Data> id="11-price-alert" prices={() => [symbol]} about={d => d.alerts.map(a => a.id)} path={`/api/alerts?symbol=${encodeURIComponent(symbol)}`} back={{ label: symbol, to: assetPath(symbol) }} title={{ text: 'Price alert', look: 'compact' }} missing="Pentad does not cover this stock or coin." loading={<Skeleton blocks={[[37, 13], [258, 12, 'wide'], [23, 17], [88, 9, 'wide'], [18, 12], [44, 17], [44, 12]]} />} without={<p className="plain"><Link className="c-lime" to="/discover">Open Discover</Link></p>}>
    {(data, offline) => <Screened data={data} offline={offline} />}
  </Screen>
);
