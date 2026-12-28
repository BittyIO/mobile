import {keepKindOn} from '@/core/account-mode';
import type {Network} from '@/core/chain';
import {kindOf, networkOfWallet, NETWORKS, TESTNETS, useNetwork, useNetworks} from '@/core/network-store';

/**
 * Home and a wallet's own page are of every network at once. "Every" is of the kind the app is on, mainnets or
 * testnets: a testnet's coins are worth nothing and never join the others'.
 *
 * Only what is SHOWN. The network in front (core/network-store) is still where the app acts, and it follows the
 * asset: tapping USDC on Base puts Base in front, then opens the page (see {actOn}). So the signer, the wallet's
 * owner there and its settings all follow as they do when a network is picked by hand (on Trade, or on the wallet's
 * settings), and no page acts on one network while naming another.
 */

/** Settings › Network › All testnets: the whole app on every testnet, or back on the networks it was on. */
export function setTestnets(on: boolean): void {
  if (on) for (const n of NETWORKS) if (TESTNETS.has(n)) useNetwork.getState().setShown(n, true);
  actOn(networkOfWallet(on ? 'testnets' : 'mainnets'));
}

/** The networks "all" stands for now: those the picker lists, of the kind in front. */
export function useAllNetworks(): Network[] {
  const kind = kindOf(useNetwork((s) => s.network));
  return useNetworks().filter((n) => kindOf(n) === kind);
}

/** Every network of the kind in front is on show: always, since there is no button to pick one of them alone. */
export const useShowsAll = (): boolean => true;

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
