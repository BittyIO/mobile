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

/**
 * Of an account's wallets, the ones to choose from for Earn, Trade or Bridge: all but those added by their address alone, unless
 * there are no others. Never by what a network says: empty, not activated, or another's on one network, a wallet
 * can still be used on the next, and its page says where it cannot.
 */
export function toChoose<T extends {watch?: boolean}>(all: T[]): T[] {
  const own = all.filter((w) => !w.watch);
  return own.length ? own : all;
}
