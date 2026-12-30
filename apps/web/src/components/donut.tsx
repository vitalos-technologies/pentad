const SIZE = 158, STROKE = 34, GAP = 2, MID = SIZE / 2, R = (SIZE - STROKE) / 2, ROUND = 2 * Math.PI * R;

export interface Slice { label: string; pct: number; colour: string }

/** Slices clockwise from the top, with a count in the hole. */
export function Donut({ parts, big, small }: { parts: readonly Slice[]; big: number; small: string }) {
  const gap = parts.length > 1 ? GAP : 0;
  return (
    <div className="donut">
      <svg viewBox={`0 0 ${SIZE} ${SIZE}`} role="img" aria-label={`Investment mix: ${parts.map(p => `${p.label} ${p.pct}%`).join(', ')}`}>
        {parts.map((p, k) => {
          const before = parts.slice(0, k).reduce((sum, q) => sum + q.pct, 0);
          const length = Math.max(0, (p.pct / 100) * ROUND - gap);
          return <circle key={p.label} cx={MID} cy={MID} r={R} fill="none" stroke={p.colour} strokeWidth={STROKE} strokeDasharray={`${length} ${ROUND - length}`} strokeDashoffset={(-before / 100) * ROUND} transform={`rotate(-90 ${MID} ${MID})`} />;
        })}
      </svg>
      <div className="donut-mid"><b>{big}</b><span>{small}</span></div>
    </div>
  );
}
