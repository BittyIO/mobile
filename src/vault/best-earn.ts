import {useMemo} from 'react';
import {currentCatalog, useCatalogVersion} from '@/core/asset-catalog';
import {bestRate} from '@/core/earn-all';
import type {Network} from '@/core/chain';
import {routeApy, useAllApy} from './all-apy';
import {lendRoutes, stakeRoutes, type EarnRoute} from './earn-routes';
import type {HoldingData} from './holding-rows';

export type BestEarn = {part: HoldingData; route: EarnRoute; apy: number};

/**
 * For each of `rows` (an asset, all its places together) the best rate its idle part could be paid where it already
 * is, else the one it earns already ({bestRate}), for the ones `can` lets. Only the markets of `rows` are asked for; `tick` asks again.
 */
export function useBestEarn(rows: HoldingData[], can: (part: HoldingData) => boolean, tick: number): Map<HoldingData, BestEarn> {
  const catalogs = useCatalogVersion();
  // As text, so a balance that moved asks for no rate again.
  const held = [...new Set(rows.flatMap((r) => (r.parts ?? [r]).flatMap((p) => (p.network ? [`${p.network}:${p.symbol}`] : []))))].sort().join(',');
  const menus = useMemo(() => {
    const by = new Map<Network, string[]>();
    for (const id of held ? held.split(',') : []) {
      const at = id.indexOf(':');
      const network = id.slice(0, at) as Network;
      by.set(network, [...(by.get(network) ?? []), id.slice(at + 1)]);
    }
    return [...by].flatMap(([network, symbols]) => {
      const assets = currentCatalog(network).filter((a) => symbols.includes(a.symbol));
      const routes = [...stakeRoutes(network, assets), ...lendRoutes(network, assets)];
      return routes.length ? [{network, routes}] : [];
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the version stands for the catalogs
  }, [held, catalogs]);
  const {apyOn} = useAllApy(menus, tick);
  const best = new Map<HoldingData, BestEarn>();
  for (const row of rows) {
    const its = bestRate(
      (row.parts ?? [row]).filter(can),
      (p) => menus.find((m) => m.network === p.network)?.routes.filter((r) => r.asset.symbol === p.symbol) ?? [],
      (p, r) => routeApy(apyOn(p.network as Network), r),
      (p, r) => p.legs.some((l) => l.protocol.toLowerCase() === r.name.toLowerCase()),
    );
    if (its) best.set(row, its);
  }
  return best;
}
