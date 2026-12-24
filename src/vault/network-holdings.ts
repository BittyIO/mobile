import type {Address} from 'viem';
import type {Network} from '@/core/chain';
import {currentCatalog, fetchCatalog} from '@/core/asset-catalog';
import {fetchPrices, usdValue} from '@/core/prices';
import type {PieSlice} from '@/components/PortfolioPie';
import {readVaultBalances} from './read';
import {readPositions} from './useVaultPositions';

export type Holdings = {held: PieSlice[]; total: number};

/**
 * What an address holds on one network, priced, as the Distribution page's donut takes it.
 *
 * The Overview's figure for the network in front is passed to Distribution as it was read; this is
 * for the others, which nothing on screen has read. The same sources and the same sum as the
 * Overview — free balances from the chain, Earn positions from the server (a wallet's and Tron's
 * from where the Overview reads them), every row priced — so a network's slice here is the total
 * that network's Overview shows. Lido's withdrawal queue is not counted: it is ETH the vault no
 * longer holds and has not been paid back yet, and reading it costs a chain call per network.
 *
 * Every asset with a value, largest first, as {distribution} on the Overview builds it.
 */
export async function readNetworkHoldings(address: Address, network: Network): Promise<Holdings> {
  // The catalog decides which tokens are read and which are dollars; warm it before the balances.
  await fetchCatalog(network).catch(() => null);
  const [balances, positions] = await Promise.all([
    readVaultBalances(address, network),
    readPositions(address, network, false).catch(() => []),
  ]);
  if (balances.failedTokens.length) throw new Error('Incomplete balance read');
  const catalog = currentCatalog(network);

  const amounts = new Map<string, number>();
  const add = (symbol: string, n: number) => n > 0 && amounts.set(symbol, (amounts.get(symbol) ?? 0) + n);
  add(balances.native.symbol, Number(balances.native.formatted));
  for (const tk of balances.tokens) add(tk.symbol, Number(tk.formatted));
  for (const p of positions) add(p.symbol, Number(p.formatted));

  const symbols = [...amounts.keys()];
  const prices = symbols.length ? await fetchPrices(symbols, network).catch(() => new Map<string, number>()) : new Map<string, number>();
  const held: PieSlice[] = [];
  for (const [symbol, amount] of amounts) {
    const a = catalog.find((x) => x.symbol === symbol);
    const usd = a?.kind === 'stable' ? amount : usdValue(amount, symbol, prices);
    if (usd != null && usd > 0) held.push({symbol, icon: a?.icon, usd});
  }
  held.sort((x, y) => y.usd - x.usd);
  return {held, total: held.reduce((s, x) => s + x.usd, 0)};
}

/** Several networks' holdings as one: the same asset on two chains is one slice, summed. */
export function mergeHoldings(list: Holdings[]): Holdings {
  const by = new Map<string, PieSlice>();
  for (const h of list)
    for (const s of h.held) {
      const prev = by.get(s.symbol);
      by.set(s.symbol, prev ? {...prev, icon: prev.icon ?? s.icon, usd: prev.usd + s.usd} : {...s});
    }
  const held = [...by.values()].sort((x, y) => y.usd - x.usd);
  return {held, total: held.reduce((s, x) => s + x.usd, 0)};
}
