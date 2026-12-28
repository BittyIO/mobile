import type {Address} from 'viem';
import {useWallet} from '@/wallet/store';
import {accountOn} from '@/core/account-mode';
import {useNetwork} from '@/core/network-store';
import {useVaults} from '@/core/vault-store';
import {feePayerFor, useFeePayer, useFeePayerStore, type FeePayer} from '@/core/fee-payer-store';
import {activeEntryOn, useActiveVaultAddress} from '@/core/active-vault';
import type {Network} from '@/core/chain';
import {rotationOn, useRotationOn, useRotationStore} from '@/wallet/rotation-store';

/**
 * Who pays the network fee for the vault in front, and whether that is the owner's to choose.
 *
 * A Safe-owned vault has no choice: the Safe is a contract and sends no transactions of its own, so
 * its writes always go through the relayer and the vault always pays. Nor has a vault on quantum-safe
 * keys: its key changes with every operation and none of them holds ETH (see wallet/rotation). For
 * one owned by a key, it is the setting on the Network fee page.
 */
export function useActiveFeePayer(network: Network): {
  owner: Address | null;
  vault: Address | null;
  payer: FeePayer;
  canChoose: boolean;
} {
  const owner = useWallet((s) => s.address);
  const isSafe = useVaults((s) => !!s.vaults.find((v) => v.index === s.activeIndex)?.safe);
  const vault = useActiveVaultAddress(network);
  const chosen = useFeePayer(network, vault);
  const rotating = useRotationOn(network, vault);
  return {owner, vault, payer: isSafe || rotating ? 'vault' : chosen, canChoose: !isSafe && !rotating && !!owner};
}

/** Who pays for the wallet in front on any network, as {useActiveFeePayer} says it once that one is in front. */
export function useFeePayers(): (network: Network) => FeePayer {
  // What it reads.
  const front = useVaults((s) => s.vaults.find((v) => v.index === s.activeIndex));
  useNetwork();
  useFeePayerStore();
  useRotationStore();
  return (network) => {
    // Another entry may hold the same address there, and be a multisig's.
    const safe = (activeEntryOn(network) ?? front)?.safe;
    const vault = accountOn(network).address;
    return !vault || safe || rotationOn(network, vault) ? 'vault' : feePayerFor(network, vault);
  };
}
