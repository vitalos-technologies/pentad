import { useCallback, useEffect, useState } from 'react';
import type { Limit, Limits as Data } from '@pentad/shared/schemas';
import { ENDS, LIMIT_NAMES, changeTo, keptUntil, saidLimit, type LimitChange, type LimitName } from '@pentad/core/limits';
import { money, ukWhen } from '@pentad/core/format';
import { refresh } from '../api.ts';
import { Action, Confirm } from '../components/action.tsx';
import { Chevron } from '../components/parts.tsx';
import { Screen, Skeleton } from '../components/screen.tsx';
import { More } from '../components/short.tsx';
import { useLimits } from '../passkey.ts';
import { Link } from '../router.tsx';

/** A hundredth of a percent of $10,000 is a dollar. */
const ofTenThousand = (bps: number): string => money(BigInt(bps) * 100n).replace('.00', '');
/** What each one does. The Worker holds the same ends, and refuses anything beyond them (ADR-033). */
const ABOUT: Record<LimitName, (v: number) => string> = {
  max_position: v => `The biggest part of your portfolio that one stock or coin may be after a buy, with what you already hold of it. At ${saidLimit('max_position', v)}, that is ${ofTenThousand(v)} of every $10,000. The agents propose 2% to 5% at a time.`,
  daily_loss: v => `If you lose this much in one day, nothing more is bought until the next day\u2019s evening run is over. At ${saidLimit('daily_loss', v)}, that is ${ofTenThousand(v)} of every $10,000.`,
  ai_budget: () => 'The most that the AI behind the agents may cost in a day. Once it is used up, the AI is asked nothing more that day. More than $6 a day will count only once Pentad also stops at $200 a month.',
};
/** What the Owner has chosen last, a raise that still waits included. */
const chosen = (l: Limit): number => l.waits?.value ?? l.kept;
const standing = (l: Limit): Parameters<typeof changeTo>[0] => ({ value: l.kept, waits: l.waits && { value: l.waits.value, countsFrom: l.waits.counts_from, at: l.waits.made_at }, open: null });
const NO_RAISE = { stopped: 'No limit can be raised while trading is stopped.', loss_limit: 'No limit can be raised while buying is stopped.' } as const;
/** After one of these the page reads again what is true. */
const LOOK_AGAIN = new Set(['limits_moved', 'no_raise']);

const Ready = ({ data, offline }: { data: Data; offline: boolean }) => {
  const [draft, set] = useState<Partial<Record<LimitName, number>>>({}), [asking, ask] = useState(false), [sampled, tell] = useState(false);
  const { change, clear, busy, touching, problem, code } = useLimits(useCallback(() => { set({}); refresh(); }, []));
  useEffect(() => { if (code && LOOK_AGAIN.has(code)) refresh(); }, [code]);
  const of = (name: LimitName): Limit => data.limits.find(l => l.name === name)!, value = (l: Limit): number => draft[l.name] ?? chosen(l);
  const changed = data.limits.filter(l => value(l) !== chosen(l)), raises = changed.filter(l => changeTo(standing(l), value(l)) === 'raise'), no = raises.length > 0 && data.no_raise !== null ? NO_RAISE[data.no_raise] : null;
  const list = changed.map(l => (value(l) === l.kept ? `${ENDS[l.name].label} stays at ${saidLimit(l.name, l.kept)}.` : `${ENDS[l.name].label}: ${saidLimit(l.name, l.kept)} to ${saidLimit(l.name, value(l))}.`)).join(' '), raised = raises.length > 0;
  const later = keptUntil(data.limits.map(l => ({ name: l.name, to: value(l) }))), asks = keptUntil(changed.map(l => ({ name: l.name, to: value(l) })));
  const yes = (): void => {
    ask(false);
    if (data.sample) { tell(true); return; }
    void change(changed.map((l): LimitChange => ({ name: l.name, from: l.kept, to: value(l) })), raised);
  };
  return (
    <>
      {LIMIT_NAMES.map(name => {
        const l = of(name), v = value(l), { label, from, to, step } = ENDS[name], unlike = v !== l.in_force;
        return (
          <section className="card limit" key={name}>
            <div className="limit-top"><b id={`limit-${name}`}>{label}</b><More about={label}><p>{ABOUT[name](v)}</p>{l.waits && <p>{`You raised it to ${saidLimit(name, l.waits.value)}: ${ukWhen(l.waits.made_at, data.as_of).replace('Today', 'today')} UK.`}</p>}</More><span className={unlike ? 'c-lime' : ''}>{saidLimit(name, v)}{name === 'ai_budget' && <small>/day</small>}</span></div>
            <input type="range" aria-labelledby={`limit-${name}`} aria-valuetext={saidLimit(name, v)} min={from} max={to} step={step} value={v} disabled={busy} onChange={e => { tell(false); clear(); set({ ...draft, [name]: Number(e.target.value) }); }} />
            <div className="limit-ends"><span>{saidLimit(name, from)}</span>{unlike && <b>{`Now: ${saidLimit(name, l.in_force)}`}</b>}<span>{saidLimit(name, to)}</span></div>
          </section>
        );
      })}
      <Action look="primary" busy={busy} off={!changed.length || no !== null} offline={offline} problem={sampled ? 'This is sample data. Nothing was changed.' : problem ?? no} onClick={() => ask(true)}>Save</Action>
      {touching && <p className="foot" role="status">Use your passkey. Nothing is changed yet.</p>}
      {code === 'no_passkey' && <Link className="btn outline block left" to="/agents">Set up a passkey<Chevron /></Link>}
      <p className="foot">{`Counts ${later.all}.`}</p>
      {later.ai && <p className="foot">AI budget: also waits for the monthly stop.</p>}
      {asking && <Confirm ask={{
        title: raised ? 'Raise the limits?' : 'Change the limits?',
        body: `${list} It is kept and not in force yet: it counts ${asks.all}. ${asks.ai ? `${asks.ai} ` : ''}Until then the limits in force stay as they are${changed.some(l => value(l) < l.in_force) ? ', also where you choose a lower one' : ''}.`,
        yes: raised ? 'Use my passkey' : 'Change', no: 'Keep as it was',
      }} onNo={() => ask(false)} onYes={yes} />}
    </>
  );
};

/** Screen 65 (APP-289): what the Owner chooses, beside what is in force. */
export const RiskLimits = () => (
  <Screen<Data> id="65-risk-limits" path="/api/limits" back={{ label: 'Settings', to: '/settings' }} title={{ text: 'Risk limits' }} loading={<Skeleton blocks={[[119, 12], [119, 12], [119, 12], [44, 14], [17, 9]]} />}>
    {(data, offline) => <Ready data={data} offline={offline} />}
  </Screen>
);
