import {currentCatalog} from '@/core/asset-catalog';
import {mergeAssets} from '@/core/all-networks';
import {assetCategory} from '@/core/assets';
import type {Network} from '@/core/chain';
import {DOLLARS} from '@/core/home-widgets';
import type {HoldingData} from './holding-rows';

/** USDC and USDT with nothing in them, on each of `networks` that has them, for `wallet` to put the first in. */
export function emptyDollars(networks: Network[], wallet: number): HoldingData[] {
  return DOLLARS.flatMap((symbol) => {
    const parts = networks.flatMap((network) => {
      const a = currentCatalog(network).find((x) => x.symbol === symbol && x.kind === 'stable');
      if (!a) return [];
      return [{symbol, icon: a.icon, address: a.address, free: 0, yielding: 0, lending: 0, legs: [], earned: 0, total: 0, usd: 0, price: 1, stable: true, category: assetCategory(a.category), network, wallet}];
    });
    return mergeAssets(parts, () => symbol);
  });
}
