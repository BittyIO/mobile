/**
 * Where a key sits on its seed phrase, named as other wallets name it, so it can be found there.
 *
 * Bitty's accounts are m/44'/60'/i'/0/0 — the path Ledger Live uses, and called that. "BIP44 #n"
 * elsewhere (MetaMask, Rabby) is m/44'/60'/0'/0/n-1, which is the same key only for the first: that
 * name would send someone looking for Bitty's second account to another address.
 */
export type HdPath = {kind: 'ledger' | 'one-time'; n: number; path: string};

/** Account `index` of a phrase, or its one-time key `k` (wallet/keyring `oneTimeKeys`). */
export function hdPathOf(index: number, k?: number): HdPath {
  if (k !== undefined) return {kind: 'one-time', n: k + 1, path: `m/44'/60'/${index}'/1/${k}`};
  return {kind: 'ledger', n: index + 1, path: `m/44'/60'/${index}'/0/0`};
}

/** "Ledger Live #1", "One-time key #3". */
export function hdPathName(p: HdPath, t: (key: string, vars?: Record<string, string | number>) => string): string {
  return p.kind === 'one-time' ? t('mobile.walletdetail.one_time', {n: p.n}) : `Ledger Live #${p.n}`;
}
