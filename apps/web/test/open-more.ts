import { fireEvent } from '@testing-library/react';

/** Taps every "i" that is on the screen, as somebody does who wants to know why (ADR-029). What stands behind it was not to be seen before. */
export const openMore = (): void => { for (const i of document.querySelectorAll('.why-i[aria-expanded="false"]')) fireEvent.click(i); };
/** The buttons of a screen that do something: an "i" only opens words. */
export const ACTS = 'main button:not(.why-i)';
