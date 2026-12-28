import {useEffect} from 'react';
import {currentCatalog} from '@/core/asset-catalog';
import {assetCategory} from '@/core/assets';
import type {Network} from '@/core/chain';
import {useFavorites} from '@/core/favorites-store';
import type {MarketStatMap} from './useMarketStats';

/**
 * The seven largest stocks `network` trades, as a watch list of their own — once, so a new
 * owner sees that stocks are here at all (see favorites-store `seedStocks`). Ranked by live market cap, so it
 * waits for the caps to arrive; a network with no stocks gets nothing.
 *
 * Read from THIS network's catalog directly, not the caller's `catalog`: that one catches up a render
 * after a network switch, and seeding in between gave Arbitrum the previous network's stocks.
 */
export function useSeedStocks(network: Network, stats: MarketStatMap, catalog: unknown): void {
  const seedStocks = useFavorites((s) => s.seedStocks);
  const lists = useFavorites((s) => s.lists);
  useEffect(() => {
    const ranked = currentCatalog(network)
      .filter((a) => assetCategory(a.category) === 'stock')
      .map((a) => ({symbol: a.symbol, cap: stats.get(a.symbol)?.marketCap ?? null}))
      .filter((x): x is {symbol: string; cap: number} => x.cap != null && x.cap > 0)
      .sort((x, y) => y.cap - x.cap)
      .slice(0, 7)
      .map((x) => x.symbol);
    if (ranked.length) seedStocks(network, ranked);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `catalog`: a newer one to read
  }, [network, catalog, stats, lists]);
}
