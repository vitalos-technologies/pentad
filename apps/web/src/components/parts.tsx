import type { ReactNode } from 'react';
import type { Today } from '@pentad/shared/schemas';
import { Link } from '../router.tsx';
import { Icon, isIcon, type IconName } from './icon.tsx';

type Row = Today['watchlist'][number];

export const Tile = ({ icon, size = 44 }: { icon: IconName; size?: number }) => <span className="tile olive" style={{ width: size, height: size }}><Icon name={icon} size={Math.round(size * 0.52)} /></span>;
export const ArrowButton = () => <span className="arrow-btn"><Icon name="arrow-right" size={18} weight={2.4} /></span>;

export const Cta = ({ icon, title, sub, to }: { icon: IconName; title: string; sub: string; to: string }) => (
  <Link className="card cta" to={to}>
    <Tile icon={icon} />
    <div className="cta-text"><div className="cta-title">{title}</div><div className="cta-sub">{sub}</div></div>
    <ArrowButton />
  </Link>
);

const CALLS = { buy: 'Buy', hold: 'Hold', sell: 'Sell' } as const;
export const CallPill = ({ call }: { call: Row['call'] }) => <span className={`call ${call}`}>{CALLS[call]}</span>;

const SIGNS = { '+': '+', '=': '=', '-': '\u2212', none: '\u00b7' } as const;
export const Signals = ({ signals }: { signals: Row['signals'] }) => (
  <div className="sigs">{(['F', 'S', 'T'] as const).map(k => <span key={k}>{`${k}${SIGNS[signals[k]]}`}</span>)}</div>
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
export const Heading = ({ children, right }: { children: ReactNode; right?: ReactNode }) => <div className="h2row"><h2>{children}</h2>{right}</div>;
export const LinkRow = ({ to, icon, label, look = '' }: { to: string; icon: IconName; label: string; look?: string }) => (
  <Link className={`card linkrow ${look}`} to={to}><span className="lr-ic"><Icon name={icon} size={24} /></span><b>{label}</b><Chevron /></Link>
);
/** Mint for a gain, coral for a loss, neutral for neither (APP-009). */
export const tone = (n: number): string => (n > 0 ? 'pos' : n < 0 ? 'neg' : '');

/** `[label, value, tone]` rows. */
export const KeyValues = ({ rows }: { rows: readonly (readonly [label: string, value: string, tone?: string])[] }) => (
  <dl className="card kv">{rows.map(([label, value, look]) => <div key={label} className="kv-row"><dt>{label}</dt><dd className={look}>{value}</dd></div>)}</dl>
);

export const RANGES = ['1D', '1W', '1M', '3M', '1Y', 'All'] as const;
export const RangeTabs = <R extends string>({ ranges, value, onChange }: { ranges: readonly R[]; value: R; onChange: (r: R) => void }) => (
  <div className="ranges" role="group" aria-label="Range">
    {ranges.map(r => <button key={r} type="button" aria-pressed={r === value} onClick={() => onChange(r)}>{r}</button>)}
  </div>
);
