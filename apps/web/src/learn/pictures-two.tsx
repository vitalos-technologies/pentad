// The drawings of three paths: Buy and sell, How Pentad decides, Protect your money. All figures in them are invented, or come from F.
import type { ReactNode } from 'react';
import { F, ON } from '../help/facts.ts';

type Tone = 'coral' | 'mint' | 'text' | 'text-3';
const Pic = ({ says, children }: { says: string; children: ReactNode }) => <svg className="sketch" viewBox="0 0 340 214" role="img" aria-label={says}>{children}</svg>;
const T = ({ x, y, at = 'middle', tone, size, children }: { x: number; y: number; at?: 'start' | 'middle' | 'end'; tone?: Tone; size?: number; children: ReactNode }) => <text x={x} y={y} textAnchor={at} style={{ ...(tone && { fill: `var(--${tone})` }), ...(size && { fontSize: size }) }}>{children}</text>;
const Line = ({ d, tone = 'text-3', dashed = false, wide = 2 }: { d: string; tone?: Tone | 'of'; dashed?: boolean; wide?: number }) => <path d={d} fill="none" stroke={`var(--${tone})`} strokeWidth={wide} strokeLinecap="round" strokeLinejoin="round" strokeDasharray={dashed ? '3 6' : undefined} />;
const all = (n: number): number[] => Array.from({ length: n }, (_, k) => k);

/* Buy and sell */
export const TwoSides = () => (
  <Pic says="A seller wants $101 and you pay up to $100. They are $1 apart, so there is no trade.">
    <rect x="196" y="34" width="130" height="52" rx="12" fill="none" stroke="var(--text-3)" strokeWidth="2" /><T x={261} y={56}>A seller wants</T><T x={261} y={75} tone="text">$101</T>
    <rect x="14" y="128" width="130" height="52" rx="12" fill="none" stroke="var(--of)" strokeWidth="2" /><T x={79} y={150}>You pay up to</T><T x={79} y={169} tone="text">$100</T>
    <Line d="M192 60 H170 V154 H148" dashed /><T x={182} y={112} at="start" tone="coral">$1 apart: no trade</T>
  </Pic>
);
export const Part = () => (
  <Pic says="Ten shares wanted: six are bought, four are not.">
    {all(10).map(k => <rect key={k} x={36 + (k % 5) * 56} y={k < 5 ? 26 : 82} width="44" height="44" rx="10" fill={k < 6 ? 'var(--of)' : 'none'} stroke={k < 6 ? 'var(--of)' : 'var(--text-3)'} strokeWidth="2" strokeDasharray={k < 6 ? undefined : '4 5'} />)}
    <T x={36} y={168} at="start" tone="text">6 are yours</T><T x={36} y={190} at="start">4 found no seller at your price</T>
  </Pic>
);
const [cx, cy] = [170, 107];
/** Where an hour stands on a face of 24 hours, midnight at the top. */
const hour = (h: number, r: number): [number, number] => [cx + r * Math.sin(h * Math.PI / 12), cy - r * Math.cos(h * Math.PI / 12)];
const to = (p: readonly number[]): string => p.map(v => Math.round(v * 10) / 10).join(' ');
export const Day = () => (
  <Pic says="A clock of 24 hours. New York is open from 14:30 to 21:00 UK time.">
    <circle cx={cx} cy={cy} r="76" fill="none" stroke="var(--track)" strokeWidth="18" />
    <path d={`M${to(hour(14.5, 76))} A76 76 0 0 1 ${to(hour(21, 76))}`} fill="none" stroke="var(--of)" strokeWidth="18" />
    <T x={cx} y={14}>Midnight</T><T x={cx} y={210}>Noon</T><T x={268} y={112} at="start">06:00</T>
    <T x={94} y={190} at="end" tone="text">14:30</T><T x={94} y={42} at="end" tone="text">21:00</T><T x={cx} y={103} tone="text">New York</T><T x={cx} y={121} tone="text">is open</T>
  </Pic>
);
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
export const Week = () => (
  <Pic says="A week. Shares trade for some hours from Monday to Friday. Coins trade from Monday to Sunday without a break.">
    {DAYS.map((d, k) => <g key={d}><T x={90 + k * 36} y={40}>{d}</T><rect x={74 + k * 36} y="72" width="32" height="26" rx="5" fill="var(--track)" />{k < 5 && <rect x={74 + k * 36 + 32 * 14.5 / 24} y="72" width={32 * 6.5 / 24} height="26" rx="2" fill="var(--of)" />}</g>)}
    <rect x="74" y="130" width="248" height="26" rx="5" fill="var(--of)" /><T x={14} y={90} at="start" tone="text">Shares</T><T x={14} y={148} at="start" tone="text">Coins</T><T x={74} y={186} at="start">Coloured: open</T>
  </Pic>
);
export const Gap = () => (
  <Pic says="A seller asks $100.10 and a buyer offers $100.00. The gap of $0.10 between them is the spread.">
    <rect x="14" y="58" width="312" height="94" fill="var(--coral)" opacity=".14" /><Line d="M14 58 H326" tone="of" /><Line d="M14 152 H326" tone="of" />
    <T x={14} y={44} at="start">A seller asks</T><T x={326} y={44} at="end" tone="text">$100.10</T><T x={14} y={176} at="start">A buyer offers</T><T x={326} y={176} at="end" tone="text">$100.00</T><T x={170} y={110} tone="coral">The spread: $0.10</T>
  </Pic>
);

/* How Pentad decides */
export const Three = () => (
  <Pic says={`Three checks: F, the company. S, the news${ON.news ? '' : ', not in use'}. T, the trend.`}>
    {([['F', 'The company', true], ['S', 'The news', ON.news], ['T', 'The trend', true]] as const).map(([letter, word, on], k) => (
      <g key={letter}><rect x={14 + k * 108} y="34" width="96" height="100" rx="16" fill="var(--surface)" stroke={on ? 'var(--of)' : 'var(--text-3)'} strokeWidth="2" strokeDasharray={on ? undefined : '4 5'} /><T x={62 + k * 108} y={101} size={46} tone={on ? 'text' : 'text-3'}>{letter}</T><T x={62 + k * 108} y={160}>{word}</T>{!on && <T x={62 + k * 108} y={180} tone="text-3">Not in use</T>}</g>
    ))}
  </Pic>
);
export const Signs = () => (
  <Pic says="Plus: for it. Equal: neither. Minus: against it.">
    {([['For it', 'mint', 'M54 92 H86 M70 76 V108'], ['Neither', 'text', 'M154 85 H186 M154 99 H186'], ['Against it', 'coral', 'M254 92 H286']] as const).map(([word, tone, d], k) => <g key={word}><circle cx={70 + k * 100} cy="92" r="36" fill="var(--surface)" stroke={`var(--${tone})`} strokeWidth="2" /><Line d={d} tone={tone} wide={5} /><T x={70 + k * 100} y={156}>{word}</T></g>)}
  </Pic>
);
export const Scale = () => {
  const zones = [[0, F.fMinus, 'Minus', 'coral'], [F.fMinus + 1, F.fPlus - 1, 'Equal', 'text-3'], [F.fPlus, 10, 'Plus', 'mint']] as const, x = (n: number): number => 17 + n * 28;
  return (
    <Pic says={zones.map(([from, until, word]) => `${from} to ${until}: ${word.toLowerCase()}.`).join(' ')}>
      {zones.map(([from, until, word, tone]) => <g key={word}>{all(until - from + 1).map(k => <g key={k}><T x={x(from + k) + 13} y={72}>{from + k}</T><rect x={x(from + k)} y="84" width="26" height="40" rx="5" fill={`var(--${tone})`} /></g>)}<T x={(x(from) + x(until) + 26) / 2} y={150} tone={tone === 'text-3' ? 'text' : tone}>{word}</T></g>)}
    </Pic>
  );
};
export const Fewer = () => {
  const row = (n: number, across: number, step: number, r: number, y: number, look = 1) => all(n).map(k => <circle key={k} cx={170 + (k % across - (Math.min(n, across) - 1) / 2) * step} cy={y + Math.floor(k / across) * step} r={r} fill="var(--of)" opacity={look} />);
  return (
    <Pic says={`${F.names} stocks and coins are checked, at most ${F.shortlist} become candidates, and a few ideas or none are left.`}>
      {row(F.names, 30, 10.6, 3.4, 12, 0.55)}<T x={170} y={80}>{F.names} stocks and coins</T>{row(F.shortlist, F.shortlist, 16, 5.5, 112, 0.8)}<T x={170} y={138}>{F.shortlist} candidates at most</T>{row(2, 2, 26, 9, 172)}<T x={170} y={203}>A few ideas, or none</T>
    </Pic>
  );
};
export const Gate = () => (
  <Pic says="Two ideas come to the limits. One passes and goes on to you. The other is blocked.">
    <rect x="186" y="14" width="14" height="36" rx="5" fill="var(--of)" /><rect x="186" y="92" width="14" height="108" rx="5" fill="var(--of)" /><T x={212} y={148} at="start" tone="text">The limits</T>
    <Line d="M14 71 H318 M308 61 L318 71 L308 81" tone="mint" wide={2.6} /><T x={14} y={55} at="start">One idea</T><T x={326} y={51} at="end" tone="mint">You decide</T>
    <Line d="M14 146 H150" tone="coral" wide={2.6} /><Line d="M158 138 L174 154 M174 138 L158 154" tone="coral" wide={3} /><T x={14} y={130} at="start">Another idea</T><T x={174} y={180} at="end" tone="coral">Blocked</T>
  </Pic>
);
export const Hits = () => (
  <Pic says="Ten calls: seven gains of $10 and three losses of $40.">
    {[1, 1, -4, 1, 1, 1, -4, 1, -4, 1].map((v, k) => <rect key={k} x={18 + k * 31} y={v > 0 ? 40 : 72} width="22" height={Math.abs(v) * 27} rx="4" fill={v > 0 ? 'var(--mint)' : 'var(--coral)'} />)}
    <Line d="M14 69.5 H326" wide={1.4} /><T x={14} y={24} at="start" tone="mint">7 gains of $10</T><T x={14} y={206} at="start" tone="coral">3 losses of $40</T>
  </Pic>
);
export const Rival = () => (
  <Pic says="Two lines from the same start. Buy and hold ends higher than Pentad.">
    <Line d="M14 178 L48 168 L82 172 L116 146 L150 150 L184 118 L218 112 L252 84 L286 78 L326 52" dashed wide={2.6} /><Line d="M14 178 L48 176 L82 158 L116 162 L150 138 L184 144 L218 150 L252 130 L286 124 L326 112" tone="of" wide={2.8} />
    <T x={326} y={34} at="end" tone="text">Buy and hold</T><T x={326} y={138} at="end" tone="text">Pentad</T><T x={14} y={204} at="start">The same start</T>
  </Pic>
);

/* Protect your money */
const Ten = ({ left, says }: { left: readonly number[]; says: string }) => (
  <Pic says={says}>
    {left.map((v, k) => <rect key={k} x={18 + k * 31} y={170 - v * 122} width="22" height={v * 122} rx="4" fill={v < 0.9 ? 'var(--coral)' : 'var(--of)'} />)}
    <Line d="M14 48 H326" dashed wide={1.4} /><T x={14} y={30} at="start">Before</T><T x={14} y={200} at="start" tone="text">All ten together: −{Math.round(100 - left.reduce((a, b) => a + b, 0) * 100 / left.length)}%</T>
  </Pic>
);
export const OneCrash = () => <Ten left={[1.02, 0.99, 1.01, 0.4, 0.98, 1, 1.03, 0.97, 1.01, 0.99]} says="Ten stocks. One falls by 60%, the others hardly move. Together they lose 6%." />;
export const SameKind = () => <Ten left={[0.72, 0.66, 0.75, 0.7, 0.62, 0.74, 0.68, 0.71, 0.65, 0.77]} says="Ten makers of computer chips. All of them fall. Together they lose 30%." />;
export const WayBack = () => (
  <Pic says="$100 falls by 50% to $50. From there it takes a rise of 100% to be $100 again.">
    {([[18, 124, '$100', 'of'], [142, 62, '$50', 'coral'], [266, 124, '$100', 'of']] as const).map(([x, h, word, tone]) => <g key={x}><rect x={x} y={176 - h} width="56" height={h} rx="8" fill={`var(--${tone})`} /><T x={x + 28} y={198} tone="text">{word}</T></g>)}
    <Line d="M84 56 L132 106 M120 104 L132 106 L131 94" /><Line d="M208 106 L256 56 M244 58 L256 56 L255 68" /><T x={118} y={62} at="start" tone="coral">−50%</T><T x={222} y={62} at="end" tone="mint">+100%</T>
  </Pic>
);
export const Doubling = () => (
  <Pic says="Four losing trades of $100, $200, $400 and $800, each double the one before. Together $1,500.">
    {[100, 200, 400, 800].map((v, k) => <g key={v}><rect x={26 + k * 80} y="22" width="48" height={v * 0.16} rx="6" fill="var(--coral)" /><T x={50 + k * 80} y={42 + v * 0.16}>−${v}</T></g>)}
    <Line d="M14 19 H326" wide={1.4} /><T x={14} y={200} at="start" tone="text">Four losses: −$1,500</T>
  </Pic>
);
