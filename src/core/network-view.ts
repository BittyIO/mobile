import {create} from 'zustand';
import {keepKindOn} from '@/core/account-mode';
import type {Network} from '@/core/chain';
import {getPref, setPref} from '@/core/prefs';
import {NETWORKS, TESTNETS, useNetwork, useNetworks} from '@/core/network-store';

/**
 * What the Overview is of: every network at once (the default), or the one in front.
 *
 * Only what is SHOWN. The network in front (core/network-store) is still where the app acts, and with
 * every network shown it follows the asset: tapping USDC on Base puts Base in front, then opens the
 * page (see {actOn}). So the signer, the wallet's owner there and its settings all follow as they do
 * when a network is picked by hand, and no page acts on one network while naming another.
 */
const KEY = 'overview.network';
const saved = getPref(KEY);

export const useNetworkView = create<{all: boolean; setAll: (all: boolean) => void}>((set) => ({
  // Never chosen: every network, unless the phone was left on a testnet, which is never among them.
  all: saved ? saved === 'all' : !TESTNETS.has(useNetwork.getState().network),
  setAll: (all) => {
    setPref(KEY, all ? 'all' : 'one');
    set({all});
    if (all && TESTNETS.has(useNetwork.getState().network)) useNetwork.getState().setNetwork(NETWORKS.find((n) => !TESTNETS.has(n))!);
  },
}));

/** The networks "all" stands for: those the picker lists, never a testnet. */
export const useMainNetworks = (): Network[] => useNetworks().filter((n) => !TESTNETS.has(n));

/** Every network is on show. A testnet in front is always shown alone. */
export function useShowsAll(): boolean {
  const all = useNetworkView((s) => s.all);
  const front = useNetwork((s) => s.network);
  return all && !TESTNETS.has(front);
}

/** Whether `network` needs its mark: not where it is the one network chosen, which the header names. */
export function useNamesNetwork(network: Network | undefined): boolean {
  const all = useShowsAll();
  const front = useNetwork((s) => s.network);
  return !!network && (all || network !== front);
}

/** Put `network` in front, for what is about to be done with an asset of it. */
export function actOn(network: Network | undefined): void {
  if (!network || useNetwork.getState().network === network) return;
  keepKindOn(network);
  useNetwork.getState().setNetwork(network);
}
