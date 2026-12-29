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

export function Logo({ symbol, mark, size = 30 }: { symbol: string; mark: Row['logo']; size?: number }) {
  const [kind, value = ''] = mark?.glyph.split(':') ?? [];
  const glyph = kind === 'icon' && isIcon(value)
    ? <Icon name={value} size={Math.round(size * 0.62)} weight={2.4} />
    : <span style={{ fontSize: Math.round(size * 0.56) }}>{kind === 'letter' ? value : symbol[0]}</span>;
  return <span className="logo" style={{ width: size, height: size, ...(mark && { background: mark.bg, color: mark.fg }) }} aria-hidden="true">{glyph}</span>;
}
