type Entry = {index: number; owner: string | null; safe?: string; vault?: string};

/**
 * Which of the entries at one address on one chain is the wallet there. `here` are those entries.
 *
 * Its owner there decides, once read (`owner`): the entry of the multisig or key that owns it. An address
 * can have several: a smart wallet given to another key, then made a multisig, left an entry for each.
 * Until it is read, or with no entry for that owner: a multisig's entry for this chain (a wallet does not
 * usually leave one), then one received here, then the one in front, then any.
 */
export function entryFor<T extends Entry>(here: T[], activeIndex: number, owner?: string | null): T | undefined {
  const now = owner?.toLowerCase();
  const its = now ? here.filter((x) => (x.safe ?? x.owner)?.toLowerCase() === now) : [];
  const inFront = (l: T[]) => l.find((x) => x.index === activeIndex);
  if (its.length) return inFront(its) ?? its.find((x) => !!x.vault) ?? its[0];
  // Read, and nobody listed: a one-time key of the entry in front, say. Leave it.
  if (now && inFront(here)) return inFront(here);
  return here.find((x) => !!x.safe && !!x.vault) ?? here.find((x) => !!x.vault) ?? inFront(here) ?? here[0];
}
