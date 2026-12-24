import {useEffect, useMemo} from 'react';
import {create} from 'zustand';
import type {Network} from '@/core/chain';
import {readAddressOn} from '@/core/account-mode';
import {TESTNETS, useNetwork, useNetworks} from '@/core/network-store';
import type {PieSlice} from '@/components/PortfolioPie';
import {mergeHoldings, readNetworkHoldings, type Holdings} from './network-holdings';

export type Choice = 'all' | Network;
/** A network's holdings: read, being read, or a read that failed. */
export type Slot = Holdings | 'loading' | 'error';
/** One network's share of what Positions shows: the address it was read at, and what it holds. */
export type Part = {network: Network; vault: string | null; held: PieSlice[]};

/**
 * What Distribution and its Positions page are about, shared by the two.
 *
 * One choice (All networks or a network, picked at either page's top right) and the holdings read
 * for it, so Positions follows Distribution's pick and a change on Positions is there on the way back.
 * Opened afresh from the Overview each time ({openDistribution}): on the network in front, with the
 * Overview's own figure for it.
 */
type State = {
  pick: Choice;
  slots: Partial<Record<Network, Slot>>;
  /** The network in front's address, as the Overview passed it. */
  frontVault: string | null;
  setPick: (p: Choice) => void;
};

export const useDistribution = create<State>((set) => ({
  pick: 'mainnet',
  slots: {},
  frontVault: null,
  setPick: (pick) => set({pick}),
}));

/** Start the pages on `network`, holding what the Overview showed for it. */
export function openDistribution(network: Network, vault: string | null, held: PieSlice[], total: number) {
  useDistribution.setState({pick: network, frontVault: vault, slots: {[network]: {held, total}}});
}

/** Start them on every network, holding what the Overview has read; the rest is read by the page. */
export function openAllDistribution(vault: string | null, slots: State['slots']) {
  useDistribution.setState({pick: 'all', frontVault: vault, slots});
}

/** The networks on offer: the one in front first, then the rest in the picker's order. */
export function useChoiceNetworks(): Network[] {
  const current = useNetwork((s) => s.network);
  const shown = useNetworks();
  return useMemo(() => [current, ...shown.filter((n) => n !== current)], [current, shown]);
}

const done = (s: Slot | undefined): Holdings | null => (s && s !== 'loading' && s !== 'error' ? s : null);

/**
 * The current choice and its holdings, reading what it needs that nothing has read yet. Every other
 * network is read when it is first asked for (see {readNetworkHoldings}) and kept until the pages
 * are opened again.
 */
export function useDistributionData() {
  const choices = useChoiceNetworks();
  // A testnet's coins are worth nothing: looked at alone, never part of All networks.
  const networks = useMemo(() => choices.filter((n) => !TESTNETS.has(n)), [choices]);
  const pick = useDistribution((s) => s.pick);
  const slots = useDistribution((s) => s.slots);
  const frontVault = useDistribution((s) => s.frontVault);
  const current = useNetwork((s) => s.network);

  useEffect(() => {
    const wanted = pick === 'all' ? networks : [pick];
    const have = useDistribution.getState().slots;
    const todo = wanted.filter((n) => have[n] === undefined);
    if (!todo.length) return;
    const patch = (n: Network, v: Slot) => useDistribution.setState((s) => ({slots: {...s.slots, [n]: v}}));
    for (const n of todo) {
      patch(n, 'loading');
      const address = readAddressOn(n);
      // No account of this entry's on that network: it holds nothing there.
      const read = address ? readNetworkHoldings(address, n) : Promise.resolve({held: [], total: 0});
      read.then(
        (h) => patch(n, h),
        () => patch(n, 'error'),
      );
    }
  }, [pick, networks]);

  const wanted = pick === 'all' ? networks : [pick];
  const loadingAny = wanted.some((n) => slots[n] === undefined || slots[n] === 'loading');
  // All: whatever has answered, summed, filling in as each network lands. Memoised, so the ring is
  // not laid out again on every render.
  const holdings: Holdings | null = useMemo(
    () => (pick === 'all' ? mergeHoldings(networks.map((n) => done(slots[n])).filter((h): h is Holdings => !!h)) : done(slots[pick])),
    [pick, networks, slots],
  );

  /**
   * What Positions shows: the chosen network's holdings, or every network's that holds something,
   * each with the address it was read at — the network in front's as the Overview passed it.
   */
  const parts: Part[] = (pick === 'all' ? (loadingAny ? [] : networks) : [pick]).flatMap((n) => {
    const h = done(slots[n]);
    if (!h || h.held.length === 0) return [];
    return [{network: n, vault: n === current ? frontVault : readAddressOn(n), held: h.held}];
  });

  return {pick, networks, slots, done: (n: Network) => done(slots[n]), loadingAny, holdings, parts};
}
