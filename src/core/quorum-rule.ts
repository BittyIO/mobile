/** A multisig's "n of m": how many owners must sign, of how many. */
export type SafeQuorum = {threshold: number; owners: number};

/**
 * One wallet on one network. `single`: a plain key owns it. `absent`: not activated there, so no multisig signs
 * for it there yet. `unknown`: not read.
 */
export type QuorumAt = SafeQuorum | 'single' | 'absent' | 'unknown';

/** `mixed`: a multisig's everywhere, but not by the same n of m. */
export type SharedQuorum = SafeQuorum | 'mixed';

/**
 * The n of m to name for every network at once: only where all it is activated on say the same. Not the
 * same, it is only said to be a multisig's (`mixed`). One where a plain key owns the wallet, or whose answer is
 * not in, and there is nothing to show.
 */
export function sharedQuorum(all: QuorumAt[]): SharedQuorum | null {
  let same: SharedQuorum | null = null;
  for (const q of all) {
    if (q === 'absent') continue;
    if (q === 'single' || q === 'unknown') return null;
    // Read to the end: one further on can still be a plain key's.
    same = same && (same === 'mixed' || same.threshold !== q.threshold || same.owners !== q.owners) ? 'mixed' : q;
  }
  return same;
}
