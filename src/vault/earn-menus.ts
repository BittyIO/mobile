import {useMemo} from 'react';
import {currentCatalog, useCatalogVersion} from '@/core/asset-catalog';
import type {Network} from '@/core/chain';
import {assetId} from '@/core/favorites-store';
import {useAllNetworks} from '@/core/network-view';
import {usePageWallets} from '@/core/page-wallets';
import {lendRoutes, stakeRoutes, type EarnRoute} from './earn-routes';

export type EarnMenu = {network: Network; stake: EarnRoute[]; lend: EarnRoute[]};

/** What can be earned on, on every network; of one asset (`only`, as {assetId} has it) where it is given. */
export function useEarnMenus(only?: string): EarnMenu[] {
  const list = useAllNetworks().join(',');
  const catalogs = useCatalogVersion();
  return useMemo(
    () =>
      (list ? (list.split(',') as Network[]) : []).map((network) => {
        const assets = currentCatalog(network).filter((a) => !only || assetId(a.symbol) === only);
        return {network, stake: stakeRoutes(network, assets), lend: lendRoutes(network, assets)};
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the version stands for the catalogs
    [list, catalogs, only],
  );
}

/** Whether Earn is of all the wallet's accounts together: asked for (`all`), and there are several it can be of. */
export const useEarnTogether = (all?: boolean): boolean => usePageWallets().length > 1 && !!all;
