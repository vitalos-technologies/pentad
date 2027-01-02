import type { ArticleCard } from '@pentad/shared/schemas';

// The picture of an article of our own: drawn from its kind and its id, so that it is the same wherever the article stands. It claims nothing, so it never looks like a chart, and its colours are none of plus, minus or action.
const W = 360, H = 150, COLOURS = ['cyan', 'blue', 'purple', 'amber'] as const;
/** Numbers from 0 to 1 that are the same for the same id. */
const rollOf = (seed: string): (() => number) => {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => { h = Math.imul(h ^ (h >>> 15), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); return ((h ^= h >>> 16) >>> 0) / 4294967296; };
};
const round = (n: number): number => Math.round(n * 10) / 10;

export function Cover({ cover: { kind, seed } }: { cover: ArticleCard['cover'] }) {
  const roll = rollOf(seed), first = Math.floor(roll() * 4), [a, b] = [COLOURS[first]!, COLOURS[(first + 1 + Math.floor(roll() * 3)) % 4]!], many = (n: number): number[] => Array.from({ length: n }, () => roll());
  return (
    <svg className="artcover" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <rect width={W} height={H} className="cv-ground" />
      {kind === 'economy' && many(6).map((r, k) => <circle key={k} cx={round(40 + k * 56 + r * 14)} cy={round(56 + (k % 2) * 34 + r * 12)} r={round(24 + r * 20)} className={`cv-${k % 3 === 1 ? b : a}`} opacity={round(0.35 + r * 0.45)} />)}
      {kind === 'ahead' && many(5).map((r, k) => <circle key={k} cx={round(250 + r * 20)} cy={H / 2 + 6} r={22 + k * 26} className={`cv-line cv-${k % 2 ? b : a}`} opacity={round(0.9 - k * 0.16)} />)}
      {kind === 'briefing' && <><circle cx={round(90 + roll() * 180)} cy={92} r={40} className={`cv-${a}`} opacity={0.85} />{many(4).map((r, k) => <path key={k} d={`M0 ${92 + k * 14} Q ${round(W * (0.2 + r * 0.6))} ${round(74 + k * 16)} ${W} ${94 + k * 14} V ${H} H 0 Z`} className={k % 2 ? 'cv-ground' : `cv-${b}`} opacity={k % 2 ? 0.75 : 0.5} />)}</>}
      {kind === 'week' && many(7).map((r, k) => <rect key={k} x={22 + k * 46} y={34} width={38} height={82} rx={8} className={`cv-${k === Math.floor(r * 7) ? b : a}`} opacity={round(0.2 + r * 0.6)} />)}
      {kind === 'notice' && <><path d="M180 22 L304 58 H56 Z" className={`cv-${a}`} opacity={0.85} />{many(6).map((r, k) => <rect key={k} x={70 + k * 41} y={66} width={15} height={52} rx={3} className={`cv-${r > 0.6 ? b : a}`} opacity={round(0.35 + r * 0.4)} />)}<rect x={56} y={124} width={248} height={8} rx={3} className={`cv-${a}`} opacity={0.6} /></>}
      {kind === 'press' && many(3).map((r, k) => <circle key={k} cx={round(110 + k * 66 + r * 12)} cy={round(68 + r * 16)} r={50} className={`cv-${k === 1 ? b : a}`} opacity={0.45} />)}
    </svg>
  );
}
