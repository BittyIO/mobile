import {useEffect} from 'react';
import {create} from 'zustand';
import {parseAbi, type Address} from 'viem';
import {isTronNetwork, publicClientFor, type Network} from '@/core/chain';
import {useAllNetworks} from '@/core/network-view';
import {getPref, setPref} from '@/core/prefs';
import type {VaultRef} from '@/core/vault-store';

/**
 * Which watched addresses are smart wallets of ours. Any address can be watched: a plain one, or another app's
 * contract, has no Guard and none of a smart wallet's settings, so none are shown for it. One is ours once it has
 * answered with its version on some network; that is kept on the phone. Until then it is not.
 */
const KEY = 'watch.smart';
const ABI = parseAbi(['function vaultVersion() view returns (uint256)']);

const load = (): string[] => (getPref(KEY) ?? '').split(',').filter(Boolean);
const useSmart = create<{ours: string[]}>(() => ({ours: load()}));
const addressOf = (v: VaultRef) => (v.vault ?? '').toLowerCase();

async function learn(address: string, networks: Network[]): Promise<void> {
  const says = await Promise.all(
    networks.map((n) =>
      publicClientFor(n)
        .readContract({address: address as Address, abi: ABI, functionName: 'vaultVersion'})
        .then((v) => v > 0n, () => false),
    ),
  );
  const {ours} = useSmart.getState();
  if (!says.includes(true) || ours.includes(address)) return;
  setPref(KEY, [...ours, address].join(','));
  useSmart.setState({ours: [...ours, address]});
}

/** Those of `entries` with a Guard: every smart wallet of this phone's, and the watched that are ones. */
export function useSmartOnes(entries: VaultRef[]): VaultRef[] {
  const ours = useSmart((s) => s.ours);
  const networks = useAllNetworks().filter((n) => !isTronNetwork(n));
  const unknown = entries.filter((v) => v.watch && addressOf(v) && !ours.includes(addressOf(v))).map(addressOf).join(',');
  const at = networks.join(',');
  useEffect(() => {
    if (unknown) for (const a of unknown.split(',')) void learn(a, networks);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `at` stands for the networks
  }, [unknown, at]);
  return entries.filter((v) => !v.watch || ours.includes(addressOf(v)));
}
