import { useEffect, useState } from 'react';
import { Pop } from '../components/pop.tsx';
import { doneOnes } from './done.ts';
import { Mark } from './mark.tsx';
import { LESSONS, lessonPath, PATHS, type Lesson, type Path } from './paths.ts';
import { asked } from './remind.ts';

/** The next lesson for somebody: first where a path was begun and not finished, otherwise the first one that isn't done. */
export function suggested(done: ReadonlySet<string>): readonly [Path, Lesson] | null {
  const open = LESSONS.filter(([, l]) => l.cards && !done.has(l.id)), begun = PATHS.find(p => p.lessons.some(l => done.has(l.id)) && open.some(([of]) => of === p));
  return open.find(([p]) => p === begun) ?? open[0] ?? null;
}

/** One lesson, offered. Whoever has done them all is never asked. */
export function Ask({ gone }: { gone: () => void }) {
  const [done] = useState(doneOnes), [next] = useState(() => suggested(done));
  useEffect(() => { asked(); if (!next) gone(); }, []); // eslint-disable-line react-hooks/exhaustive-deps -- once, when it shows
  if (!next) return null;
  const [path, lesson] = next;
  return <Pop to={lessonPath(lesson.id)} tone={`learning ${path.blade}`} sign={<Mark size={38} done={done} />} title={lesson.title} sub={done.size ? `Next in Pentad Learn. ${done.size} done.` : 'Pentad Learn. About 90 seconds.'} gone={gone} />;
}
