/**
 * What one network says about moving a wallet from this phone:
 *  - `mine`: its owner is on this phone;
 *  - `not`: its owner is a key that is not;
 *  - `free`: not made there yet, and this phone's to make;
 *  - `none`: not made there, nor this phone's to make;
 *  - `unknown`: not read, or owned by a multisig this phone does not list (one of its keys may sign for it).
 */
export type Says = 'mine' | 'not' | 'free' | 'none' | 'unknown';

/**
 * Whether a wallet can only be watched on the networks asked about: nothing there says this phone can
 * move it, and somebody else's key is known to. One not read yet leaves it unsaid.
 */
export function onlyWatched(says: Says[]): boolean {
  if (!says.length || says.includes('mine') || says.includes('unknown')) return false;
  return says.includes('not') || says.every((s) => s === 'none');
}
