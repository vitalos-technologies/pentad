import { useState } from 'react';
import type { Finding } from '@pentad/shared/schemas';
import { Link } from '../router.tsx';
import { intelPath } from '../routes.ts';
import { Icon } from './icon.tsx';
import { at, FeedRow, FINDING_LOOK, Weight } from './intel.tsx';
import { Tile } from './parts.tsx';

const Lines = ({ title, of }: { title: string; of: readonly string[] }) => (of.length > 0 ? <div><dt>{title}</dt>{of.map(t => <dd key={t} className="said">{t}</dd>)}</div> : null);
/** A risk or an opportunity (INT-033): what changed, and on a tap why it matters, its triggers, what speaks against it, its evidence and what ends it. `here`: on the name's own page. */
export function FindingCard({ of: f, asOf, here = false }: { of: Finding; asOf: string; here?: boolean }) {
  const [open, turn] = useState(false), [icon, look] = FINDING_LOOK[f.kind];
  return (
    <article className="card fcard wide" aria-label={`${f.kind === 'risk' ? 'Risk' : 'Opportunity'}: ${f.symbol ?? f.sub}`}>
      <button type="button" className="fc-top" aria-expanded={open} onClick={() => turn(!open)}>
        <Tile icon={icon} look={look} size={34} />
        <span className="row-main"><span className="tk">{here ? (f.kind === 'risk' ? 'Risk' : 'Opportunity') : f.symbol ?? f.sub}{!here && f.held && <span className="own">You own it</span>}</span><span className="sub wraps said">{f.changed}</span></span>
        <Weight of={f} /><Icon name="chevron-down" size={17} weight={2.4} />
      </button>
      {open && (
        <div className="fc-more">
          <p className="said">{f.matters}</p>
          {f.level === null && <p className="sub wraps">{`${f.strength} of 100 adds up the triggers. It is not a probability.`}</p>}
          <dl><Lines title="Triggers" of={f.triggers} /><Lines title="Against it" of={f.against} />{f.kind === 'opportunity' && <Lines title="Risks" of={f.risks} />}<Lines title="Coming up" of={f.ahead} /><Lines title="Ends" of={[f.ends]} /></dl>
          {f.evidence.map(e => <FeedRow key={e.id} of={e} asOf={asOf} here />)}
          <p className="sub wraps">{`Since ${at(f.opened_at, asOf)} · changed ${at(f.changed_at, asOf)}`}</p>
          {!here && f.symbol && <Link className="btn outline block" to={intelPath(f.symbol)}>{`All about ${f.symbol}`}</Link>}
        </div>
      )}
    </article>
  );
}
