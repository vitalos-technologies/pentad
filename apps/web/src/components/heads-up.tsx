import { useContext, useState } from 'react';
import { ukWhen } from '@pentad/core/format';
import { put } from '../storage.ts';
import { Icon } from './icon.tsx';
import { LearnAgain } from './learn-again.tsx';
import { PasskeysRead } from './passkeys.tsx';
import { Pop } from './pop.tsx';

/** What a stranger's hand would leave behind: it waits until it is touched. */
const WAITS: readonly string[] = ['added', 'code'];
const TOLD = 'pentad:told';
/** What this phone has shown already. A phone that refuses storage is told again when the app is next opened. */
let shown: readonly string[] = [];
const before = (): readonly string[] => { try { const kept: unknown = JSON.parse(localStorage.getItem(TOLD) ?? '[]'); return Array.isArray(kept) ? kept.map(String) : []; } catch { return shown; } };

/**
 * What happened to the passkeys, once on each phone (ADR-018, section 2, as changed on 31 Dec 2026). The newest of each kind has a turn of its
 * own, the oldest first, so none pushes another away. All of them stand in Agents for 7 days, where nobody can put them away.
 */
export function HeadsUp({ path }: { path: string }) {
  const read = useContext(PasskeysRead), [known, know] = useState(before);
  const all = read.state === 'ready' ? read.data.notices : [];
  const next = all.filter((n, k) => !known.includes(n.id) && all.findIndex(o => o.kind === n.kind) === k).at(-1), same = all.filter(n => n.kind === next?.kind && !known.includes(n.id));
  const gone = (): void => {
    // Only what is still told is remembered, so that this stays short.
    shown = [...all.filter(n => known.includes(n.id)), ...same].map(n => n.id);
    try { put(TOLD, JSON.stringify(shown)); } catch { /* then it is kept until the app is closed */ }
    know(shown);
  };
  const more = same.length > 1 ? ` And ${same.length - 1} more.` : '';
  return (
    <div aria-live="polite">
      {next ? <Pop key={next.id} to="/agents" sign={<Icon name="lock" size={20} />} title={next.text} sub={`${ukWhen(next.at, new Date().toISOString())} UK.${more} Not you? Tap here.`} waits={WAITS.includes(next.kind)} gone={gone} /> : <LearnAgain path={path} />}
    </div>
  );
}
