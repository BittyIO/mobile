/** Whether what was typed is this account's name, or an address of it: a part of one from three letters on, as fewer are in nearly all. */
export function isAccount(typed: string, name: string, addresses: readonly string[]): boolean {
  const q = typed.trim().toLowerCase();
  if (!q) return true;
  if (name.toLowerCase().includes(q)) return true;
  return q !== '0x' && q.length >= 3 && addresses.some((a) => a.toLowerCase().includes(q));
}

/** How far down a list of `count` rows, `content` tall in a window of `view`, to have row `at` in the middle. */
export function rowInView(at: number, count: number, content: number, view: number): number {
  if (at < 0 || !count) return 0;
  return Math.max(0, Math.min((content * (at + 0.5)) / count - view / 2, content - view));
}

/** The one that holds most first; those with a figure not known yet after them, then `last` ones. Alike, as they were. */
export function byWorth<T>(list: readonly T[], worth: (x: T) => number | null, last: (x: T) => boolean = () => false): T[] {
  const rank = (x: T) => (last(x) ? -2 : (worth(x) ?? -1));
  return list.map((x) => ({x, at: rank(x)})).sort((a, b) => b.at - a.at).map(({x}) => x);
}
