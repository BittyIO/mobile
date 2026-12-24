import type {Address} from 'viem';
import {getPref, setPref} from '@/core/prefs';
import {useServices} from '@/core/services-store';
import {sameWalletAs, useVaults, type VaultRef} from '@/core/vault-store';
import {useWallet} from '@/wallet/store';
import {walletsToTuck} from './owner-wallets-rule';
import {multisigsOwnedBy} from './safe-owners';

/** The key-and-multisig pairs already acted on, so a wallet the user restored stays restored. */
const DONE = 'multisig.ownerWalletsHidden';
const done = (): string[] => {
  try {
    return JSON.parse(getPref(DONE) ?? '[]') as string[];
  } catch {
    return [];
  }
};

/**
 * An imported key that is an owner of a multisig on this phone is there to sign for the multisig: the
 * smart wallet of its own (and with it, its normal wallet) goes off the choose-wallet lists, so nobody
 * runs one by the key and the other by the multisig without meaning to. It goes to Hidden wallets, not
 * away: it may hold money.
 *
 * Once per key and multisig: restored from Hidden wallets, it stays. `justImported` is hidden whatever
 * was done before, since importing a key again lists its wallet again. If the wallet in front is one of
 * them, the multisig takes its place. Returns the multisigs `justImported` is an owner of.
 */
export async function hideOwnerWallets(justImported?: Address): Promise<VaultRef[]> {
  // With multisig wallets switched off, the multisig is not on the list to stand in for it.
  if (!useServices.getState().on.multisig) return [];
  const at = justImported?.toLowerCase();
  const keyOf = (v: VaultRef) => (v.signer ?? v.owner)?.toLowerCase();
  const keys = [...new Set(useVaults.getState().vaults.filter((v) => v.imported && !v.safe && !v.vault && !v.hidden).map(keyOf))].filter((k): k is Address => !!k && (!at || k === at));
  let mine: VaultRef[] = [];
  for (const key of keys) {
    const owned = (await multisigsOwnedBy(key)).owned.filter((v) => !v.hidden);
    if (key === at) mine = owned;
    const {vaults, activeIndex} = useVaults.getState();
    // A wallet the key handed to the multisig is the multisig's now: hiding it would hide that too.
    const theirs = new Set(vaults.filter((v) => v.safe).flatMap((v) => sameWalletAs(v.index, vaults).map((x) => x.index)));
    const {hide, pairs} = walletsToTuck(vaults.filter((v) => !theirs.has(v.index)), key, owned, key === at ? [] : done());
    if (!pairs.length) continue;
    // Through the wallet store: what signs follows the wallet in front.
    if (hide.includes(activeIndex)) useWallet.getState().selectVault(owned[0].index);
    for (const i of hide) useVaults.getState().hide(i);
    setPref(DONE, JSON.stringify([...new Set([...done(), ...pairs])]));
  }
  return mine;
}
