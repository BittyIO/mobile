import type {VaultRef} from '@/core/vault-store';
import {groupOf, otherUsers, userKind} from '@/core/wallet-groups';
import {listPhrases} from '@/wallet/keyring';

/**
 * Whose hidden wallets account `group`'s details offer: its own; and, on a seed phrase's (any account's, on a
 * phone with none), those of an account whose every wallet is hidden, so that nothing is out of reach.
 */
export function hiddenIn(group: string, vaults: VaultRef[]): (v: VaultRef) => boolean {
  const phrases = listPhrases().map((p) => p.id);
  const listed = new Set([...phrases, ...otherUsers(vaults)]);
  const takesRest = userKind(group) === 'phrase' || !phrases.length;
  return (v) => {
    const its = groupOf(v, vaults);
    return its === group || (takesRest && !listed.has(its));
  };
}
