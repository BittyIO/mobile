import React from 'react';
import {create} from 'zustand';
import {MMKV} from 'react-native-mmkv';
import {assetCategory, type Asset, type AssetCategory} from '@/core/assets';

/**
 * Settings › Services: the parts of the app a user can switch off. On by default but Multisig;
 * switched off, the UI stops showing it — its tab, its buttons, its assets. Nothing is moved or
 * cancelled: money already in a position or a hidden asset is still there and still counted in
 * the total, and turning the service back on shows it again.
 *
 * The general wallet is a service too, but keeps its own switch ({useGeneralWallet}); the
 * Services page shows both side by side.
 */
export type Service = 'bridge' | 'earn' | 'trade' | 'crypto' | 'stocks' | 'multisig';
export const SERVICES: Service[] = ['bridge', 'earn', 'trade', 'crypto', 'stocks', 'multisig'];

const store = new MMKV({id: 'bitty.services'});
/**
 * What a switch never touched reads as. Everything on, but Multisig: off unless this phone already
 * has a multisig smart wallet — an update must not hide one the user is using.
 */
function defaultOf(s: Service): boolean {
  if (s !== 'multisig') return true;
  try {
    const {useVaults} = require('@/core/vault-store') as typeof import('@/core/vault-store');
    return useVaults.getState().vaults.some((v) => v.safe && !v.hidden);
  } catch {
    return false;
  }
}
const load = (): Record<Service, boolean> =>
  Object.fromEntries(SERVICES.map((s) => [s, store.getBoolean(s) ?? defaultOf(s)])) as Record<Service, boolean>;

export const useServices = create<{on: Record<Service, boolean>; set: (s: Service, on: boolean) => void}>((set) => ({
  on: load(),
  set: (s, on) => {
    store.set(s, on);
    set((cur) => ({on: {...cur.on, [s]: on}}));
  },
}));

/** One service's switch, as a subscription. */
export const useService = (s: Service): boolean => useServices((st) => st.on[s]);

/**
 * Which switch an asset answers to. Stablecoins answer to none: they are what fees, sends and
 * every trade are quoted in, so hiding them would break the rest of the app.
 */
export function assetService(a: {kind?: string; stable?: boolean; category?: string | AssetCategory}): Service | null {
  if (a.kind === 'stable' || a.stable) return null;
  return assetCategory(a.category) === 'crypto_native' ? 'crypto' : 'stocks';
}

/** Whether `a` is shown under the switches `on`. */
export const assetShown = (on: Record<Service, boolean>, a: Parameters<typeof assetService>[0]): boolean => {
  const s = assetService(a);
  return s == null || on[s];
};

/** A filter for asset lists, as a subscription: only the assets whose service is on. */
export function useAssetShown(): (a: Parameters<typeof assetService>[0]) => boolean {
  const on = useServices((st) => st.on);
  return (a) => assetShown(on, a);
}

/**
 * `assets` without the ones whose service is off — except what `keep` says to keep: an asset the
 * account holds is always listed, so a balance can still be seen, sent and sold.
 */
export function useShownAssets<T extends Asset>(assets: T[], keep?: (a: T) => boolean): T[] {
  const crypto = useService('crypto');
  const stocks = useService('stocks');
  return React.useMemo(
    () =>
      crypto && stocks
        ? assets
        : assets.filter((a) => assetShown({crypto, stocks} as Record<Service, boolean>, a) || !!keep?.(a)),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keep closes over the caller's balances
    [assets, crypto, stocks, keep],
  );
}
