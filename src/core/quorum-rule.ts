/** A multisig's "n of m": how many owners must sign, of how many. */
export type SafeQuorum = {threshold: number; owners: number};

/**
 * One wallet on one network. `single`: a plain key owns it. `absent`: not activated there, and the multisig
 * it would be of is not there yet either. `unknown`: not read.
 */
export type QuorumAt = SafeQuorum | 'single' | 'absent' | 'unknown';

/**
 * The n of m to name for every network at once: only where they all say the same. One where a plain key owns
 * the wallet, or whose answer is not in, and there is none to show.
 */
export function sharedQuorum(all: QuorumAt[]): SafeQuorum | null {
  let same: SafeQuorum | null = null;
  for (const q of all) {
    if (q === 'absent') continue;
    if (q === 'single' || q === 'unknown') return null;
    if (same && (same.threshold !== q.threshold || same.owners !== q.owners)) return null;
    same = q;
  }
  return same;
}
