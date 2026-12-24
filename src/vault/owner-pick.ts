/**
 * Which of a multisig's owners this phone signs as. `saved` is the key the wallet was added with, which
 * need not be an owner on every network: a multisig has its owners on each network of its own. So it signs
 * where it is one, and elsewhere another owner's key on this phone does. `done`: those that signed already.
 *
 * Kept free of the app's own imports so it can be tested on its own.
 */
export function pickOwner<A extends string>(onPhone: readonly A[], saved?: string, done: readonly string[] = []): A | null {
  const has = (list: readonly string[], a: string) => list.some((x) => x.toLowerCase() === a.toLowerCase());
  const left = onPhone.filter((a) => !has(done, a));
  return left.find((a) => a.toLowerCase() === saved?.toLowerCase()) ?? left[0] ?? null;
}
