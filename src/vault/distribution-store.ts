import {useEffect, useMemo} from 'react';
import {create} from 'zustand';
import type {Network} from '@/core/chain';
import {readAddressOn} from '@/core/account-mode';
import {kindOf, useNetwork, useNetworks, type NetworkKind} from '@/core/network-store';
import type {PieSlice} from '@/components/PortfolioPie';
import type {Address} from 'viem';
import type {HoldingData} from './holding-rows';
import {mergeHoldings, readNetworkHoldings, type Holdings} from './network-holdings';

/** Every mainnet, every testnet, or one network. */
export type Choice = NetworkKind | Network;
export const isAll = (c: Choice): c is NetworkKind => c === 'mainnets' || c === 'testnets';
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
  /** Every wallet of a seed phrase, from the Overview: each one's address. Null: the wallet in front's. */
  wallets: Address[] | null;
  setPick: (p: Choice) => void;
};

export const useDistribution = create<State>((set) => ({
  pick: 'mainnet',
  slots: {},
  frontVault: null,
  wallets: null,
  setPick: (pick) => set({pick}),
}));

/** Start the pages on `network`, holding what the Overview showed for it. */
export function openDistribution(network: Network, vault: string | null, held: PieSlice[], total: number) {
  useDistribution.setState({pick: network, frontVault: vault, wallets: null, slots: {[network]: {held, total}}});
}

/** Start them on every network of the kind in front, holding what the Overview has read; the rest is read by the page. */
export function openAllDistribution(vault: string | null, slots: State['slots']) {
  useDistribution.setState({pick: kindOf(useNetwork.getState().network), frontVault: vault, wallets: null, slots});
}

/** Start them on several wallets together, on `network` or (null) every one, holding what the Overview has read. */
export function openGroupDistribution(network: Network | null, all: {accounts: {network: Network; address: Address}[]; rows: (HoldingData & {network: Network})[]; missing: Network[]}) {
  const slots: State['slots'] = {};
  for (const n of new Set(all.accounts.map((a) => a.network))) {
    if (all.missing.includes(n)) continue;
    slots[n] = mergeHoldings(all.rows.filter((r) => r.network === n && (r.usd ?? 0) > 0).map((r) => ({held: [{symbol: r.symbol, icon: r.icon, usd: r.usd as number}], total: 0})));
  }
  useDistribution.setState({pick: network ?? kindOf(useNetwork.getState().network), frontVault: null, wallets: [...new Set(all.accounts.map((a) => a.address))], slots});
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
  const pick = useDistribution((s) => s.pick);
  // A testnet's coins are worth nothing: never added to a mainnet's.
  const kind = isAll(pick) ? pick : kindOf(pick);
  const networks = useMemo(() => choices.filter((n) => kindOf(n) === kind), [choices, kind]);
  const slots = useDistribution((s) => s.slots);
  const frontVault = useDistribution((s) => s.frontVault);
  const current = useNetwork((s) => s.network);
  const wallets = useDistribution((s) => s.wallets);

  useEffect(() => {
    const wanted = isAll(pick) ? networks : [pick];
    const have = useDistribution.getState().slots;
    const todo = wanted.filter((n) => have[n] === undefined);
    if (!todo.length) return;
    const patch = (n: Network, v: Slot) => useDistribution.setState((s) => ({slots: {...s.slots, [n]: v}}));
    for (const n of todo) {
      patch(n, 'loading');
      // No account of this entry's on that network: it holds nothing there.
      const at = wallets ?? [readAddressOn(n)].filter((a) => a != null);
      const read = Promise.all(at.map((address) => readNetworkHoldings(address, n))).then((all) => (all.length === 1 ? all[0] : mergeHoldings(all)));
      read.then(
        (h) => patch(n, h),
        () => patch(n, 'error'),
      );
    }
  }, [pick, networks, wallets]);

  const wanted = isAll(pick) ? networks : [pick];
  const loadingAny = wanted.some((n) => slots[n] === undefined || slots[n] === 'loading');
  // All: whatever has answered, summed, filling in as each network lands. Memoised, so the ring is
  // not laid out again on every render.
  const holdings: Holdings | null = useMemo(
    () => (isAll(pick) ? mergeHoldings(networks.map((n) => done(slots[n])).filter((h): h is Holdings => !!h)) : done(slots[pick])),
    [pick, networks, slots],
  );

  /**
   * What Positions shows: the chosen network's holdings, or every network's that holds something,
   * each with the address it was read at — the network in front's as the Overview passed it.
   */
  const parts: Part[] = (isAll(pick) ? (loadingAny ? [] : networks) : [pick]).flatMap((n) => {
    const h = done(slots[n]);
    if (!h || h.held.length === 0) return [];
    if (wallets) return wallets.map((vault) => ({network: n, vault, held: h.held}));
    return [{network: n, vault: n === current ? frontVault : readAddressOn(n), held: h.held}];
  });

  return {pick, networks, slots, done: (n: Network) => done(slots[n]), loadingAny, holdings, parts};
}
