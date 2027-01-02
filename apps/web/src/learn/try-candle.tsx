import { useState } from 'react';
import { Candle } from './pictures-one.tsx';
import { dollars } from './sketch.tsx';

const OPEN = 100, HIGH = 104, LOW = 96, FROM = 92, TO = 108;
/** The close is the finger's. A close beyond the day's high or low is itself the new one. */
export function TryCandle() {
  const [close, move] = useState(103), high = Math.max(HIGH, close), low = Math.min(LOW, close), by = close - OPEN, y = (v: number): number => 32 + (TO - v) * 9.4;
  const text = by > 0 ? 'Green: it closed above where it opened.' : by < 0 ? 'Red: it closed below where it opened.' : 'No body: it closed where it opened.';
  return (
    <div className="try">
      <svg className="sketch" viewBox="0 0 340 214" role="img" aria-label={`A candle: open ${dollars(OPEN)}, high ${dollars(high)}, low ${dollars(low)}, close ${dollars(close)}. ${text}`}>
        <path d={`M14 ${y(OPEN)} H140`} stroke="var(--text-3)" strokeWidth="1.2" strokeDasharray="5 5" /><text x="14" y={y(OPEN) - 8}>{`Open ${dollars(OPEN)}`}</text>
        <Candle x={170} open={OPEN} high={high} low={low} close={close} w={52} y={y} />
        <text x="170" y={y(high) - 10} textAnchor="middle">{`High ${dollars(high)}`}</text><text x="170" y={y(low) + 21} textAnchor="middle">{`Low ${dollars(low)}`}</text>
        <text x="206" y={y(close) + 5} style={{ fill: 'var(--text)' }}>{`Close ${dollars(close)}`}</text>
      </svg>
      <label className="try-by"><span>The day’s last price</span><b>{dollars(close)}</b><input type="range" min={FROM} max={TO} value={close} aria-valuetext={dollars(close)} onChange={e => move(Number(e.target.value))} /></label>
      <p className="try-says" role="status"><b className={by < 0 ? 'c-coral' : by > 0 ? 'c-mint' : undefined}>{`${by > 0 ? '+' : by < 0 ? '−' : ''}${dollars(by)}`}</b><span>{text}</span></p>
    </div>
  );
}
