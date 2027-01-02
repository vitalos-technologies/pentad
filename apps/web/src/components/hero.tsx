import { useLayoutEffect, useRef, type ReactNode } from 'react';

/**
 * A figure of the account, the largest thing on its screen. Where only the text is made larger, as Android does, a long one would run off the
 * page and read as a smaller one. So it is set down to what has room: every digit in sight, on one line.
 */
export function Hero({ look = '', children }: { look?: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const e = ref.current!;
    const fit = (): void => {
      e.style.fontSize = '';
      let size = parseFloat(getComputedStyle(e).fontSize);
      // More than once: what is read has the phone's enlargement in it, and what is written gets it on top.
      for (let k = 0; k < 4 && e.clientWidth > 0 && e.scrollWidth > e.clientWidth; k++) { size = Math.floor((size * e.clientWidth) / e.scrollWidth); e.style.fontSize = `${size}px`; }
    };
    fit();
    const late = { current: true };
    if ('fonts' in document) void document.fonts.ready.then(() => { if (late.current) fit(); }); // the figure may be drawn before its own letters are here
    window.addEventListener('resize', fit);
    return () => { late.current = false; window.removeEventListener('resize', fit); };
  }); // after every drawing: a new figure may be longer
  return <div ref={ref} className={`hero ${look}`}>{children}</div>;
}
