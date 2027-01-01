/** Every word that was typed begins a word of the text. Signs find nothing by accident. */
export function fits(typed: string, text: string): boolean {
  const words = (s: string): string[] => s.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean), of = words(text), asked = words(typed);
  return asked.length > 0 && asked.every(a => of.some(w => w.startsWith(a)));
}
/** The ticker itself comes first, then those that begin so, then the rest by the alphabet. */
export const nearest = (typed: string) => (a: { symbol: string }, b: { symbol: string }): number => {
  const t = typed.trim().toLowerCase(), near = (s: string): number => (s === t ? 0 : s.startsWith(t) ? 1 : 2);
  return near(a.symbol.toLowerCase()) - near(b.symbol.toLowerCase()) || a.symbol.localeCompare(b.symbol);
};
