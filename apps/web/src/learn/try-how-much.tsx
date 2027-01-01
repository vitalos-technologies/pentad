import { useState } from 'react';
import { money } from '@pentad/core/format';

const PARTS = [2, 5, 10, 50] as const, SIZE = 17, STEP = 20;
const dollars = (v: number): string => money(BigInt(Math.round(v * 100))).replace('.00', '');

/** The same fall with more or less in it: every square is 1% of the money. */
export function TryHowMuch() {
  const [part, put] = useState<number>(5), [fall, drop] = useState(50), lost = part * fall, whole = lost / 100; // of $10,000: a dollar for each per cent of a per cent
  return (
    <div className="try">
      <div className="seg2" style={{ gridTemplateColumns: `repeat(${PARTS.length}, 1fr)` }} role="group" aria-label="How much of your money is in NOVA">{PARTS.map(p => <button key={p} type="button" className={p === part ? 'on' : ''} aria-pressed={p === part} onClick={() => put(p)}>{`${p}%`}</button>)}</div>
      <svg className="sketch" viewBox="0 0 340 214" role="img" aria-label={`A hundred squares are your money. ${part} of them are in NOVA, which falls by ${fall}%.`}>
        {Array.from({ length: 100 }, (_, k) => {
          const x = 14 + (k % 10) * STEP, y = 8 + Math.floor(k / 10) * STEP, gone = SIZE * fall / 100;
          return k >= part ? <rect key={k} x={x} y={y} width={SIZE} height={SIZE} rx="3" fill="var(--text-3)" opacity=".35" /> : <g key={k}><rect x={x} y={y} width={SIZE} height={SIZE} fill="var(--of)" /><rect x={x} y={y} width={SIZE} height={gone} fill="var(--coral)" /></g>;
        })}
        {([['In NOVA', part * 100, 'of'], ['Lost of it', lost, 'coral'], ['The rest', 10_000 - part * 100, 'text-3']] as const).map(([word, v, tone], k) => <g key={word}><rect x="232" y={21 + k * 64} width="11" height="11" rx="2" fill={`var(--${tone})`} opacity={tone === 'text-3' ? 0.35 : 1} /><text x="250" y={31 + k * 64}>{word}</text><text x="232" y={51 + k * 64} style={{ fill: 'var(--text)', fontSize: 16 }}>{dollars(v)}</text></g>)}
      </svg>
      <label className="try-by"><span>NOVA falls by</span><b>{`${fall}%`}</b><input type="range" min={10} max={100} step={10} value={fall} aria-valuetext={`${fall}%`} onChange={e => drop(Number(e.target.value))} /></label>
      <p className="try-says" role="status"><b className="c-coral">−{dollars(lost)}</b><span>{`NOVA fell ${fall}%. All your money together fell ${whole}%.`}</span></p>
    </div>
  );
}
