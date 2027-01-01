import { PATHS, type Path } from './paths.ts';

/** One blade of the Pentad mark, as in index.html. */
const BLADE = 'M37.8 42.1 C36 35 34.6 28 35 20.7 C35.4 11 39 4.5 46.6 3.6 C55 2.8 63 5.5 70.1 10.3 C58 19 46.5 29.5 37.8 42.1 Z';

/** The mark of Pentad Learn: a blade for each path, in its colour, and lit as far as it is learned. `only` draws one blade as a sign. */
export const Mark = ({ size, done, only }: { size: number; done: ReadonlySet<string>; only?: Path }) => (
  <svg className="mark" width={size} height={size} viewBox={only ? '29 -2 47 47' : '0 0 100 100'} aria-hidden="true">
    {PATHS.map((p, k) => {
      if (only && only !== p) return null;
      const part = p.lessons.filter(l => done.has(l.id)).length / p.lessons.length;
      return <g key={p.id} className={`bl ${p.blade}`} transform={only ? undefined : `rotate(${k * 72} 50 50)`}><path className="edge" d={BLADE} /><path d={BLADE} opacity={0.22 + 0.78 * part} /></g>;
    })}
  </svg>
);
export const Wordmark = () => <>Pentad <span className="c-lime">Learn</span></>;
