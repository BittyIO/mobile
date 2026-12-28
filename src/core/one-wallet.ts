type Named = {index: number; name: string; safe?: string; vault?: string; pinned?: boolean; icon?: string; hidden?: boolean; watch?: boolean};

/** Which entries are the same wallet, by address. One with no address yet (`addressOf` null) is only itself. */
export const sameWallet = <T extends Named>(vaults: T[], v: T, addressOf: (v: T) => string | null): T[] => {
  const at = addressOf(v)?.toLowerCase();
  return at ? vaults.filter((x) => addressOf(x)?.toLowerCase() === at) : [v];
};

/** The entry that speaks for an address: the key's that created it, else a key's it was given to, else the first. */
export const mainEntry = <T extends Named>(same: T[]): T | undefined =>
  same.find((x) => !x.safe && !x.vault) ?? same.find((x) => !x.safe) ?? same[0];

/**
 * One name, one icon, one pin and one place (listed or hidden) per address. A smart wallet with a different owner on another network has an entry for each,
 * and each kept its own. The main entry's name and icon stand for all, or where it has none, the first;
 * pinned as any of them, all are; hidden only if all
 * were, so no wallet goes missing over an entry hidden alone.
 */
export function oneWallet<T extends Named>(vaults: T[], addressOf: (v: T) => string | null): T[] {
  return vaults.map((v) => {
    const same = sameWallet(vaults, v, addressOf);
    if (same.length < 2) return v;
    const name = mainEntry(same)?.name || same.find((x) => x.name)?.name || '';
    const icon = mainEntry(same)?.icon ?? same.find((x) => x.icon)?.icon;
    const pinned = same.some((x) => x.pinned);
    const hidden = same.every((x) => x.hidden);
    return name === v.name && icon === v.icon && pinned === !!v.pinned && hidden === !!v.hidden ? v : {...v, name, icon, pinned: pinned || undefined, hidden: hidden || undefined};
  });
}

/** Without the watched entries of an address the phone now has a key's or a multisig's entry for: that one can move it. */
export const dropWatched = <T extends Named>(vaults: T[], addressOf: (v: T) => string | null): T[] =>
  vaults.filter((v) => !v.watch || !sameWallet(vaults, v, addressOf).some((x) => !x.watch));
