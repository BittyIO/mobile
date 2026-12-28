import {useMemo} from 'react';
import {currentCatalog, useCatalogVersion} from '@/core/asset-catalog';
import {NETWORK_FEATURES, type Network} from '@/core/chain';
import {assetId} from '@/core/favorites-store';
import {findProtocols, type Page} from '@/core/find';
import {allAdapters, BRIDGE_NAME, isNamedProtocol, protocolDisplayName} from '@/core/protocols';
import {routeApy, useAllApy} from './all-apy';
import {acrossServes} from './bridge';
import {lendRoutes, stakeRoutes, type EarnRoute} from './earn-routes';

/** A protocol, the page it is used on, and the networks it is there on. */
export type Protocol = {name: string; shown: string; page: Page; on: Network[]};
/** One asset a protocol pays for, on each network it does. */
export type EarnFound = {id: string; shown: string; on: {network: Network; route: EarnRoute; apy: number | null}[]};

const PAGE: Partial<Record<string, Page>> = {staking: 'earn', lending: 'earn', amm: 'trade', intent: 'trade', bridge: 'bridge'};
/** Under this a market pays nothing: left out, as on the Earn page. One not read yet stays. */
const LEAST_APY = 0.05;

/**
 * Home's search, for what is done with money rather than what is held: the protocols `typed` names. Those that pay
 * (Aave, Lido, Sky) come as what can be put in each, with its rate; the others (Uniswap, CoW Swap, Across) as themselves.
 */
export function useFindDefi(networks: Network[], typed: string): {earn: EarnFound[]; venues: Protocol[]} {
  const catalogs = useCatalogVersion();
  const at = networks.join(',');
  const all = useMemo(() => {
    const by = new Map<string, Protocol>();
    const put = (name: string, page: Page, network: Network) => {
      const had = by.get(name) ?? {name, shown: protocolDisplayName(name), page, on: []};
      if (!had.on.includes(network)) had.on.push(network);
      by.set(name, had);
    };
    for (const network of networks) {
      if (NETWORK_FEATURES[network].defi)
        for (const {name, category} of allAdapters(network)) {
          const page = PAGE[category];
          if (page && page !== 'bridge' && isNamedProtocol(name)) put(name, page, network);
        }
      if (acrossServes(network)) put(BRIDGE_NAME, 'bridge', network);
    }
    return [...by.values()];
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `at` and the version stand for the networks and what is on them
  }, [at, catalogs]);

  const found = findProtocols(all, typed);
  const paying = found.filter((p) => p.page === 'earn').map((p) => p.name).join('|');
  const menus = useMemo(() => {
    const names = paying ? paying.split('|') : [];
    if (!names.length) return [];
    return networks.flatMap((network) => {
      if (!NETWORK_FEATURES[network].defi) return [];
      const assets = currentCatalog(network);
      const routes = [...stakeRoutes(network, assets), ...lendRoutes(network, assets)].filter((r) => names.includes(r.name));
      return routes.length ? [{network, routes}] : [];
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- as above
  }, [paying, at, catalogs]);
  const {apyOn} = useAllApy(menus, 0);

  const earn = new Map<string, EarnFound>();
  for (const {network, routes} of menus)
    for (const route of routes) {
      const apy = routeApy(apyOn(network), route);
      if (apy != null && apy < LEAST_APY) continue;
      const id = `${route.name}|${assetId(route.asset.symbol)}`;
      const had = earn.get(id) ?? {id, shown: protocolDisplayName(route.name), on: []};
      had.on.push({network, route, apy});
      earn.set(id, had);
    }
  return {earn: [...earn.values()], venues: found.filter((p) => p.page !== 'earn')};
}
