import {useEffect, useState} from 'react';
import {create} from 'zustand';
import type {Network} from '@/core/chain';
import {getPref, setPref} from '@/core/prefs';
import {savedRates, saveRates} from '@/core/rates';
import {EMPTY_APY, fetchProtocolApy, type ProtocolApy} from './apy';
import type {EarnRoute} from './earn-routes';
import {TRON_STAKE} from './tron-stake';

/** Kept on the phone, so a page opens with the last rates rather than none. */
const KEY = 'earn.rates';
const useRates = create<{byNetwork: Partial<Record<Network, ProtocolApy>>}>(() => ({byNetwork: savedRates(getPref(KEY), Date.now())}));

export const routeApy = (apy: ProtocolApy, r: EarnRoute): number | null =>
  apy.protocolApy.get(r.protocol.toLowerCase()) ?? apy.assetApy.get(r.asset.address.toLowerCase()) ?? null;

/** What did not answer is asked again after these: Home asks for everything at once, and a node may turn some away. */
const AGAIN_MS = [2_000, 6_000, 20_000];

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
    const waits = new Set<ReturnType<typeof setTimeout>>();
    const ask = async (network: Network, routes: EarnRoute[], tries = 0): Promise<void> => {
      const adapters = (name: string) => [...new Set(routes.filter((r) => r.name === name).map((r) => r.protocol))];
      const got = await fetchProtocolApy({
        network,
        aaveAssets: routes.filter((r) => r.kind === 'lending').map((r) => r.asset.address),
        skyProtocols: adapters('Sky'),
        lidoProtocols: adapters('Lido'),
      }).catch(() => EMPTY_APY);
      // A source that did not answer keeps its last rate.
      if (got.assetApy.size || got.protocolApy.size) {
        useRates.setState(({byNetwork: had}) => ({
          byNetwork: {
            ...had,
            [network]: {
              assetApy: new Map([...(had[network]?.assetApy ?? []), ...got.assetApy]),
              protocolApy: new Map([...(had[network]?.protocolApy ?? []), ...got.protocolApy]),
            },
          },
        }));
        setPref(KEY, saveRates(useRates.getState().byNetwork as Record<string, ProtocolApy>, Date.now()));
      }
      // TRON Stake has no rate to wait for.
      const left = routes.filter((r) => r.name !== TRON_STAKE && routeApy(got, r) == null);
      if (!live || !left.length || tries >= AGAIN_MS.length) return;
      const wait = setTimeout(() => {
        waits.delete(wait);
        void ask(network, left, tries + 1);
      }, AGAIN_MS[tries]);
      waits.add(wait);
    };
    setLoading(true);
    void Promise.all(menus.map(({network, routes}) => ask(network, routes))).finally(() => live && setLoading(false));
    return () => {
      live = false;
      waits.forEach(clearTimeout);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `sig` stands for the menus
  }, [sig, tick]);
  return {apyOn: (n: Network) => byNetwork[n] ?? EMPTY_APY, loading};
}
