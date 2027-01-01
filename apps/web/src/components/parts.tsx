import type { ReactNode } from 'react';
import type { Check, Discover, Run, Today } from '@pentad/shared/schemas';
import { Link, secure } from '../router.tsx';
import { Icon, isIcon, type IconName } from './icon.tsx';
import { SIGN_WORDS } from '../words.ts';
import { More } from './short.tsx';

type Row = Today['watchlist'][number];

export const Tile = ({ icon, size = 44, look = 'olive' }: { icon: IconName; size?: number; look?: 'olive' | 'green' | 'purple' | 'red' }) => <span className={`tile ${look}`} style={{ width: size, height: size }}><Icon name={icon} size={Math.round(size * 0.52)} /></span>;
export const ArrowButton = () => <span className="arrow-btn"><Icon name="arrow-right" size={18} weight={2.4} /></span>;

export const Cta = ({ icon, title, sub, to }: { icon: IconName; title: string; sub: string; to: string }) => (
  <Link className="card cta" to={to}>
    <Tile icon={icon} />
    <div className="cta-text"><div className="cta-title">{title}</div><div className="cta-sub">{sub}</div></div>
    <ArrowButton />
  </Link>
);

const CALLS = { buy: 'Buy', hold: 'Hold', sell: 'Sell' } as const;
export const CallPill = ({ call }: { call: NonNullable<Row['call']> }) => <span className={`call ${call}`}>{CALLS[call]}</span>;

const SIGNS = { '+': '+', '=': '=', '-': '\u2212', none: '\u00b7' } as const;
const LETTERS = { F: 'Fundamentals', S: 'Sentiment', T: 'Technicals' } as const, KEYS = ['F', 'S', 'T'] as const;
/** Letters for the eye, whole words for a screen reader. */
export const Signals = ({ signals }: { signals: Row['signals'] }) => (
  <div className="sigs" role="img" aria-label={KEYS.map(k => `${LETTERS[k]} ${SIGN_WORDS[signals[k]]}`).join(', ')}>{KEYS.map(k => <span key={k}>{`${k}${SIGNS[signals[k]]}`}</span>)}</div>
);
/** What the letters and signs of such a list mean, once beside its heading. */
export const SignalsKey = () => (
  <More about="the letters F, S and T">
    <p><b>F</b> Fundamentals, <b>S</b> Sentiment, <b>T</b> Technicals</p>
    <p><b>+</b> {SIGN_WORDS['+']}, <b>=</b> {SIGN_WORDS['=']}, <b>{SIGNS['-']}</b> {SIGN_WORDS['-']}, <b>{SIGNS.none}</b> no verdict</p>
  </More>
);

/** A colour pair for a real name, always the same one for the same symbol (APP-013). */
const PAIRS = [['purple', 'on-lime'], ['blue', 'text'], ['amber', 'on-amber'], ['cyan', 'on-lime'], ['coral', 'on-coral'], ['mint', 'on-mint'], ['lime', 'on-lime']] as const;
const pairFor = (symbol: string): { background: string; color: string } => {
  let hash = 7;
  for (let k = 0; k < symbol.length; k++) hash = (Math.imul(hash, 31) + symbol.charCodeAt(k)) >>> 0;
  const [bg, fg] = PAIRS[hash % PAIRS.length]!;
  return { background: `var(--${bg})`, color: `var(--${fg})` };
};

export function Logo({ symbol, mark, size = 30 }: { symbol: string; mark: Row['logo']; size?: number }) {
  const [kind, value = ''] = mark?.glyph.split(':') ?? [];
  const glyph = kind === 'icon' && isIcon(value)
    ? <Icon name={value} size={Math.round(size * 0.62)} weight={2.4} />
    : <span style={{ fontSize: Math.round(size * 0.56) }}>{kind === 'letter' ? value : symbol[0]}</span>;
  return <span className="logo" style={{ width: size, height: size, ...(mark ? { background: mark.bg, color: mark.fg } : pairFor(symbol)) }} aria-hidden="true">{glyph}</span>;
}

export const Chevron = () => <Icon name="chevron-right" weight={2.4} />;
export const Heading = ({ children, beside, right }: { children: ReactNode; beside?: ReactNode; right?: ReactNode }) => <div className="h2row"><h2>{children}</h2>{beside}{right}</div>;
export const LinkRow = ({ to, icon, label, look = '' }: { to: string; icon: IconName; label: string; look?: string }) => (
  <Link className={`card linkrow ${look}`} to={to}><span className="lr-ic"><Icon name={icon} size={24} /></span><b>{label}</b><Chevron /></Link>
);
/** Mint for a gain, coral for a loss, neutral for neither (APP-009). */
export const tone = (n: number): string => (n > 0 ? 'pos' : n < 0 ? 'neg' : '');
/** A share of the account, always with two places, so that a column of them stands in line. Cash can be a little below zero. */
export const share = (bps: number): string => { const n = Math.abs(bps); return `${bps < 0 ? '−' : ''}${Math.floor(n / 100)}.${String(n % 100).padStart(2, '0')}%`; };
/** Words with figures in them: a browser may begin a new line between a sign and a dollar sign, and then a loss reads as a gain. The style of the sign holds it to its amount. */
export const Whole = ({ children }: { children: string }) => <>{children.split(/([+\u2212])(?=\$)/).map((part, k) => (k % 2 ? <span key={k} className="sign">{part}</span> : part))}</>;
/** `[label, value, tone]` rows. */
export const KeyValues = ({ rows }: { rows: readonly (readonly [label: string, value: string, tone?: string | undefined, /** A loss beside the value. */ loss?: string | null])[] }) => (
  <dl className="card kv">{rows.map(([label, value, look, loss]) => <div key={label} className="kv-row"><dt>{label}</dt>{loss ? <dd className="pair"><span className="atstop c-coral">{loss}</span><span data-fig="">{value}</span></dd> : /\s/.test(value) ? <dd className={look}><Whole>{value}</Whole></dd> : <dd className={look} data-fig="">{value}</dd>}</div>)}</dl>
);

export const RANGES = ['1D', '1W', '1M', '3M', '1Y', 'All'] as const;
export const RangeTabs = <R extends string>({ ranges, value, onChange }: { ranges: readonly R[]; value: R; onChange: (r: R) => void }) => (
  <div className="ranges" role="group" aria-label="Range">
    {ranges.map(r => <button key={r} type="button" aria-pressed={r === value} onClick={() => onChange(r)}>{r}</button>)}
  </div>
);

/** The five agents' icons and colours, the same everywhere. */
export const AGENTS = {
  fundamentals: { name: 'Fundamentals', icon: 'file-text', colour: 'c-purple' }, sentiment: { name: 'Sentiment', icon: 'chat', colour: 'c-cyan' },
  technicals: { name: 'Technicals', icon: 'trending-up', colour: 'c-amber' }, manager: { name: 'Portfolio manager', icon: 'briefcase', colour: 'c-lime' },
  risk: { name: 'Risk gate', icon: 'shield-check', colour: 'c-mint' },
} as const satisfies Record<string, { name: string; icon: IconName; colour: string }>;
/** How an evening's run stands, in words. */
export const RUN_STATES: Record<NonNullable<Run['run']>['status'], readonly [title: string, icon: IconName, tone: string]> = {
  scheduled: ['Run scheduled', 'clock', 'muted'], running: ['Run in progress', 'clock', 'c-lime'], complete: ['Run complete', 'circle-check', 'c-mint'],
  degraded: ['Run incomplete', 'info', 'c-amber'], failed: ['Run failed', 'circle-x', 'c-coral'],
};
export type Agent = keyof typeof AGENTS;
export const AgentIcon = ({ agent, size }: { agent: Agent; size: number }) => <span className={`ag-ic ${AGENTS[agent].colour}`}><Icon name={AGENTS[agent].icon} size={size} /></span>;

export const Checks = ({ checks }: { checks: readonly Check[] }) => (
  <ul className="card checks">
    {checks.map(c => (
      <li key={c.key} className="ck-row"><span className={c.ok ? 'ok' : 'bad'}><Icon name={c.ok ? 'circle-check' : 'circle-x'} /></span><span className="ck-label">{c.label}</span><span className={`ck-val ${c.ok ? '' : 'bad'}`}>{c.value}</span></li>
    ))}
  </ul>
);
/** The heading over the checks: how many passed, and the way to the limits. */
export const ChecksHeading = ({ checks, icon = false, note }: { checks: readonly Check[]; icon?: boolean; note: string }) => (
  <div className="h2row checked"><Link to="/agents"><h2>Risk checks{icon && <Icon name="shield-check" />}</h2></Link><More about="the risk checks"><p>{note}</p></More><Link to="/agents"><b className="c-mint">{passed(checks)}</b></Link></div>
);
export const passed = (checks: readonly Check[]): string => `${checks.filter(c => c.ok).length} of ${checks.length} passed`;

/** A native menu that looks like the mockup's word and arrow. */
export const Pick = <V extends string>({ label, options, value, onChange, look = '' }: { label: string; options: Record<V, string>; value: V; onChange: (v: V) => void; look?: string }) => (
  <span className={`pick ${look}`}>{options[value]}<Icon name="chevron-down" size={18} weight={2.4} />
    <select aria-label={label} value={value} onChange={e => onChange(e.target.value as V)}>{(Object.keys(options) as V[]).map(v => <option key={v} value={v}>{options[v]}</option>)}</select>
  </span>
);

const SPARK = { w: 68, h: 22 };
/** A small line, mint when the change is up and coral when it is down. */
export const Spark = ({ prices, up, width = SPARK.w, height = SPARK.h }: { prices: readonly string[]; up: boolean; width?: number; height?: number }) => {
  const v = prices.map(Number), min = Math.min(...v), span = Math.max(...v) - min || 1;
  const d = v.map((y, k) => `${k ? 'L' : 'M'}${((k / Math.max(1, v.length - 1)) * width).toFixed(1)} ${(2 + (1 - (y - min) / span) * (height - 4)).toFixed(1)}`).join(' ');
  return <svg className="spark" width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true"><path d={d} fill="none" stroke={up ? 'var(--mint)' : 'var(--coral)'} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" /></svg>;
};

export const Chips = <C extends string>({ label, chips, value, onChange, icons }: { label: string; chips: readonly C[]; value: C; onChange: (c: C) => void; icons?: Partial<Record<C, IconName>> }) => (
  <div className="chips" role="group" aria-label={label}>{chips.map(c => <button key={c} type="button" className="chip" aria-pressed={c === value} onClick={() => onChange(c)}>{icons?.[c] && <Icon name={icons[c]} size={17} />}{c}</button>)}</div>
);

/** The colour of a name's ticker in a line of text. */
export const nameTone = (symbol: string): string => { const v = /--(\w+)/.exec(pairFor(symbol).background)![1]!; return `c-${v}`; };

/** A provider's credit at the foot of a screen, when the answer brings one: its figures are there, or may be in what an agent wrote (DAT-043). */
export const Credit = ({ of }: { of: Discover['credit'] | undefined }) => (of && secure(of.url) ? <p className="foot"><a className="credit" href={of.url} target="_blank" rel="noopener noreferrer">{of.text}</a></p> : null);
