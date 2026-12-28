import {mainEntry} from './one-wallet';

type Entry = {index: number; name: string; safe?: string; vault?: string; imported?: boolean; watch?: boolean; phrase?: string; owner?: string | null; signer?: string};

/** What a user is: a seed phrase, an imported private key, a multisig, or an address only watched. */
export type UserKind = 'phrase' | 'key' | 'safe' | 'watch';

/** The id of the user an imported key, a multisig or a watched address is. A seed phrase's is the phrase's own. */
export const userId = (kind: Exclude<UserKind, 'phrase'>, address: string): string => `${kind}:${address.toLowerCase()}`;
export const userKind = (id: string): UserKind => (['key', 'safe', 'watch'] as const).find((k) => id.startsWith(`${k}:`)) ?? 'phrase';

/**
 * The user a wallet belongs to, `same` being every entry of its address: whoever the entry that speaks
 * for it is signed for by. One of a phrase's wallets handed to a multisig on some network stays with its phrase.
 */
export function groupOfWallet(same: Entry[], main = 'main'): string {
  const v = mainEntry(same);
  if (v?.safe) return userId('safe', v.safe);
  if (v?.watch) return userId('watch', v.vault ?? v.owner ?? `${v.index}`);
  if (v?.imported) return userId('key', v.signer ?? v.owner ?? `${v.index}`);
  return v?.phrase ?? main;
}
