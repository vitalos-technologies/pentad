import { useState, type ReactNode } from 'react';
import { Icon } from './icon.tsx';

/** One small "i", the same on every screen, and what it opens (APP-021). It stands in a line that may wrap, and the words open under that line. */
export function More({ about, children }: { about: string; children: ReactNode }) {
  const [open, turn] = useState(false);
  return (
    <>
      <button type="button" className="why-i" aria-label={`About: ${about}`} aria-expanded={open} onClick={() => turn(!open)}><Icon name="info" size={17} /></button>
      {open && <div className="short-more">{children}</div>}
    </>
  );
}

/** One short line, and behind its "i" what explains it. What the Owner has to know without a tap is the line itself, never `more`. */
export const Short = ({ line, more, as: Line = 'p', look = '', role }: { line: string; more?: ReactNode; as?: 'p' | 'h2'; look?: string; role?: 'status' | 'alert' }) => (
  <div className={`short ${look}`}><Line {...(role && { role })}>{line}</Line>{more && <More about={line}>{more}</More>}</div>
);
