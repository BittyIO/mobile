type Entry = {index: number; owner: string | null; signer?: string; imported?: boolean; safe?: string; vault?: string; hidden?: boolean};

/**
 * Which entries to take off the list for imported key `key`, an owner of the multisigs `owned`: its own
 * wallet only — never the multisig, nor a smart wallet someone transferred to the key. None when every
 * key-and-multisig pair is in `done` already. `pairs` are the ones to remember.
 */
export function walletsToTuck(vaults: Entry[], key: string, owned: {safe?: string}[], done: string[]): {hide: number[]; pairs: string[]} {
  const at = key.toLowerCase();
  const pairs = owned.map((m) => `${at}:${m.safe!.toLowerCase()}`).filter((p) => !done.includes(p));
  if (!pairs.length) return {hide: [], pairs: []};
  const hide = vaults.filter((v) => v.imported && !v.safe && !v.vault && !v.hidden && (v.signer ?? v.owner)?.toLowerCase() === at).map((v) => v.index);
  return {hide, pairs};
}
