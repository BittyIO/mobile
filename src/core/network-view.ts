import {create} from 'zustand';
import {keepKindOn} from '@/core/account-mode';
import type {Network} from '@/core/chain';
import {getPref, setPref} from '@/core/prefs';
import {isShown, kindOf, NETWORKS, TESTNETS, useNetwork, useNetworks, type NetworkKind} from '@/core/network-store';

/**
 * What the Overview is of: every network at once (the default), or the one in front. "Every" is of the
 * kind in front, mainnets or testnets: a testnet's coins are worth nothing and never join the others'.
 *
 * Only what is SHOWN. The network in front (core/network-store) is still where the app acts, and with
 * every network shown it follows the asset: tapping USDC on Base puts Base in front, then opens the
 * page (see {actOn}). So the signer, the wallet's owner there and its settings all follow as they do
 * when a network is picked by hand, and no page acts on one network while naming another.
 */
const KEY = 'overview.network';
const saved = getPref(KEY);

export const useNetworkView = create<{all: boolean; setOne: () => void; setAll: (kind: NetworkKind) => void}>((set) => ({
  // Never chosen: every network, unless the phone was left on a testnet.
  all: saved ? saved === 'all' : !TESTNETS.has(useNetwork.getState().network),
  setOne: () => {
    setPref(KEY, 'one');
    set({all: false});
  },
  setAll: (kind) => {
    setPref(KEY, 'all');
    set({all: true});
    const {network, shown, setNetwork} = useNetwork.getState();
    if (kindOf(network) === kind) return;
    // One of that kind comes in front: one the picker lists, if there is any.
    const those = NETWORKS.filter((n) => kindOf(n) === kind);
    const next = those.find((n) => isShown(shown, n)) ?? those[0];
    keepKindOn(next);
    setNetwork(next);
  },
}));

/** The networks "all" stands for now: those the picker lists, of the kind in front. */
export function useAllNetworks(): Network[] {
  const kind = kindOf(useNetwork((s) => s.network));
  return useNetworks().filter((n) => kindOf(n) === kind);
}

/** Every network of the kind in front is on show. */
export const useShowsAll = (): boolean => useNetworkView((s) => s.all);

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
