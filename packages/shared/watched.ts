/**
 * What is followed behind the five once the five are others (APP-107). Who leaves the five stays on the list: in the place of the one that came up
 * from behind, or else at the end. `off` are those for whom the list has no room any more. The app shows it before it is saved, and the Worker saves it.
 */
export function behindTheFive(before: { five: readonly string[]; more: readonly string[] }, five: readonly string[], most: number): { more: string[]; off: string[] } {
  const left = before.five.filter(s => !five.includes(s));
  const more = before.more.flatMap(s => (five.includes(s) ? left.splice(0, 1) : [s]));
  more.push(...left.splice(0, Math.max(0, most - five.length - more.length)));
  return { more, off: left };
}
