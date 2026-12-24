/** Under a dollar is what a withdrawal leaves behind, not somewhere the account has its money. */
const MIN_USD = 1;

/**
 * With every network on show, the network Trade and Settings open on: the one in front if the account
 * has anything there, else where it has the most. Null leaves it as it is.
 */
export function betterFront<N extends string>(front: N, worth: {network: N; usd: number}[]): N | null {
  const here = worth.find((w) => w.network === front)?.usd ?? 0;
  if (here >= MIN_USD) return null;
  const best = worth.reduce<{network: N; usd: number} | null>((a, w) => (w.usd > (a?.usd ?? 0) ? w : a), null);
  if (!best || best.network === front) return null;
  return best.usd >= MIN_USD || here === 0 ? best.network : null;
}
