import {useAssetCatalog} from '@/core/asset-catalog';
import {useNetwork} from '@/core/network-store';
import {useSyncFeeReserve} from '@/vault/stableCoinAsGas';
import {useVaultBalances} from '@/vault/useVaultBalances';

/** The keeper sweeps auto-yield around the fee float of the wallet in front: told of it whenever the app is up. Draws nothing. */
export function FeeReserveSync() {
  const network = useNetwork((s) => s.network);
  const bal = useVaultBalances(network);
  useSyncFeeReserve(network, bal.vault, bal.balances, useAssetCatalog(network));
  return null;
}
