import {useEffect, useState} from 'react';
import {create} from 'zustand';
import type {Network} from '@/core/chain';
import {EMPTY_APY, fetchProtocolApy, type ProtocolApy} from './apy';
import type {EarnRoute} from './earn-routes';

/** Kept for as long as the app runs, so the page opens with the last rates rather than none. */
const useRates = create<{byNetwork: Partial<Record<Network, ProtocolApy>>}>(() => ({byNetwork: {}}));

export const routeApy = (apy: ProtocolApy, r: EarnRoute): number | null =>
  apy.protocolApy.get(r.protocol.toLowerCase()) ?? apy.assetApy.get(r.asset.address.toLowerCase()) ?? null;

/**
 * Every network's Earn rates, each shown as it arrives: a slow network holds up none of the others.
 * `tick` asks for them again.
 */
export function useAllApy(menus: {network: Network; routes: EarnRoute[]}[], tick: number) {
  const byNetwork = useRates((s) => s.byNetwork);
  const [loading, setLoading] = useState(false);
  const sig = menus.map((m) => `${m.network}:${m.routes.map((r) => `${r.protocol}-${r.asset.address}`).join()}`).join(';');
  useEffect(() => {
    let live = true;
    setLoading(true);
    void Promise.all(
      menus.map(async ({network, routes}) => {
        const adapters = (name: string) => [...new Set(routes.filter((r) => r.name === name).map((r) => r.protocol))];
        const got = await fetchProtocolApy({
          network,
          aaveAssets: routes.filter((r) => r.kind === 'lending').map((r) => r.asset.address),
          skyProtocols: adapters('Sky'),
          lidoProtocols: adapters('Lido'),
        }).catch(() => EMPTY_APY);
        // A source that did not answer keeps its last rate.
        useRates.setState(({byNetwork: had}) => ({
          byNetwork: {
            ...had,
            [network]: {
              assetApy: new Map([...(had[network]?.assetApy ?? []), ...got.assetApy]),
              protocolApy: new Map([...(had[network]?.protocolApy ?? []), ...got.protocolApy]),
            },
          },
        }));
      }),
    ).finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `sig` stands for the menus
  }, [sig, tick]);
  return {apyOn: (n: Network) => byNetwork[n] ?? EMPTY_APY, loading};
}
