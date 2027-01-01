import { useState } from 'react';
import type { Agents as Data } from '@pentad/shared/schemas';
import { money, plainPct } from '@pentad/core/format';
import { Action, Confirm } from '../components/action.tsx';
import { KeyValues } from '../components/parts.tsx';
import { Screen, Skeleton } from '../components/screen.tsx';
import { More } from '../components/short.tsx';

type Name = 'position' | 'loss' | 'budget';
/** What a tap can choose between. The Worker holds the same ends, and refuses anything beyond them (ADR-033). In basis points and cents. */
const LIMITS: readonly { name: Name; label: string; about: string; from: number; to: number; step: number; unit: '%' | '$' }[] = [
  { name: 'position', label: 'Maximum position', about: 'The most that one stock or coin may be of the portfolio. The agents propose 2% to 5% at a time.', from: 200, to: 2000, step: 100, unit: '%' },
  { name: 'loss', label: 'Daily loss limit', about: 'When the portfolio is down this much in a day, buying stops until the next day\u2019s evening run is over.', from: 50, to: 500, step: 50, unit: '%' },
  { name: 'budget', label: 'AI budget', about: 'The most that the agents may cost in a day. A month never costs more than $200.', from: 100, to: 1500, step: 100, unit: '$' },
];
const said = (v: number, unit: '%' | '$'): string => (unit === '%' ? plainPct(BigInt(v)) : money(BigInt(v)).replace('.00', ''));

const Ready = ({ data, offline }: { data: Data; offline: boolean }) => {
  const now: Record<Name, number> = { position: data.limits.max_position_bps, loss: data.limits.daily_loss_bps, budget: data.limits.daily_budget_cents };
  const [draft, set] = useState(now), [asking, ask] = useState(false), [problem, tell] = useState<string | null>(null);
  const changed = LIMITS.filter(l => draft[l.name] !== now[l.name]), raised = changed.some(l => draft[l.name] > now[l.name]);
  const list = changed.map(l => `${l.label}: ${said(now[l.name], l.unit)} to ${said(draft[l.name], l.unit)}.`).join(' ');
  return (
    <>
      {LIMITS.map(l => {
        const v = draft[l.name];
        return (
          <section className="card limit" key={l.name}>
            <div className="limit-top"><b id={`limit-${l.name}`}>{l.label}</b><More about={l.label}><p>{l.about}</p></More><span className={v === now[l.name] ? '' : 'c-lime'}>{said(v, l.unit)}{l.unit === '$' && <small>/day</small>}</span></div>
            <input type="range" aria-labelledby={`limit-${l.name}`} aria-valuetext={said(v, l.unit)} min={l.from} max={l.to} step={l.step} value={v} onChange={e => { tell(null); set({ ...draft, [l.name]: Number(e.target.value) }); }} />
            <div className="limit-ends"><span>{said(l.from, l.unit)}</span>{v !== now[l.name] && <span>{`Now ${said(now[l.name], l.unit)}`}</span>}<span>{said(l.to, l.unit)}</span></div>
          </section>
        );
      })}
      <Action look="primary" busy={false} off={!changed.length} offline={offline} problem={problem} onClick={() => ask(true)}>Save</Action>
      <p className="foot">{raised ? 'A higher limit needs your passkey and counts from the next evening that is 12 hours away.' : 'A lower limit counts at once.'}</p>
      {asking && <Confirm ask={{ title: raised ? 'Raise the limits?' : 'Change the limits?', body: `${list} ${draft.loss < now.loss ? 'If today\u2019s loss is past it already, buying stops at once. ' : ''}The practice evenings start again at 1, as they must all run under the same limits.`, yes: raised ? 'Use my passkey' : 'Change', no: 'Keep as it was' }} onNo={() => ask(false)} onYes={() => { ask(false); tell('This is sample data. Nothing was changed.'); }} />}
    </>
  );
};

/** On real data they are read here and not changed yet: the Worker has no such change (ADR-033). */
const Fixed = ({ data: { limits: l } }: { data: Data }) => (
  <>
    <KeyValues rows={LIMITS.map(({ name, label, unit }) => [label, `${said(name === 'position' ? l.max_position_bps : name === 'loss' ? l.daily_loss_bps : l.daily_budget_cents, unit)}${unit === '$' ? '/day' : ''}`] as const)} />
    <p className="foot">They can&rsquo;t be changed here yet.</p>
  </>
);

export const RiskLimits = () => (
  <Screen<Data> id="65-risk-limits" path="/api/agents" back={{ label: 'Settings', to: '/settings' }} title={{ text: 'Risk limits' }} loading={<Skeleton blocks={[[119, 12], [119, 12], [119, 12], [44, 14], [17, 9]]} />}>
    {(data, offline) => (data.sample ? <Ready data={data} offline={offline} /> : <Fixed data={data} />)}
  </Screen>
);
